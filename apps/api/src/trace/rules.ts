import type { Env } from "../env.ts";
import { emit } from "../events.ts";
import { inChunks } from "../platform/limits.ts";
import { transitionTask, type TaskStatus } from "../work/transition.ts";
import { OPEN } from "../workflow/run-store.ts";
import { type CiJudge, ciJudge } from "./ci.ts";
import type { RuleProject } from "./policy.ts";
import { revertOf } from "./refs.ts";

/**
 * The rules that move tickets from Git (ADR 0062, N5; plan 6.4), deterministic and without a model:
 *
 * R1 branch or commit naming the ticket pushed   backlog | ready → in_progress   (startOn = branch)
 * R2 pull request opened or ready                 in_progress → review
 * R3 pull request closed without merge            review → in_progress            (no other open pull request)
 * R4 pull request merged into the integration     → done once CI on the merge commit is green (closeOn)
 * R5 closing commit pushed to the integration     → done once CI on the pushed head is green (closeOn)
 * R7 revert of a closing commit there             done → backlog
 * R6 (a reference without a closing word) only links; R8 and R9 are shown at the ticket (N7).
 *
 * Guard rails: only stories and tasks move; blocked is never left (transition.ts); while an agent's workflow runs on
 * a ticket, R1 to R3 stay silent and the flow decides. For a bot they stay silent on every ticket a flow ever worked
 * on: the platform's own App pushes and opens what its flows made, and such an event can arrive after the flow ended.
 * On dev a push of the App moved a ticket back to "in progress" one second after the autopilot had laid it aside, and
 * it stood there for three days with nothing running (video-studio, 08.12.2026). Each rule acts at most once per ticket and Git object
 * (trace_rules), so a webhook delivered twice changes nothing twice. Only webhooks call these rules: the catch-up and
 * the reconciliation link history and never move a ticket.
 *
 * What the project allows is in policy.ts; which CI counts and when it is asked, in ci.ts and settle.ts (H3).
 */

type Rule = "R1" | "R2" | "R3" | "R4" | "R5" | "R7";

interface RuleRow {
  task_id: string;
  rule: Rule;
  ref: string;
  ci_sha: string | null;
  actor: string | null;
  note: string | null;
  evidence: string | null;
}

/** Only these move from Git; initiatives and epics follow their children. */
const MOVABLE = { sql: "kind IN ('story', 'task')", binds: [] };

/** Records that a rule met a ticket; false when it did so before (idempotency). */
async function claim(env: Env, project: RuleProject, row: RuleRow, state: "applied" | "pending" | "skipped"): Promise<boolean> {
  const result = await env.DB.prepare(
    `INSERT INTO trace_rules (tenant_id, task_id, project_id, rule, ref, ci_sha, state, actor, note, evidence) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
     ON CONFLICT (tenant_id, task_id, rule, ref) DO NOTHING`,
  ).bind(project.tenantId, row.task_id, project.projectId, row.rule, row.ref, row.ci_sha, state, row.actor, row.note?.slice(0, 500) ?? null, row.evidence?.slice(0, 500) ?? null).run();
  return result.meta.changes > 0;
}

async function decide(env: Env, project: RuleProject, row: Pick<RuleRow, "task_id" | "rule" | "ref">, state: "applied" | "failed" | "skipped"): Promise<void> {
  await env.DB.prepare("UPDATE trace_rules SET state = ?, decided_at = unixepoch() WHERE tenant_id = ? AND task_id = ? AND rule = ? AND ref = ?")
    .bind(state, project.tenantId, row.task_id, row.rule, row.ref).run();
}

/** The closing links behind a rule show its state at the ticket: pending until CI decides, then applied. */
async function markLinks(env: Env, project: RuleProject, row: Pick<RuleRow, "task_id" | "rule" | "ref">, state: "pending" | "applied" | "linked"): Promise<void> {
  if (row.rule !== "R4" && row.rule !== "R5") return;
  await env.DB.prepare("UPDATE work_links SET state = ? WHERE tenant_id = ? AND project_id = ? AND task_id = ? AND kind = ? AND ref = ?")
    .bind(state, project.tenantId, project.projectId, row.task_id, row.rule === "R4" ? "pull_request" : "commit", row.ref).run();
}

async function agentRuns(env: Env, tenantId: string, taskId: string): Promise<boolean> {
  return Boolean(await env.DB.prepare(`SELECT 1 FROM workflow_runs WHERE tenant_id = ? AND task_id = ? AND status IN ${OPEN}`).bind(tenantId, taskId).first());
}

