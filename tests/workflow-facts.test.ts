import { describe, expect, it } from "vitest";
import { recordEdges } from "../apps/api/src/knowledge/graph.ts";
import { deliveryFacts, factsText } from "../apps/api/src/workflow/facts.ts";
import { apiHarness } from "./_helpers/api-env.ts";

/** Handoffs carry what the platform recorded, not what the next role has to find in text (ADR 0056, A5). */
describe("delivery facts", () => {
  it("names pull request, last commit, verification and files of a ticket", async () => {
    const h = apiHarness();
    await recordEdges(h.env.DB, {
      tenantId: "owner",
      projectId: "p",
      origin: "tool:repo_commit_files",
      edges: [
        { from: "task:t1", type: "committed", to: "commit:aaaaaaaaaaaaaaaa", evidence: "https://github.com/o/r/commit/a" },
        { from: "commit:aaaaaaaaaaaaaaaa", type: "touches", to: "file:src/b.ts" },
        { from: "commit:aaaaaaaaaaaaaaaa", type: "touches", to: "file:src/a.ts" },
        { from: "task:t1", type: "opened", to: "pr:12", toLabel: "#12 X", evidence: "https://github.com/o/r/pull/12" },
        { from: "task:other", type: "opened", to: "pr:13", evidence: "https://github.com/o/r/pull/13" },
      ],
    });
    await h.db.prepare("INSERT INTO events (tenant_id, task_id, type, data) VALUES ('owner', 't1', 'code_verified', ?)").bind(JSON.stringify({ way: "ci", state: "passed", ref: "agent/x", commit: "aaaaaaaaaaaaaaaa" })).run();
    const facts = await deliveryFacts(h.env.DB, "owner", "p", "t1");
    expect(facts).toEqual({
      pullRequest: { number: 12, url: "https://github.com/o/r/pull/12" },
      commit: { sha: "aaaaaaaaaaaaaaaa", url: "https://github.com/o/r/commit/a" },
      files: ["src/a.ts", "src/b.ts"],
      verify: { state: "passed", ref: "agent/x", commit: "aaaaaaaaaaaaaaaa", way: "ci" },
    });
    expect(factsText(facts)).toBe(
      "Pull Request: #12 https://github.com/o/r/pull/12\nLetzter Commit: aaaaaaaaaaaa\nLetzte Prüfung (code_verify): passed auf aaaaaaaaaaaa, Weg ci\nGeänderte Dateien (2): src/a.ts, src/b.ts",
    );
  });

  it("says nothing when nothing was recorded", async () => {
    const h = apiHarness();
    const facts = await deliveryFacts(h.env.DB, "owner", "p", "leer");
    expect(facts).toEqual({ pullRequest: null, commit: null, files: [], verify: null });
    expect(factsText(facts)).toBe("");
  });
});
