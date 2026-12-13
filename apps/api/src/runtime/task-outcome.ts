import type { Env } from "../env.ts";
import { emit } from "../events.ts";
import { OWNER_TENANT } from "../tenancy.ts";
import { type ClaimAnswer, type ClaimsJudgement, claimNames, claimsOf, judgeClaims, judgementStatements, readAnswers } from "../work/claims.ts";
import { commentReview } from "../work/review-comment.ts";
import { type PlatformEvidence, platformEvidence } from "../work/review-evidence.ts";
import { transitionStatements, transitionTask } from "../work/transition.ts";
import { stepFinished } from "../workflow/engine.ts";

/**
 * How a task's run ends (ADR 0056, A4): the reviewer's structured verdict, the platform's check that a pass is backed
 * by evidence, and the task's next status. Taken out of the thread runtime, which only says that a run ended.
 */

/** What of a run the task outcome needs. */
export interface TaskRun {
  tenantId: string;
  threadId: string;
  agentId: string;
  projectId: string;
  taskId?: string;
}

type ReviewVerdict = "pass" | "changes_requested" | "needs_human";

interface ReviewResult {
  verdict: ReviewVerdict;
  summary: string;
  findings: string[];
  evidence: string[];
  /** The answers to the ticket's claims (H5b); empty for a ticket without a contract. */
  claims: ClaimAnswer[];
}

/**
 * A pass is only a pass when every claim of the ticket's contract is shown (hardening plan H5b). A claim QA itself
 * calls failed sends the work back, whatever the verdict says; one that is open or not provable goes to Ugur, by name.
 */
export function verdictWithClaims(result: ReviewResult, judged: ClaimsJudgement): ReviewResult {
  if (result.verdict !== "pass") return result;
  if (judged.failed.length) {
    return {
      ...result,
      verdict: "changes_requested",
      summary: `QA meldet „bestanden“, nennt aber ${judged.failed.length === 1 ? "eine Prüfaussage" : `${judged.failed.length} Prüfaussagen`} als nicht erfüllt: ${judged.failed.map((claim) => claim.key).join(", ")}.`,
      findings: [...judged.failed.map((claim) => `${claim.key} nicht erfüllt: ${claim.proof ?? "ohne Befund"}`.slice(0, 1_000)), ...result.findings].slice(0, 20),
    };
  }
  if (judged.unproven.length) {
    return { ...result, verdict: "needs_human", summary: `Nicht jede Prüfaussage ist belegt: ${claimNames(judged.unproven)}. ${result.summary}`.slice(0, 2_000) };
  }
  return result;
}

export function parseReviewResult(output: string): ReviewResult {
  const fallback: ReviewResult = {
    verdict: "needs_human",
    summary: "Strukturiertes Prüfergebnis fehlt oder ist ungültig; menschliche Prüfung erforderlich.",
    findings: [],
    evidence: [],
    claims: [],
  };
  const candidate = output.match(/```(?:json)?\s*([\s\S]*?)```/i)?.[1] ?? output.slice(output.indexOf("{"), output.lastIndexOf("}") + 1);
  if (!candidate) return fallback;
  try {
    const value: unknown = JSON.parse(candidate);
    if (!value || typeof value !== "object") return fallback;
    const record = value as Record<string, unknown>;
    const verdict = record.verdict;
    if (verdict !== "pass" && verdict !== "changes_requested" && verdict !== "needs_human") return fallback;
    const list = (entry: unknown) => Array.isArray(entry)
      ? entry.filter((item): item is string => typeof item === "string").slice(0, 20).map((item) => item.slice(0, 1_000))
      : [];
    return {
      verdict,
      summary: typeof record.summary === "string" ? record.summary.slice(0, 2_000) : fallback.summary,
      findings: list(record.findings),
      evidence: list(record.evidence),
      claims: readAnswers(record.claims),
    };
  } catch {
    return fallback;
  }
}

/** The tools a reviewer reads a ticket's changes with. */
const DIFF_TOOLS = new Set(["repo_read_pull_request", "repo_diff"]);

/**
 * `platform` is what the platform read from GitHub itself (work/review-evidence.ts). With it, head, completeness of
 * the diff and the checks of the head are GitHub's facts, and the reviewer only has to have read the diff; without it
 * (no pull request tied to the ticket, GitHub did not answer) all of it is read from the reviewer's tool results.
 */
