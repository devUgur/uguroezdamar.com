import { githubToken } from "../github/credentials.ts";
import { assertRef, COMMAND_NAMES, isCommitSha } from "../workstation/commands.ts";
import { gh, readTarget, repoMeta } from "./github.ts";
import type { Tool, ToolContext } from "./port.ts";
import { z } from "zod";
import { defineTool, repoInput, text } from "../core/tool.ts";
import { emit } from "../events.ts";
import { environmentFailure, onlineNode, verifyOnNode } from "../nodes/executor.ts";
import { executeInWorkstation } from "./sandbox.ts";

/**
 * Checking a change, independent of where it runs (plan stage 4). Three interchangeable ways, tried in this order:
 * - node: the owner's own machine, when one is online (ADR 0042, local-developer-plan.md L1); free, real runs;
 * - workstation: build and test in an own container (ADR 0036), fast, before a commit; needs Workers Paid;
 * - ci: the repository's own GitHub Actions after a push; free (public repositories, 2,000 minutes for private ones).
 * The agent only knows code_verify; which way runs is configuration, so switching costs no prompt or tool change.
 */
const CI_POLLS = 3;
const CI_POLL_MS = 10_000;
const LOG_CHARS = 4_000;
const GITHUB = "https://api.github.com";

interface CheckRun {
  id: number;
  name: string;
  status: string;
  conclusion: string | null;
  html_url: string;
  app?: { slug?: string };
  output?: { title?: string | null; summary?: string | null; text?: string | null };
}

export type VerifyState = "passed" | "failed" | "pending" | "no_ci" | "unavailable";

export interface CiFailure {
  check: string;
  url: string;
  /** The end of the job log, or the check's annotations and summary when the log is not readable. */
  log: string;
  source: "job_log" | "annotations";
}

/**
 * The latest run of every check: a run that a newer one of the same name replaced (a cancelled duplicate of a push
 * and a pull request run, a re-run) says nothing about the commit any more.
 */
export function latestRuns<Run extends Pick<CheckRun, "id" | "name">>(runs: Run[]): Run[] {
  const latest = new Map<string, Run>();
  for (const run of runs) {
    const known = latest.get(run.name);
    if (!known || run.id > known.id) latest.set(run.name, run);
  }
  return [...latest.values()];
}

/** Whether the repository's own CI ran on the commit; review bots and deploy previews alone are no CI. */
export function hasActions(runs: Pick<CheckRun, "app">[]): boolean {
  return runs.some((run) => run.app?.slug === "github-actions");
}

/** Summarises check runs: failed beats pending beats passed; none at all means the repository has no CI. */
export function ciState(runs: Pick<CheckRun, "status" | "conclusion">[]): VerifyState {
  if (!runs.length) return "no_ci";
  if (runs.some((run) => run.status === "completed" && run.conclusion && !["success", "neutral", "skipped"].includes(run.conclusion))) return "failed";
  if (runs.some((run) => run.status !== "completed")) return "pending";
  return "passed";
}

/** Last part of a log (the errors are at the end), with GitHub's timestamps removed and secrets-like tokens masked. */
export function logTail(log: string, max = LOG_CHARS): string {
  const clean = log
    .replace(/^\d{4}-\d{2}-\d{2}T[\d:.]+Z /gm, "")
    .replace(/\b(gh[pousr]_[A-Za-z0-9]{20,}|github_pat_[A-Za-z0-9_]{20,})\b/g, "[geschwärzt]");
  return clean.length > max ? `…${clean.slice(-max)}` : clean;
}

async function failureDetail(context: ToolContext, repo: string, run: CheckRun): Promise<CiFailure> {
  // GitHub Actions: the check run id is the job id. Reading job logs needs the app permission "Actions: Read".
  if (run.app?.slug === "github-actions") {
    try {
      context.budget.take();
      const token = await githubToken(context.env, context.tenantId, repo.split("/")[0] ?? "", () => context.budget.take());
      const response = await fetch(`${GITHUB}/repos/${repo}/actions/jobs/${run.id}/logs`, {
        headers: { authorization: `Bearer ${token}`, accept: "application/vnd.github+json", "user-agent": "uguroezdamar-api", "x-github-api-version": "2022-11-28" },
      });
      if (response.ok) return { check: run.name, url: run.html_url, log: logTail(await response.text()), source: "job_log" };
    } catch {
      // Fall through to the annotations, which only need "Checks: Read".
    }
  }
  const annotations = await gh<{ path: string; start_line: number; annotation_level: string; message: string }[]>(context, `/repos/${repo}/check-runs/${run.id}/annotations?per_page=30`).catch(() => []);
  const lines = [
    run.output?.title ?? "",
    run.output?.summary ?? "",
    ...annotations.map((note) => `${note.annotation_level}: ${note.path}:${note.start_line} ${note.message}`),
    run.output?.text ?? "",
  ].filter(Boolean);
  return {
    check: run.name,
    url: run.html_url,
    log: logTail(lines.join("\n") || "Keine Details verfügbar. Für vollständige Logs braucht die GitHub App das Recht „Actions: Read“."),
    source: "annotations",
  };
}

/** The latest check runs of a commit, without waiting. */
async function checkRuns(context: ToolContext, repo: string, sha: string): Promise<CheckRun[]> {
  return latestRuns((await gh<{ check_runs: CheckRun[] }>(context, `/repos/${repo}/commits/${encodeURIComponent(sha)}/check-runs?per_page=100`)).check_runs);
}

