import { describe, expect, it, vi } from "vitest";
import { reviewHasPassingEvidence } from "../apps/api/src/runtime/thread-runtime.ts";
import { SubrequestBudget } from "../apps/api/src/runtime/budget.ts";
import { isLockFile } from "../apps/api/src/tools/github.ts";
import type { ToolContext } from "../apps/api/src/tools/port.ts";
import { toolByName } from "../apps/api/src/tools/registry.ts";
import { apiHarness } from "./_helpers/api-env.ts";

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

  it("passes VS-8: green CI on the head, asked with a short SHA, with a cancelled duplicate left out (07.12.2026)", async () => {
    const success = { status: "completed", conclusion: "success" };
    // The tool names the full commit and keeps only the latest run per check.
    const status = result("repo_check_status", { ref: "d96a857", commit: HEAD, checks: [{ name: "check", ...success }, { name: "CodeRabbit", ...success }] });
    expect(reviewHasPassingEvidence(criteria, [pull, status, { type: "code_verified", data: JSON.stringify({ way: "ci", state: "passed", commit: HEAD }) }], ["ci: passed"])).toBe(true);
    expect(reviewHasPassingEvidence(criteria, [pull, status], ["ci: passed"])).toBe(true);
    expect(reviewHasPassingEvidence(criteria, [pull, checks([{ status: "completed", conclusion: "skipped" }, success])], ["ci"])).toBe(true);
    // Red checks of the head still block, also when asked with a short SHA.
    const red = result("repo_check_status", { ref: "d96a857", commit: HEAD, checks: [{ name: "check", status: "completed", conclusion: "failure" }] });
    expect(reviewHasPassingEvidence(criteria, [pull, red, verified("passed")], ["x"])).toBe(false);

    vi.stubGlobal("fetch", vi.fn(async () => new Response(JSON.stringify({ check_runs: [
      { id: 1, name: "check", status: "completed", conclusion: "cancelled", html_url: "u", head_sha: HEAD },
      { id: 2, name: "check", status: "completed", conclusion: "success", html_url: "u", head_sha: HEAD },
    ] }))));
    const context: ToolContext = { env: apiHarness({ AGENT_GITHUB_TOKEN: "token" }).env, tenantId: "owner", agentId: "reviewer", projectId: "p", repo: "devUgur/video-studio", budget: new SubrequestBudget() };
    const read = (await toolByName("repo_check_status")!.run({ ref: "d96a857" }, context)) as { commit: string; checks: { conclusion: string }[]; replaced?: number };
    expect(read).toMatchObject({ commit: HEAD, checks: [{ conclusion: "success" }], replaced: 1 });
    vi.unstubAllGlobals();
  });

  it("reads a pull request with a lock file whole: the lock file's diff is left out, not the files after it (MNP-12)", async () => {
    vi.stubGlobal("fetch", vi.fn(async (input: string | URL) => {
      const url = String(input);
      const json = (value: unknown) => new Response(JSON.stringify(value));
      if (url.endsWith("/pulls/18")) return json({ number: 18, title: "MNP-12: Startseite", body: "", state: "open", draft: false, head: { ref: "agent/MNP-12-startseite", sha: HEAD, repo: { full_name: "devUgur/mein-neues-projekt" } }, base: { ref: "main", repo: { full_name: "devUgur/mein-neues-projekt" } }, user: { login: "devUgur", type: "User" } });
      return json([
        { filename: "index.html", status: "added", additions: 100, deletions: 0, patch: "+<!doctype html>" },
        { filename: "package-lock.json", status: "added", additions: 2_000, deletions: 0, patch: `+${"x".repeat(60_000)}` },
        { filename: "package.json", status: "modified", additions: 3, deletions: 1, patch: '+    "check": "html-validate index.html"' },
      ]);
    }));
    const context: ToolContext = { env: apiHarness({ AGENT_GITHUB_TOKEN: "token" }).env, tenantId: "owner", agentId: "reviewer", projectId: "p", repo: "devUgur/mein-neues-projekt", budget: new SubrequestBudget() };
    const read = (await toolByName("repo_read_pull_request")!.run({ number: 18 }, context)) as { truncated: boolean; files: { path: string; patch: string; generated?: boolean }[] };
    expect(read.truncated).toBe(false);
    expect(read).not.toHaveProperty("foreign");
    expect(read.files.find((file) => file.path === "package.json")?.patch).toContain("html-validate");
    expect(read.files.find((file) => file.path === "package-lock.json")).toMatchObject({ generated: true, patch: expect.stringMatching(/Lockfile/) });
    expect(isLockFile("apps/web/pnpm-lock.yaml")).toBe(true);
    expect(isLockFile("package.json")).toBe(false);
    // So a green run of the head passes, as the reviewer found.
    expect(reviewHasPassingEvidence(criteria, [result("repo_read_pull_request", read), checks([]), verified("passed")], ["code_verify: passed"])).toBe(true);
    vi.unstubAllGlobals();
  });
});