export function reviewHasPassingEvidence(
  criteria: string | null,
  events: { type: string; data: string | null }[],
  evidence: string[],
  platform: PlatformEvidence | null = null,
): boolean {
  if (!criteria?.trim() || !evidence.length) return false;
  const results = new Map<string, unknown | null>();
  let readDiff = false;
  // Real runs of code_verify in this review (node, workstation or CI): commit and state.
  const runs: { state?: string; commit?: string | null }[] = [];
  for (const event of events) {
    if (event.type === "code_verified" && event.data) {
      try {
        runs.push(JSON.parse(event.data) as { state?: string; commit?: string | null });
      } catch {
        // Not evidence.
      }
      continue;
    }
    if (event.type !== "tool_result" || !event.data) continue;
    let tool: string | null = null;
    try {
      const data = JSON.parse(event.data) as Record<string, unknown>;
      tool = typeof data.tool === "string" ? data.tool : null;
      if (tool && DIFF_TOOLS.has(tool) && data.ok === true) readDiff = true;
      if (tool === "repo_read_pull_request" || tool === "repo_check_status") {
        results.set(tool, data.ok === true && typeof data.preview === "string" ? JSON.parse(data.preview) : null);
      }
    } catch {
      // Truncated or malformed tool output is not evidence for an automatic pass.
      if (tool === "repo_read_pull_request" || tool === "repo_check_status") results.set(tool, null);
    }
  }
  const pull = results.get("repo_read_pull_request") as { truncated?: boolean; head?: { sha?: string }; files?: { patch?: string; patchTruncated?: boolean; generated?: boolean }[] } | null | undefined;
  const checkResult = results.get("repo_check_status") as { ref?: string; commit?: string | null; checks?: unknown[] } | null | undefined;
  const checks = platform ? platform.checks : checkResult?.checks;
  const head = platform ? platform.head : pull?.head?.sha;
  // The commit the checks ran on: the tool names it in full, also when it was asked with a branch or a short SHA.
  // The platform asks the checks of the head itself.
  const checked = platform ? platform.head : checkResult?.commit ?? checkResult?.ref;
  const diffComplete = platform
    ? readDiff && platform.diffFits
    : Boolean(
        pull && pull.truncated === false && Array.isArray(pull.files) && pull.files.length > 0 &&
        pull.files.every((file) => typeof file.patch === "string" && !file.patchTruncated),
      );
  // Skipped and neutral checks are not red (the same rule as code_verify, tools/verify.ts ciState).
  const green = (list: unknown[]) => list.every((check) => check && typeof check === "object" &&
    (check as Record<string, unknown>).status === "completed" &&
    ["success", "neutral", "skipped"].includes(String((check as Record<string, unknown>).conclusion)));
  const ciGreen = Boolean(head && checked === head && Array.isArray(checks) && checks.length > 0 && green(checks));
  // A real, green run of exactly the head commit counts like CI (local-developer-plan.md); a red or running CI still blocks.
  const runGreen = Boolean(head && runs.some((run) => run.state === "passed" && run.commit === head));
  // Checks of another commit say nothing about the head: only red or running checks of the head itself block.
  const ciNotRed = !Array.isArray(checks) || checks.length === 0 || checked !== head || green(checks);
  return diffComplete && (ciGreen || (runGreen && ciNotRed));
}

/** Ends a task's run: a review gets its verdict, a workflow step goes to the engine, a plain task to review or blocked. */
export async function finishTaskRun(env: Env, run: TaskRun, outcome: "done" | "failed" | "cancelled", output: string): Promise<void> {
  if (!run.taskId) return;
  const review = await env.DB.prepare("/* tenant:parent */ SELECT id FROM task_reviews WHERE thread_id = ? AND status = 'running'")
    .bind(run.threadId).first<{ id: string }>();
  if (review) {
    await finishTaskReview(env, run, review.id, outcome, output);
    // A QA step of the delivery workflow: the engine reads the verdict and moves on.
    await stepFinished(env, { tenantId: run.tenantId ?? OWNER_TENANT, threadId: run.threadId, outcome, output });
    return;
  }
  // A step of the delivery workflow: the engine decides the task's status and the next role (ADR 0040, P3).
  if (await stepFinished(env, { tenantId: run.tenantId ?? OWNER_TENANT, threadId: run.threadId, outcome, output })) return;
  const status = outcome === "done" ? "review" : "blocked";
  const moved = await transitionTask(env, {
    tenantId: run.tenantId, taskId: run.taskId, from: ["in_progress"], to: status, source: "workflow", actor: run.agentId,
    reason: outcome === "done" ? "Lauf beendet" : outcome === "failed" ? "Lauf fehlgeschlagen" : "Lauf abgebrochen",
    set: { sql: "output = ?", binds: [output.slice(0, 5_000)] },
  });
  if (!moved) return;
  await emit(env, {
    tenantId: run.tenantId,
    taskId: run.taskId,
    projectId: run.projectId,
    type: "task_updated",
    data: { status, agentId: run.agentId, threadId: run.threadId, source: "agent-runtime" },
  });
}

