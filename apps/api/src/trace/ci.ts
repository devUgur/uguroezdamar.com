import type { Env } from "../env.ts";
import { encodePath, type RepoReader, repoReader, TraceGithubError } from "./github.ts";
import type { RuleProject } from "./policy.ts";

/** A commit's CI from its check suites (ADR 0062, N3 and N5) or the branch's required checks (H3). */
export type CiState = "success" | "failure" | "pending";

export interface CheckSuite {
  status?: string;
  conclusion?: string | null;
  /** GitHub's count of runs in the suite. */
  latest_check_runs_count?: number;
}

export interface CheckRun {
  name?: string;
  status?: string;
  conclusion?: string | null;
  app?: { id?: number } | null;
}

export interface CommitStatus {
  context?: string;
  state?: string;
}

/** A check the integration branch requires: by name, and from one app when the rule names it. */
export interface RequiredCheck {
  context: string;
  appId: number | null;
}

const PASSING = new Set(["success", "neutral", "skipped"]);

/**
 * One state from many suites: red if one is red, pending while one runs, green when all passed. GitHub opens a suite
 * for every installed app with checks rights (an AI reviewer, a build service), and one that never runs anything
 * stays queued forever; a suite without a single run therefore does not count.
 */
export function ciStateOf(suites: CheckSuite[]): CiState | null {
  const counted = suites.filter((suite) => suite.latest_check_runs_count !== 0);
  if (!counted.length) return null;
  // A cancelled suite beside others was superseded (a workflow that cancels its older runs, a rerun): the others decide.
  // Alone it is red, as nothing says the commit is good.
  const cancelled = (suite: CheckSuite) => suite.status === "completed" && suite.conclusion === "cancelled";
  const deciding = counted.some((suite) => !cancelled(suite)) ? counted.filter((suite) => !cancelled(suite)) : counted;
  if (deciding.some((suite) => suite.status === "completed" && suite.conclusion && !PASSING.has(suite.conclusion))) return "failure";
  if (deciding.some((suite) => suite.status !== "completed")) return "pending";
  return "success";
}

/**
 * One state from the required checks: each is a check run of that name (from the named app) or a commit status of that
 * context. Red if one is red, pending while one runs or has not reported yet, green when all passed. Everything else on
 * the commit (a preview, a reviewer) does not count.
 */
export function requiredStateOf(required: RequiredCheck[], runs: CheckRun[], statuses: CommitStatus[]): CiState {
  const states = required.map((check): CiState => {
    const run = runs.find((entry) => entry.name === check.context && (check.appId === null || entry.app?.id === check.appId));
    if (run) {
      if (run.status !== "completed") return "pending";
      return run.conclusion && PASSING.has(run.conclusion) ? "success" : "failure";
    }
    const status = check.appId === null ? statuses.find((entry) => entry.context === check.context) : undefined;
    if (!status || status.state === "pending") return "pending";
    return status.state === "success" ? "success" : "failure";
  });
  if (states.includes("failure")) return "failure";
  return states.includes("pending") ? "pending" : "success";
}

interface BranchProtection {
  protection?: { required_status_checks?: { contexts?: string[]; checks?: { context?: string; app_id?: number | null }[] } };
}

interface BranchRule {
  type?: string;
  parameters?: { required_status_checks?: { context?: string; integration_id?: number | null }[] };
}

/** The checks a branch requires, from its classic protection and its rulesets together. */
export function requiredChecksOf(branch: BranchProtection | null, rules: BranchRule[] | null): RequiredCheck[] {
  const found = new Map<string, RequiredCheck>();
  const add = (context: string | undefined, appId: number | null | undefined) => {
    if (!context) return;
    const known = found.get(context);
    // A rule that names the app is stricter than one that does not.
    if (!known || (known.appId === null && appId)) found.set(context, { context, appId: appId ?? null });
  };
  const classic = branch?.protection?.required_status_checks;
  // GitHub writes -1 for "any app", as a rule without an app means.
  for (const check of classic?.checks ?? []) add(check.context, check.app_id && check.app_id > 0 ? check.app_id : null);
  for (const context of classic?.contexts ?? []) add(context, null);
  for (const rule of rules ?? []) {
    if (rule.type !== "required_status_checks") continue;
    for (const check of rule.parameters?.required_status_checks ?? []) add(check.context, check.integration_id);
  }
  return [...found.values()];
}

/**
 * What decides a closing: success and failure act, pending waits, none means no CI ran on the commit at all, and null
 * that GitHub could not be asked. Only the cron, minutes after the push, treats none as green (a repository without CI).
 */
export type CiVerdict = CiState | "none" | null;

export interface CiJudge {
  verdict(sha: string, suites?: CheckSuite[]): Promise<CiVerdict>;
}

/**
 * Asks GitHub for a commit's CI as the project's policy counts it (plan 14.3, H3). One judge serves one call: the
 * branch's required checks and each commit's verdict are asked once, the reader is opened on first use, and a failure
 * of GitHub is an unknown verdict, never a thrown error, so a webhook still records what it knows. The budget covers the
 * token, the branch's protection (2) and two questions per commit; the cron passes more for its several commits.
 */
export function ciJudge(env: Env, project: RuleProject, budget = 7): CiJudge {
  const base = `/repos/${encodePath(project.repo)}`;
  let reader: Promise<RepoReader> | null = null;
  let required: Promise<RequiredCheck[]> | null = null;
  const verdicts = new Map<string, Promise<CiVerdict>>();
  const get = async <T>(path: string) => (await (reader ??= repoReader(env, project.tenantId, project.repo, budget))).get<T>(path);
  // Unreadable protection is an unknown verdict (the error reaches judge()): with all suites deciding instead, a red
  // preview would mark the closing failed although the required checks are green.
  const requiredChecks = () => (required ??= Promise.all([
    get<BranchProtection>(`${base}/branches/${encodePath(project.integration)}`),
    // GitHub refuses rulesets on a private repository of a free plan (403, final): there are none then. A closing
    // that took this for "unknown" waited forever (video-studio, 08.12.2026).
    get<BranchRule[]>(`${base}/rules/branches/${encodePath(project.integration)}`).catch((error: unknown) => {
      if (error instanceof TraceGithubError && error.status === 403) return null;
      throw error;
    }),
  ]).then(([branch, rules]) => requiredChecksOf(branch, rules)));

  async function judge(sha: string, known?: CheckSuite[]): Promise<CiVerdict> {
    try {
      const checks = project.policy.checks === "required" ? await requiredChecks() : [];
      if (checks.length) {
        const [runs, status] = await Promise.all([
          get<{ check_runs?: CheckRun[] }>(`${base}/commits/${sha}/check-runs?per_page=100`),
          get<{ statuses?: CommitStatus[] }>(`${base}/commits/${sha}/status`),
        ]);
        return requiredStateOf(checks, runs?.check_runs ?? [], status?.statuses ?? []);
      }
      const suites = known ?? (await get<{ check_suites?: CheckSuite[] }>(`${base}/commits/${sha}/check-suites?per_page=100`))?.check_suites ?? [];
      return ciStateOf(suites) ?? "none";
    } catch (error) {
      if (!(error instanceof TraceGithubError)) throw error;
      console.error("[trace] CI not readable", project.repo, sha.slice(0, 7), error.message);
      return null;
    }
  }

  return {
    verdict(sha, suites) {
      const key = sha.toLowerCase();
      let verdict = verdicts.get(key);
      if (!verdict) {
        verdict = judge(key, suites);
        verdicts.set(key, verdict);
      }
      return verdict;
    },
  };
}
