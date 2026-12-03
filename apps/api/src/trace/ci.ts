/** A commit's CI from its check suites (ADR 0062, N3 and N5). */
export type CiState = "success" | "failure" | "pending";

export interface CheckSuite {
  status?: string;
  conclusion?: string | null;
  /** GitHub's count of runs in the suite. */
  latest_check_runs_count?: number;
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
  if (counted.some((suite) => suite.status === "completed" && suite.conclusion && !PASSING.has(suite.conclusion))) return "failure";
  if (counted.some((suite) => suite.status !== "completed")) return "pending";
  return "success";
}