/** The flow decides this ticket: one runs on it, or a bot acts on a ticket a flow worked on, an echo of that flow. */
async function flowDecides(env: Env, tenantId: string, taskId: string, actor: string | null): Promise<boolean> {
  if (await agentRuns(env, tenantId, taskId)) return true;
  if (!actor?.endsWith("[bot]")) return false;
  return Boolean(await env.DB.prepare("SELECT 1 FROM workflow_runs WHERE tenant_id = ? AND task_id = ?").bind(tenantId, taskId).first());
}

async function announce(env: Env, project: RuleProject, taskId: string, status: TaskStatus, rule: Rule, evidence: string | null): Promise<void> {
  await emit(env, { tenantId: project.tenantId, taskId, projectId: project.projectId, type: "task_updated", data: { status, source: "git", rule, evidence } });
}

/**
 * R1, R2, R3, R7: a plain move, once per ticket and Git object. A move that throws gives its claim back, so the
 * delivery's next attempt (the inbox) makes it after all.
 */
async function move(env: Env, project: RuleProject, row: RuleRow, from: TaskStatus[], to: TaskStatus, reason: string): Promise<boolean> {
  if (!(await claim(env, project, row, "skipped"))) return false;
  let moved: number;
  try {
    moved = await transitionTask(env, {
      tenantId: project.tenantId, taskId: row.task_id, from, to, source: "git", actor: row.actor, reason: `${row.rule}: ${reason}`, evidence: row.evidence, where: MOVABLE,
    });
  } catch (error) {
    await env.DB.prepare("DELETE FROM trace_rules WHERE tenant_id = ? AND task_id = ? AND rule = ? AND ref = ? AND state = 'skipped'")
      .bind(project.tenantId, row.task_id, row.rule, row.ref).run();
    throw error;
  }
  if (!moved) return false;
  await decide(env, project, row, "applied");
  await announce(env, project, row.task_id, to, row.rule, row.evidence);
  return true;
}

/** R4 and R5 once their CI allows it: the ticket is done, accepted by whoever merged or pushed. */
async function close(env: Env, project: RuleProject, row: RuleRow, ci: string): Promise<boolean> {
  const moved = await transitionTask(env, {
    tenantId: project.tenantId, taskId: row.task_id, from: "any", to: "done", source: "git", actor: row.actor, reason: `${row.rule}: ${row.note ?? "abgeschlossen"}`,
    evidence: row.evidence, where: MOVABLE, completion: { note: `${row.note ?? "In Git abgeschlossen"}, ${ci}`, by: row.actor ? `@${row.actor}` : "git" },
  });
  await decide(env, project, row, moved ? "applied" : "skipped");
  await markLinks(env, project, row, moved ? "applied" : "linked");
  if (!moved) return false;
  // As if Ugur accepted it on the board: a running delivery ends and the sprint goes on.
  const { deliveryAccepted } = await import("../workflow/engine.ts");
  await deliveryAccepted(env, project.tenantId, row.task_id).catch((error: unknown) => console.error("[trace] delivery not closed", error instanceof Error ? error.message : error));
  await announce(env, project, row.task_id, "done", row.rule, row.evidence);
  return true;
}

/**
 * R4 and R5: closes now, waits for green CI, or does nothing, as the project's policy says. A new waiting closing asks
 * GitHub once at once (H3): the suites may have finished before the push or merge reached us, and then no check_suite
 * would ever wake it. Unknown to GitHub, the mirror's green still counts.
 */
async function closing(env: Env, project: RuleProject, row: RuleRow, judge: CiJudge): Promise<"applied" | "pending" | "failed" | null> {
  if (project.policy.closeOn === "off") return null;
  if (!(await claim(env, project, row, "pending"))) return null;
  await markLinks(env, project, row, "pending");
  if (project.policy.closeOn === "merge") return (await close(env, project, row, "ohne Warten auf CI")) ? "applied" : null;
  if (!row.ci_sha) return "pending";
  let verdict = await judge.verdict(row.ci_sha);
  if (verdict === null) {
    const mirror = await env.DB.prepare("SELECT ci_state FROM git_commits WHERE tenant_id = ? AND project_id = ? AND sha = ?")
      .bind(project.tenantId, project.projectId, row.ci_sha).first<{ ci_state: string | null }>();
    if (mirror?.ci_state === "success") verdict = "success";
  }
  if (verdict === "success") return (await close(env, project, row, "CI grün")) ? "applied" : null;
  if (verdict === "failure") {
    await decide(env, project, row, "failed");
    return "failed";
  }
  return "pending";
}

