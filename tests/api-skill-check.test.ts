import { afterEach, describe, expect, it, vi } from "vitest";
// The API first, as the application loads it: the modules below are part of its import graph.
import { apiHarness } from "./_helpers/api-env.ts";
import { skillStamp } from "../apps/api/src/core/skill.ts";
import { type CaseResult, type RoundView, runMeasures, skillChecks } from "../apps/api/src/evaluation/regression.ts";
import { SKILLS } from "../apps/api/src/skills/catalog.ts";
import { readSkill, stepSkills } from "../apps/api/src/skills/runtime.ts";
import { skillCheckWords } from "../apps/office/src/features/quality/ui/skillCheckWords.ts";

/**
 * The skill check (efficiency plan E16): a round of the regression collection can run without a built-in skill, and
 * the same cases with it and without it show what it is worth. Nothing here calls a model.
 */
const owner = { "x-portal-scopes": "organization:write" };
const HEAD = "a".repeat(40);
const json = (data: unknown, status = 200) => new Response(JSON.stringify(data), { status, headers: { "content-type": "application/json" } });

function setup() {
  const agents = { get: () => ({ chat: async () => ({ accepted: true }), resume: async () => ({ accepted: true }), stop: async () => undefined }) };
  const h = apiHarness({ AGENTS: agents, AGENT_GITHUB_TOKEN: "test-token" });
  vi.stubGlobal("fetch", vi.fn(async (input: string | URL) => (String(input).includes("/git/ref/heads/main") ? json({ object: { sha: HEAD } }) : json({ message: "Not Found" }, 404))));
  return h;
}

async function project(h: ReturnType<typeof setup>) {
  await h.db.prepare("INSERT INTO projects (id, tenant_id, name, repo, status, default_branch, write_mode) VALUES ('mnp', 'owner', 'Mein neues Projekt', 'devUgur/mein-neues-projekt', 'active', 'main', 'pr-only')").run();
  await h.db.prepare("INSERT INTO project_policies (tenant_id, project_id, level) VALUES ('owner', 'mnp', 'manual')").run();
  await h.request("/api/regression/cases", { method: "POST", headers: owner, body: { projectId: "mnp", title: "Fälligkeitsdatum", acceptance: "- Spalte due_at vorhanden" } });
}

const start = (h: ReturnType<typeof setup>, body: Record<string, unknown>) => h.request("/api/regression/rounds", { method: "POST", headers: owner, body: { projectId: "mnp", ...body } });

afterEach(() => vi.unstubAllGlobals());

describe("a round without a skill", () => {
  it("takes the skill from the prompts of its tickets and from skill_read, and from nobody else", async () => {
    const h = setup();
    await project(h);
    const started = await start(h, { withoutSkills: ["git-workflow", "schema-migration"] });
    expect(started.status).toBe(201);
    const { roundId } = started.body as { roundId: string };
    const ticket = (await h.db.prepare("SELECT id FROM tasks WHERE eval_round_id = ?").bind(roundId).first<{ id: string }>())!;
    const { id: ordinary } = (await h.request("/api/tasks", { method: "POST", body: { title: "Gewöhnlich", projectId: "mnp" } })).body as { id: string };
    const scope = { role: "developer", step: "implement", profile: null, projectId: "mnp" };

    const without = await stepSkills(h.env, "owner", { ...scope, taskId: ticket.id });
    // Neither whole nor as a line; the other skills of the step stay.
    expect(without).not.toContain("git-workflow");
    expect(without).not.toContain("schema-migration");
    expect(without).toContain("- dependency-change:");
    const usual = await stepSkills(h.env, "owner", { ...scope, taskId: ordinary });
    expect(usual).toContain("### git-workflow");
    expect(usual).toContain("- schema-migration:");
    expect(await stepSkills(h.env, "owner", scope)).toBe(usual);

    const reach = { agentId: "developer", projectId: "mnp" };
    expect(await readSkill(h.env, "owner", { ...reach, taskId: ticket.id }, "schema-migration")).toMatchObject({ error: expect.stringContaining("abgeschaltet") });
    expect(await readSkill(h.env, "owner", { ...reach, taskId: ordinary }, "schema-migration")).toMatchObject({ name: "schema-migration" });

    // The round says what it left out, and is named after it when the owner gave no name.
    const view = (await h.request("/api/regression?project=mnp")).body as { rounds: RoundView[]; skills: { id: string }[]; skillChecks: unknown[] };
    expect(view.rounds[0]).toMatchObject({ label: "ohne git-workflow, schema-migration", withoutSkills: ["git-workflow", "schema-migration"], changedSkills: [] });
    expect(view.skills.map((skill) => skill.id)).toContain("schema-migration");
    expect(view.skillChecks).toEqual([]);
  });

  it("is refused for a skill that does not exist, and for too many at once", async () => {
    const h = setup();
    await project(h);
    expect((await start(h, { withoutSkills: ["gibt-es-nicht"] })).status).toBe(400);
    expect((await start(h, { withoutSkills: ["git-workflow", "schema-migration", "security-review", "ui-implementation"] })).status).toBe(400);
    expect((await start(h, {})).status).toBe(201);
  });

  it("knows when a skill changed since it began", async () => {
    const h = setup();
    await project(h);
    const { roundId } = (await start(h, {})).body as { roundId: string };
    const stamps = Object.fromEntries(SKILLS.map((skill) => [skill.id, skillStamp(skill)]));
    await h.db.prepare("UPDATE eval_rounds SET skill_stamps = ? WHERE id = ?").bind(JSON.stringify({ ...stamps, "schema-migration": "alt" }), roundId).run();
    expect(((await h.request("/api/regression?project=mnp")).body as { rounds: RoundView[] }).rounds[0]!.changedSkills).toEqual(["schema-migration"]);
    // The stamp follows the text and the scope, nothing else.
    const skill = SKILLS.find((entry) => entry.id === "schema-migration")!;
    expect(skillStamp({ ...skill })).toBe(skillStamp(skill));
    expect(skillStamp({ ...skill, rules: [...skill.rules, "Neu."] })).not.toBe(skillStamp(skill));
    expect(skillStamp({ ...skill, load: undefined })).not.toBe(skillStamp(skill));
  });
});