async function finishTaskReview(env: Env, run: TaskRun, reviewId: string, outcome: "done" | "failed" | "cancelled", output: string): Promise<void> {
  let result = outcome === "done" ? parseReviewResult(output) : null;
  // The contract of the ticket and what this review says to each claim; a ticket without one is judged as before.
  const contract = result && run.taskId ? await claimsOf(env.DB, run.tenantId, run.taskId) : [];
  const judged = result && contract.length ? judgeClaims(contract, result.claims) : null;
  if (result && judged?.failed.length) result = verdictWithClaims(result, judged);
  if (result?.verdict === "pass") {
    const [review, events] = await Promise.all([
      env.DB.prepare("/* tenant:parent */ SELECT t.acceptance_criteria FROM task_reviews r JOIN tasks t ON t.id = r.task_id WHERE r.id = ? AND r.thread_id = ?")
        .bind(reviewId, run.threadId).first<{ acceptance_criteria: string | null }>(),
      env.DB.prepare("SELECT type, data FROM events WHERE tenant_id = ? AND thread_id = ? AND type IN ('tool_result', 'code_verified') ORDER BY id")
        .bind(run.tenantId, run.threadId).all<{ type: string; data: string | null }>(),
    ]);
    // Head, diff and checks from GitHub itself, so that a pass does not hang on which tools the reviewer called.
    const platform = run.taskId ? await platformEvidence(env, run.tenantId, run.taskId) : null;
    if (!reviewHasPassingEvidence(review?.acceptance_criteria ?? null, events.results, result.evidence, platform)) {
      result = {
        ...result,
        verdict: "needs_human",
        summary: "Ein automatisches Bestehen ist nicht ausreichend belegt: Abnahmekriterien, vollständiger PR-Diff oder erfolgreiche abgeschlossene CI-Checks fehlen.",
      };
    }
  }
  if (result && judged) result = verdictWithClaims(result, judged);
  const status = outcome === "done" ? "completed" : outcome;
  const verdict = result?.verdict ?? null;
  const nextTaskStatus = outcome !== "done" ? "blocked" : verdict === "changes_requested" ? "in_progress" : "qa";
  // A pass stays in QA for the owner's acceptance: then only the review changes.
  const taskMove = nextTaskStatus === "qa" ? [] : transitionStatements(env, {
    tenantId: run.tenantId, taskId: run.taskId, from: ["qa"], to: nextTaskStatus, source: "workflow", actor: run.agentId,
    reason: verdict === "changes_requested" ? "QA verlangt Änderungen" : "QA nicht abgeschlossen", evidence: `review:${reviewId}`,
    set: verdict === "changes_requested" ? { sql: "escalated = 1, escalated_at = unixepoch()", binds: [] } : undefined,
    where: { sql: "/* tenant:parent */ EXISTS (SELECT 1 FROM task_reviews WHERE id = ? AND status = 'running')", binds: [reviewId] },
  });
  const statements = await env.DB.batch([
    ...taskMove,
    ...(judged && run.taskId ? judgementStatements(env.DB, run.tenantId, run.taskId, reviewId, judged.claims) : []),
    env.DB.prepare(
      `/* tenant:parent */ UPDATE task_reviews SET status = ?, verdict = ?, summary = ?, findings = ?, evidence = ?, raw_output = ?, error = ?, completed_at = unixepoch()
        WHERE id = ? AND status = 'running'`,
    ).bind(
      status,
      verdict,
      result?.summary ?? (outcome === "done" ? "Prüfergebnis nicht lesbar; menschliche Prüfung erforderlich." : null),
      JSON.stringify(result?.findings ?? []),
      JSON.stringify(result?.evidence ?? []),
      output.slice(0, 12_000),
      outcome === "done" ? null : output.slice(0, 2_000),
      reviewId,
    ),
  ]);
  if (!statements.at(-1)?.meta.changes) return;
  // The verdict also stands at the pull request (E17).
  const commented = result && run.taskId ? await commentReview(env, { tenantId: run.tenantId, taskId: run.taskId, reviewId, verdict, summary: result.summary, findings: result.findings, claims: judged?.claims.map(({ key, state }) => ({ key, state })) }) : null;
  await emit(env, {
    tenantId: run.tenantId,
    agentId: run.agentId,
    threadId: run.threadId,
    taskId: run.taskId,
    projectId: run.projectId,
    type: "task_review_completed",
    data: { reviewId, status, verdict, findings: result?.findings ?? [], ...(judged ? { claims: judged.claims.map(({ key, state }) => ({ key, state })) } : {}), ...(commented ? { commentedPullRequest: commented.number } : {}) },
  });
  await emit(env, {
    tenantId: run.tenantId,
    threadId: run.threadId,
    taskId: run.taskId,
    projectId: run.projectId,
    type: "task_updated",
    data: { status: nextTaskStatus, reviewerId: run.agentId, reviewId, verdict, source: "qa-runtime" },
  });
}
