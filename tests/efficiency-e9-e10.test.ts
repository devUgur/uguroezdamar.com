import { describe, expect, it } from "vitest";
import type { ChatMessage } from "../apps/api/src/models/port.ts";
import { SubrequestBudget } from "../apps/api/src/runtime/budget.ts";
import { type ModelTurn, runAgentLoop } from "../apps/api/src/runtime/loop.ts";
import { defineTool, formOf, z } from "../apps/api/src/core/tool.ts";
import { toolByName } from "../apps/api/src/tools/registry.ts";
import { GUIDE_FILES, mapOf, projectMap } from "../apps/api/src/projects/map.ts";
import type { Env } from "../apps/api/src/env.ts";
import type { ToolContext } from "../apps/api/src/tools/port.ts";
import { sqliteD1 } from "./_helpers/sqlite-d1.ts";

/**
 * Efficiency plan E9 and E10. E9: models sent lists as JSON text and heard "missing"; they sent the same call again
 * (12.12.2026: 71 of 200 commits, 29 of 44 questions, 20 of 32 plans). E10: the guide files of a repository are named
 * in the order, with the usual ones it lacks.
 */
describe("a tool error that explains itself (E9)", () => {
  const files = [{ path: "a.md", content: "# A" }];

  it("takes a list or an object sent as JSON text for what it is", async () => {
    const commit = toolByName("repo_commit_files")!;
    expect(commit.check?.({ branch: "agent/a", message: "x", files: JSON.stringify(files) })).toBeNull();
    expect(toolByName("ask_owner")!.check?.({ questions: JSON.stringify([{ question: "Welche Farbe?" }]) })).toBeNull();

    let seen: unknown;
    const probe = defineTool({ name: "probe", description: "test", input: z.object({ items: z.array(z.object({ id: z.string() })), note: z.string().optional() }), async run(args) { seen = args; return {}; } });
    await probe.run({ items: '[{"id":"1"}]', note: '{"kept":"as text"}' }, {} as ToolContext);
    expect(seen).toEqual({ items: [{ id: "1" }], note: '{"kept":"as text"}' });
  });

  it("says what it got instead of 'missing', and shows the form", () => {
    const commit = toolByName("repo_commit_files")!;
    const wrong = commit.check?.({ branch: "agent/a", message: "x", files: "die Dateien von oben" });
    expect(wrong).toContain('Argument "files": erwartet array, bekommen Text.');
    expect(wrong).toContain('Form von "files": [{"path":"…","content":"…"}]');
    // Text that looks like a list but is none stays a wrong type, not a silent success.
    expect(commit.check?.({ branch: "agent/a", message: "x", files: '[{"path": "a.md"' })).toContain("bekommen Text");
    expect(commit.check?.({ branch: "agent/a", message: "x" })).toContain('Argument "files" fehlt. Form von "files":');
    // A problem inside a plan names the form of the whole argument.
    expect(toolByName("plan_submit")!.check?.({ epics: [{ title: "E" }], sprints: [] })).toMatch(/^Argument "epics\[0\]\.\w+" fehlt\./);
  });

  it("gives no form for plain text", () => {
    const tool = z.object({ path: z.string(), files: z.array(z.string()) });
    expect(formOf(tool, "path")).toBe("");
    expect(formOf(tool, "files")).toBe(' Form von "files": ["…"]');
    expect(formOf(tool, "unknown")).toBe("");
  });
});

describe("the guide files of a repository in the order (E10)", () => {
  it("names what is there and what of the usual files is not", () => {
    const map = mapOf(["README.md", "agents.md", "docs/setup.md", "docs/api/routes.md", "docs/architecture/decisions/0001-start.md", "docs/architecture/decisions/0002-db.md", "packages/x/README.md"]);
    expect(map).toContain("Leitdateien dieses Repositories: agents.md, README.md; 2 Dokumente unter docs/; 2 Entscheidungen (ADR) unter docs/architecture/decisions/.");
    expect(map).toContain("Es gibt nicht: CLAUDE.md, CONTRIBUTING.md, PRODUCT.md, PLAN.md.");
    expect(mapOf([...GUIDE_FILES])).toBe(`Leitdateien dieses Repositories: ${GUIDE_FILES.join(", ")}.`);
    expect(mapOf(["notes.md"])).toContain("Leitdateien dieses Repositories: keine.");
  });

  it("says nothing while the index is empty, and reads only the project's files", async () => {
    const db = sqliteD1();
    const env = { DB: db } as unknown as Env;
    expect(await projectMap(env, "owner", "uguroezdamar")).toBe("");
    await db.prepare("INSERT INTO knowledge_sources (tenant_id, project_id, source, version) VALUES ('owner', 'uguroezdamar', 'file:AGENTS.md', 'a'), ('owner', 'uguroezdamar', 'task:1', 'b'), ('owner', 'other', 'file:CLAUDE.md', 'c')").run();
    const map = await projectMap(env, "owner", "uguroezdamar");
    expect(map).toContain("Leitdateien dieses Repositories: AGENTS.md.");
    expect(map).toContain("CLAUDE.md");
    expect(map.indexOf("CLAUDE.md")).toBeGreaterThan(map.indexOf("Es gibt nicht"));
  });
});

describe("the same incomplete call twice (E9)", () => {
  const usage = { inputTokens: 1, outputTokens: 1 };
  const turn = (args: object | null): ModelTurn => ({
    message: args ? { role: "assistant", content: null, toolCalls: [{ id: "c", name: "repo_commit_files", arguments: JSON.stringify(args) }] } : { role: "assistant", content: "Fertig." },
    usage, costUsd: 0, model: "fake/model", attempts: [],
  });

  async function run(turns: ModelTurn[]) {
    const messages: ChatMessage[] = [{ role: "user", content: "Committe" }];
    const budget = new SubrequestBudget(40);
    let call = 0;
    let raised = 0;
    await runAgentLoop({
      system: { role: "system", content: "Entwickler" },
      history: { recent: () => [...messages], append: (message) => void messages.push(message) },
      model: async () => turns[call++]!,
      tools: [toolByName("repo_commit_files")!, toolByName("repo_read_file")!],
      context: { agentId: "developer", budget } as unknown as ToolContext,
      budget,
      policy: async () => { throw new Error("an incomplete call never reaches the policy"); },
      requestApproval: async () => { throw new Error("nor an approval"); },
      emit: async () => undefined,
      delta: () => undefined,
      struggling: () => { raised += 1; },
      stepsDone: 0,
      maxSteps: 12,
    });
    return raised;
  }

  it("hands the rest of the run to a stronger model, once", async () => {
    expect(await run([turn({ branch: "agent/a", message: "eins" }), turn(null)])).toBe(0);
    expect(await run([turn({ branch: "agent/a", message: "eins" }), turn({ branch: "agent/a", message: "zwei" }), turn({ branch: "agent/a", message: "drei" }), turn(null)])).toBe(1);
  });
});