describe("what a skill is worth", () => {
  const result = (over: Partial<CaseResult>): CaseResult => ({
    caseId: "c1", title: "Fall", taskId: "t1", outcome: "accepted", passed: true, attempts: 1, model: "anthropic/claude-sonnet-5-5", place: "cloud", costUsd: 0, minutes: 5, threadId: null, toolCalls: 10, filesRead: 3, tokens: 10_000, skillReads: [], ...over,
  });
  const round = (over: Partial<RoundView>): RoundView => ({
    id: "r", projectId: "mnp", label: "Runde", status: "closed", createdAt: 0, closedAt: 1, results: [], firstPass: null, finalPass: null, costUsd: 0, meanToolCalls: null, meanFilesRead: null, withoutSkills: [], changedSkills: [], meanTokens: null, ...over,
  });

  it("is the same cases with it and without it: pass rate, tokens, and whether it was read", () => {
    const withIt = round({ id: "mit", label: "alle Skills", results: [
      result({ caseId: "c1", tokens: 12_000, skillReads: ["schema-migration"] }),
      result({ caseId: "c2", tokens: 8_000 }),
      result({ caseId: "c3", outcome: "open", passed: false }),
    ] });
    const without = round({ id: "ohne", label: "ohne schema-migration", withoutSkills: ["schema-migration"], results: [
      result({ caseId: "c1", outcome: "rework", passed: true, tokens: 20_000 }),
      result({ caseId: "c2", outcome: "failed", passed: false, tokens: 6_000 }),
      result({ caseId: "c3" }),
    ] });
    // Newest first. Case 3 is open in one round and stays out.
    expect(skillChecks([without, withIt])).toEqual([{
      skill: "schema-migration", projectId: "mnp", withRound: { id: "mit", label: "alle Skills" }, withoutRound: { id: "ohne", label: "ohne schema-migration" }, cases: 2,
      firstPass: { with: 1, without: 0 }, finalPass: { with: 1, without: 0.5 }, meanTokens: { with: 10_000, without: 13_000 }, reads: 1, stale: false, sameModels: true,
    }]);
  });

  it("says when the numbers describe an older skill or another model, and compares nothing across projects", () => {
    const withIt = round({ id: "mit", changedSkills: ["schema-migration"], results: [result({ model: "openrouter/free" })] });
    const without = round({ id: "ohne", withoutSkills: ["schema-migration"], results: [result({})] });
    expect(skillChecks([without, withIt])[0]).toMatchObject({ stale: true, sameModels: false });
    expect(skillChecks([without, round({ id: "fremd", projectId: "anderes", results: [result({})] })])).toEqual([]);
    expect(skillChecks([without])).toEqual([]);
  });

  it("counts a skill as read from the tool calls of the ticket", () => {
    const measures = runMeasures([
      { task_id: "t1", tool: "skill_read", args_preview: '{"name":"schema-migration"}' },
      { task_id: "t1", tool: "skill_read", args_preview: '{"name":"schema-migration"}' },
      { task_id: "t1", tool: "repo_read_file", args_preview: '{"path":"a.ts"}' },
    ]);
    expect(measures.get("t1")).toEqual({ toolCalls: 3, filesRead: 1, skillReads: ["schema-migration"] });
  });

  it("is put into words that name what limits it", () => {
    const check = { skill: "schema-migration", projectId: "mnp", withRound: { id: "a", label: "a" }, withoutRound: { id: "b", label: "b" }, cases: 2, firstPass: { with: 1, without: 0.5 }, finalPass: { with: 1, without: 1 }, meanTokens: { with: 10_000, without: 13_000 }, reads: 1, stale: false, sameModels: true };
    expect(skillCheckWords(check)).toMatchObject({ firstPass: "100 % mit, 50 % ohne", verdict: "Mit Skill 50 Punkte mehr im ersten Anlauf.", alert: false, limits: ["Nur 2 Aufgaben: ein Hinweis, kein Beweis."] });
    expect(skillCheckWords({ ...check, cases: 12, firstPass: { with: 0.5, without: 0.5 }, finalPass: { with: 0.5, without: 0.75 }, stale: true, sameModels: false })).toMatchObject({
      verdict: "Mit Skill 25 Punkte weniger am Ende.", alert: true, limits: ["Der Skill wurde seitdem geändert: neu messen.", "Die Runden liefen mit verschiedenen Modellen: Der Unterschied kann am Modell liegen."],
    });
    expect(skillCheckWords({ ...check, cases: 12, firstPass: { with: 0.5, without: 0.5 } }).verdict).toBe("Kein Unterschied in der Bestehensquote.");
  });
});
