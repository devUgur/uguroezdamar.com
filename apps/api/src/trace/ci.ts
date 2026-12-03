/** A commit's CI from its check suites (ADR 0062, N3 and N5). */
export type CiState = "success" | "failure" | "pending";

const PASSING = new Set(["success", "neutral", "skipped"]);

/** One state from many suites: red if one is red, pending while one runs, green when all passed. */
export function ciStateOf(suites: { status?: string; conclusion?: string | null }[]): CiState | null {
  if (!suites.length) return null;
  if (suites.some((suite) => suite.status === "completed" && suite.conclusion && !PASSING.has(suite.conclusion))) return "failure";
  if (suites.some((suite) => suite.status !== "completed")) return "pending";
  return "success";
}