async function verifyInCi(context: ToolContext, repo: string, ref: string, sha: string, first?: CheckRun[]) {
  let runs: CheckRun[] = first ?? [];
  for (let poll = 0; poll < CI_POLLS; poll += 1) {
    if (poll > 0 || !first) runs = await checkRuns(context, repo, sha);
    const state = ciState(runs);
    if (state !== "pending" || poll === CI_POLLS - 1) break;
    // Waiting costs no external call; the run stays within its stage budget.
    await new Promise((resolve) => setTimeout(resolve, CI_POLL_MS));
  }
  const state = ciState(runs);
  const failed = runs.filter((run) => run.status === "completed" && run.conclusion && !["success", "neutral", "skipped"].includes(run.conclusion)).slice(0, 2);
  const failures = state === "failed" ? await Promise.all(failed.map((run) => failureDetail(context, repo, run))) : [];
  return {
    way: "ci" as const,
    repo,
    ref,
    // The commit the checks ran on: merge and QA accept only a green run of exactly the pull request's head.
    commit: sha,
    state,
    checks: runs.map((run) => ({ name: run.name, status: run.status, conclusion: run.conclusion })),
    failures,
    next:
      state === "pending"
        ? "CI läuft noch. Arbeite an etwas anderem weiter oder rufe code_verify gleich erneut auf."
        : state === "failed"
          ? "Fehler beheben, auf denselben Branch committen und erneut prüfen."
          : state === "no_ci"
            ? "Das Repository hat keine CI. Schlage einen Workflow vor (.github/workflows/ci.yml mit install und check) oder bitte um die Workstation."
            : "Alle Checks grün.",
  };
}

const verifyInput = z.object({
  ref: text().describe("Branch/Commit, z. B. agent/…"),
  command: z.enum(COMMAND_NAMES).optional().describe("Skript aus package.json für Node und Workstation, Standard check"),
  repo: repoInput(),
});

const codeVerify = defineTool({
  name: "code_verify",
  description: `Prüft Branch/Commit mit echtem Lauf: lokaler Node oder Workstation (${COMMAND_NAMES.join(", ")} aus package.json), sonst CI. Liefert Weg, Ergebnis, Log-Ende.`,
  input: verifyInput,
  async run(args, context) {
    const result = await verify(args, context);
    // The workflow reads this to decide whether an implementation is done (engine.ts): only a real, green run counts.
    await emit(context.env, {
      tenantId: context.tenantId,
      agentId: context.agentId,
      threadId: context.threadId,
      taskId: context.taskId,
      projectId: context.projectId,
      type: "code_verified",
      data: { way: result.way, state: result.state, ref: result.ref, commit: "commit" in result ? result.commit : null },
    });
    return result;
  },
});

async function verify(args: z.output<typeof verifyInput>, context: ToolContext) {
    const target = await readTarget(args, context);
    const ref = assertRef(args.ref || target.ref);
    const command = args.command ?? "check";
    const meta = await repoMeta(context, target.repo);
    if (meta.private) await context.markPrivate?.([meta.full_name]);
    const sha = isCommitSha(ref) ? ref : (await gh<{ sha: string }>(context, `/repos/${meta.full_name}/commits/${encodeURIComponent(ref)}`)).sha;
    // The repository's own CI comes first once it ran on this commit: it is the check the pull request has to pass
    // anyway, it costs nothing, and the machine stays free for repositories without one.
    const runs = await checkRuns(context, meta.full_name, sha);
    if (hasActions(runs)) return verifyInCi(context, meta.full_name, ref, sha, runs);
    const node = await onlineNode(context);
    if (node) {
      const result = await verifyOnNode(context, node, { repo: meta.full_name, sha, command });
      if (result && "state" in result) return { ...result, repo: meta.full_name, ref, commit: sha };
      if (result) return { repo: meta.full_name, ref, ...nodeVerdict(result) };
      // The node is busy or went away during the job: fall through to the next way.
    }
    if (context.env.WORKSTATION) {
      const result = await executeInWorkstation(context, { repo: meta.full_name, ref, private: meta.private, command });
      return { way: "workstation" as const, repo: meta.full_name, ref, state: result.ok ? "passed" : "failed", ...result };
    }
    return verifyInCi(context, meta.full_name, ref, sha);
}

/**
 * The state of a run on the node. A run the machine could not finish (no source, a timeout) says nothing about the
 * code: it is "unavailable", so the agent does not hunt for a bug that is not there.
 */
export function nodeVerdict<Result extends { ok: boolean; failedAt: string | null }>(result: Result) {
  if (result.ok) return { state: "passed" as const, ...result, next: "Alle Schritte grün (lokaler Node)." };
  if (environmentFailure(result.failedAt)) {
    return { state: "unavailable" as const, ...result, next: "Die Prüfumgebung auf dem Rechner hat den Lauf nicht zu Ende gebracht (Quelle oder Zeit); das liegt nicht am Code. Rufe code_verify später erneut auf." };
  }
  return { state: "failed" as const, ...result, next: "Fehler anhand des Log-Endes beheben, committen und erneut prüfen." };
}

export const verifyTools: Tool[] = [codeVerify];