const short = (sha: string) => sha.slice(0, 7);

export interface PushFacts {
  branch: string;
  /** The new head: its CI decides R5. */
  after: string;
  /** The commits of this push, from the payload: rules never look further back. */
  pushed: string[];
  actor: string | null;
}

/** R1, R5 and R7 for a push. */
export async function applyPushRules(env: Env, project: RuleProject, push: PushFacts): Promise<number> {
  const shas = [...new Set(push.pushed.map((sha) => sha.toLowerCase()).filter((sha) => /^[0-9a-f]{40}$/.test(sha)))].slice(0, 250);
  const links: { task_id: string; ref: string; action: "ref" | "close" }[] = [];
  for (const part of inChunks(shas)) {
    const { results } = await env.DB.prepare(
      `SELECT task_id, ref, action FROM work_links WHERE tenant_id = ? AND project_id = ? AND kind = 'commit' AND ref IN (${part.map(() => "?").join(", ")})`,
    ).bind(project.tenantId, project.projectId, ...part).all<{ task_id: string; ref: string; action: "ref" | "close" }>();
    links.push(...results);
  }
  let changed = 0;
  const integration = push.branch === project.integration;
  const judge = ciJudge(env, project);

  if (project.policy.startOn === "branch") {
    // The integration branch names no ticket; a work branch does (agent/UGR-42-…, feature/ugr-42).
    const named = integration
      ? []
      : (await env.DB.prepare("SELECT DISTINCT task_id FROM work_links WHERE tenant_id = ? AND project_id = ? AND kind = 'branch' AND ref = ?")
          .bind(project.tenantId, project.projectId, push.branch).all<{ task_id: string }>()).results;
    const starts = new Map<string, string>();
    for (const { task_id } of named) starts.set(task_id, push.branch);
    for (const link of links) if (!starts.has(link.task_id)) starts.set(link.task_id, link.ref);
    for (const [taskId, ref] of starts) {
      if (await flowDecides(env, project.tenantId, taskId, push.actor)) continue;
      const row: RuleRow = { task_id: taskId, rule: "R1", ref, ci_sha: null, actor: push.actor, note: null, evidence: ref === push.branch ? `branch:${ref}` : `commit:${ref}` };
      if (await move(env, project, row, ["backlog", "ready"], "in_progress", ref === push.branch ? `Branch ${ref}` : `Commit ${short(ref)}`)) changed += 1;
    }
  }
  if (!integration) return changed;

  for (const link of links.filter((entry) => entry.action === "close")) {
    const row: RuleRow = {
      task_id: link.task_id, rule: "R5", ref: link.ref, ci_sha: push.after, actor: push.actor,
      note: `Direkt auf ${push.branch} in ${short(link.ref)}${push.actor ? ` von @${push.actor}` : ""}`, evidence: `commit:${link.ref}`,
    };
    if ((await closing(env, project, row, judge)) === "applied") changed += 1;
  }

  // R7: a revert of a closing commit takes the ticket back.
  for (const part of inChunks(shas)) {
    const { results: commits } = await env.DB.prepare(
      `SELECT sha, subject, body FROM git_commits WHERE tenant_id = ? AND project_id = ? AND sha IN (${part.map(() => "?").join(", ")})`,
    ).bind(project.tenantId, project.projectId, ...part).all<{ sha: string; subject: string; body: string | null }>();
    for (const commit of commits) {
      const reverted = revertOf(`${commit.subject}\n${commit.body ?? ""}`);
      if (!reverted) continue;
      // The reverted commit closed a ticket itself, or it is the merge (or pushed head) a closing waited on.
      const { results: closed } = await env.DB.prepare(
        `SELECT task_id FROM work_links WHERE tenant_id = ? AND project_id = ? AND kind = 'commit' AND action = 'close' AND ref LIKE ?
         UNION SELECT task_id FROM trace_rules WHERE tenant_id = ? AND project_id = ? AND rule IN ('R4', 'R5') AND state = 'applied' AND ci_sha LIKE ?`,
      ).bind(project.tenantId, project.projectId, `${reverted}%`, project.tenantId, project.projectId, `${reverted}%`).all<{ task_id: string }>();
      for (const { task_id } of closed) {
        const row: RuleRow = { task_id, rule: "R7", ref: commit.sha, ci_sha: null, actor: push.actor, note: null, evidence: `revert:${commit.sha}` };
        if (await move(env, project, row, ["done"], "backlog", `zurückgenommen in ${short(commit.sha)}`)) changed += 1;
      }
    }
  }
  return changed;
}

