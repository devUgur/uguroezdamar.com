import { describe, expect, it } from "vitest";
import { reviewHasPassingEvidence } from "../apps/api/src/runtime/thread-runtime.ts";

/**
 * When QA may pass on its own (local-developer-plan.md): a complete diff and a real, green run of exactly the PR's
 * head commit, from the repository's CI or from code_verify on the node or workstation. A red CI still blocks.
 */
const HEAD = "d96a857".padEnd(40, "0");
const criteria = "- Konfiguration liegt vor\n- markdownlint läuft ohne Befund";

function result(tool: string, preview: unknown) {
  return { type: "tool_result", data: JSON.stringify({ tool, ok: true, preview: JSON.stringify(preview) }) };
}

const pull = result("repo_read_pull_request", { truncated: false, head: { sha: HEAD }, files: [{ patch: "+{}", patchTruncated: false }] });
const verified = (state: string, commit = HEAD) => ({ type: "code_verified", data: JSON.stringify({ way: "node", state, commit }) });
const checks = (list: unknown[], ref = HEAD) => result("repo_check_status", { ref, checks: list });

describe("evidence for a passing review", () => {
  it("accepts a green node run of the head commit when the repository has no CI", () => {
    expect(reviewHasPassingEvidence(criteria, [pull, checks([]), verified("passed")], ["code_verify node: passed"])).toBe(true);
  });

  it("does not accept a run of another commit, a red run or a red CI", () => {
    expect(reviewHasPassingEvidence(criteria, [pull, checks([]), verified("passed", "f".repeat(40))], ["x"])).toBe(false);
    expect(reviewHasPassingEvidence(criteria, [pull, checks([]), verified("failed")], ["x"])).toBe(false);
    expect(reviewHasPassingEvidence(criteria, [pull, checks([{ status: "completed", conclusion: "failure" }]), verified("passed")], ["x"])).toBe(false);
  });

  it("still accepts green CI alone, and nothing without criteria or a complete diff", () => {
    expect(reviewHasPassingEvidence(criteria, [pull, checks([{ status: "completed", conclusion: "success" }])], ["ci"])).toBe(true);
    expect(reviewHasPassingEvidence(null, [pull, verified("passed")], ["x"])).toBe(false);
    const cut = result("repo_read_pull_request", { truncated: true, head: { sha: HEAD }, files: [] });
    expect(reviewHasPassingEvidence(criteria, [cut, verified("passed")], ["x"])).toBe(false);
  });
});