export interface PullFacts {
  number: number;
  action: string;
  draft: boolean;
  merged: boolean;
  baseRef: string | null;
  mergeSha: string | null;
  actor: string | null;
  /** The pull request's updated_at: R2 and R3 act once per change of it, so a reopened pull request counts again. */
  updatedAt: string | null;
}

/** R2, R3 and R4 for a pull request. */
export async function applyPullRules(env: Env, project: RuleProject, pull: PullFacts): Promise<number> {
  const { results: links } = await env.DB.prepare(
    "SELECT task_id, action, source FROM work_links WHERE tenant_id = ? AND project_id = ? AND kind = 'pull_request' AND ref = ?",
  ).bind(project.tenantId, project.projectId, String(pull.number)).all<{ task_id: string; action: "ref" | "close"; source: string }>();
  const tasks = [...new Set(links.map((link) => link.task_id))];
  const evidence = `pr:${pull.number}`;
  const change = `${pull.number}@${pull.updatedAt ?? pull.action}`;
  let changed = 0;

  if (["opened", "reopened", "ready_for_review"].includes(pull.action) && !pull.draft) {
    for (const taskId of tasks) {
      if (await flowDecides(env, project.tenantId, taskId, pull.actor)) continue;
      if (await move(env, project, { task_id: taskId, rule: "R2", ref: change, ci_sha: null, actor: pull.actor, note: null, evidence }, ["in_progress"], "review", `PR #${pull.number}`)) changed += 1;
    }
  }

  if (pull.action === "closed" && !pull.merged) {
    for (const taskId of tasks) {
      if (await flowDecides(env, project.tenantId, taskId, pull.actor)) continue;
      const other = await env.DB.prepare(
        `SELECT 1 FROM work_links l JOIN pull_requests p ON p.tenant_id = l.tenant_id AND p.project_id = l.project_id AND CAST(p.number AS TEXT) = l.ref
          WHERE l.tenant_id = ? AND l.task_id = ? AND l.kind = 'pull_request' AND p.state = 'open' AND p.number <> ?`,
      ).bind(project.tenantId, taskId, pull.number).first();
      if (other) continue;
      if (await move(env, project, { task_id: taskId, rule: "R3", ref: change, ci_sha: null, actor: pull.actor, note: null, evidence }, ["review"], "in_progress", `PR #${pull.number} ohne Merge geschlossen`)) changed += 1;
    }
  }

  // A merge into main ships what dev holds; only the integration branch finishes tickets.
  if (pull.action === "closed" && pull.merged && pull.baseRef === project.integration && pull.mergeSha) {
    const closes = [...new Set(links.filter((link) => link.action === "close" || link.source === "branch").map((link) => link.task_id))];
    const judge = ciJudge(env, project);
    for (const taskId of closes) {
      const row: RuleRow = {
        task_id: taskId, rule: "R4", ref: String(pull.number), ci_sha: pull.mergeSha, actor: pull.actor,
        note: `Gemergt${pull.actor ? ` von @${pull.actor}` : ""} in #${pull.number} (${short(pull.mergeSha)})`, evidence: `${evidence} merge:${pull.mergeSha}`,
      };
      if ((await closing(env, project, row, judge)) === "applied") changed += 1;
    }
  }
  return changed;
}

/** R4 and R5 waiting on a commit's CI, once a verdict is in (settle.ts): green closes, red marks them failed (a later green run still closes). */
export async function applyCiRules(env: Env, project: RuleProject, sha: string, state: "success" | "failure", note = "CI grün"): Promise<number> {
  const { results } = await env.DB.prepare(
    "SELECT task_id, rule, ref, ci_sha, actor, note, evidence FROM trace_rules WHERE tenant_id = ? AND project_id = ? AND ci_sha = ? AND state IN ('pending', 'failed')",
  ).bind(project.tenantId, project.projectId, sha.toLowerCase()).all<RuleRow>();
  let changed = 0;
  for (const row of results) {
    if (state === "failure") await decide(env, project, row, "failed");
    else if (await close(env, project, row, note)) changed += 1;
  }
  return changed;
}
