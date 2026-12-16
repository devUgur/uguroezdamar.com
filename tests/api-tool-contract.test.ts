import { AGENTS } from "../apps/api/src/agents/registry.ts";
import { defineTool, modelSchema, z } from "../apps/api/src/core/tool.ts";
import { allTools, toolByName } from "../apps/api/src/tools/registry.ts";
import { TOOL_NAMES } from "../apps/api/src/tools/names.ts";
import { ToolInputError, type ToolContext } from "../apps/api/src/tools/port.ts";

/**
 * The tool contract (agent architecture audit, A1): one Zod schema per tool gives the model's JSON Schema, the check
 * before policy and approval, and typed arguments. Tool specs go into every model step, so their size is guarded.
 */
// 10,386 before A1; +graph_neighbors (G1, 01.12.2026): 10,726.
// +project_profile (ADR 0058, B1, 01.12.2026), only the planner carries it: 11,130.
// +plan_submit (B3), only the planner: about 1,650 characters once per planning step, instead of one model step per
// ticket and sprint with task_create and sprint_propose: 12,781.
// +kind and options in ask_owner (Projektfabrik F1, 03.12.2026): Ugur answers with one click: 12,969.
// +situation and offer_choices (flow plan K3/K4, 03.12.2026), only in conversations, never in ticket runs; the choice
// comes in the same model round as the answer instead of a second one: 14,384.
// +delegate (orchestration plan O2, 03.12.2026), only in conversations: the Assistent hands work on instead of writing
// it himself, and lost his writing tools for it: 15,054.
// +work_amend (05.12.2026), only in conversations: an answer of Ugur goes into the running ticket or initiative instead
// of a new initiative; with separate on initiative_start and delegate: 15,885.
// +serves and enabler on each ticket of plan_submit (Planungs-Pipeline PL4, 08.12.2026): 15,971.
// +project_manage and approvals_decide (ADR 0073, 12.12.2026), only in the Assistent's conversations and only while the
// owner's mandate is on: he manages projects and decides the team's approvals on Ugur's word, one tool with an action
// instead of seven: 17,315. +ticket_control and the release action, under the same conditions: 17,910.
// +team_settings, likewise.
// +claims on each ticket of plan_submit and of a patch (hardening plan H5a, 12.12.2026): 19,076.
// +fromLine of repo_read_file (audit, 12.12.2026): reading in sections, so a result is never cut in the middle.
// +skill_read (ADR 0068, O7c, 13.12.2026), every role: a skill's text comes on demand instead of standing in a prompt.
// +ci_logs, repo_diff, ref of repo_search_code and edits of repo_commit_files (efficiency plan E17, 14.12.2026): why the
// CI is red, a diff before there is a pull request, and a change without resending the whole file; measured 20,323.
// +report_submit and patch_submit (audit 16.12.2026, C1), each only in its own step: the result as checked arguments
// instead of a JSON block in text; the patch's schema replaces the form the review's prompt spelled out: 23,822.
const SPEC_BUDGET_CHARS = 23_840;

describe("tool contract", () => {
  it("every registered tool is defined with a schema and a unique name", () => {
    const names = allTools().map((tool) => tool.spec.name);
    expect(new Set(names).size).toBe(names.length);
    for (const tool of allTools()) {
      expect(tool.input, tool.spec.name).toBeDefined();
      expect(tool.spec.parameters).toMatchObject({ type: "object" });
      expect(JSON.stringify(tool.spec.parameters)).not.toMatch(/\$schema|additionalProperties|9007199254740991/);
    }
  });

  it("names every tool once in tools/names.ts, which agents are typed against", () => {
    expect([...allTools().map((tool) => tool.spec.name)].sort()).toEqual([...TOOL_NAMES].sort());
  });

  it("every tool an agent names exists", () => {
    for (const agent of Object.values(AGENTS)) for (const name of agent.tools) expect(toolByName(name), `${agent.id}: ${name}`).toBeDefined();
  });

  it("keeps the tool specs within the token budget", () => {
    expect(JSON.stringify(allTools().map((tool) => tool.spec)).length).toBeLessThanOrEqual(SPEC_BUDGET_CHARS);
  });

  it("refuses incomplete calls with a message for the model, before any approval", () => {
    const commit = toolByName("repo_commit_files")!;
    expect(commit.check?.({ branch: "agent/a", message: "x", files: [] })).toMatch(/Keine Dateien/);
    expect(commit.check?.({ branch: "agent/a", message: "x", files: [{ path: "a" }] })).toMatch(/content fehlt/);
    expect(toolByName("repo_read_file")!.check?.({})).toBe('Argument "path" fehlt.');
    expect(toolByName("repo_read_file")!.check?.({ path: "  " })).toBe('Argument "path" fehlt oder ist leer.');
    expect(toolByName("repo_list_pull_requests")!.check?.({ state: "merged" })).toBe('Argument "state": erlaubt ist open, closed, all.');
    // The problem comes with the form of the argument it is in (efficiency plan E9).
    expect(toolByName("ask_owner")!.check?.({ questions: [{ why: "x" }] })).toBe('Argument "questions[0].question" fehlt. Form von "questions": [{"question":"…","why":"…"}]');
  });

  it("treats null as left out and coerces numbers the model sends as text", async () => {
    let seen: unknown;
    const probe = defineTool({
      name: "probe",
      description: "test",
      input: z.object({ number: z.coerce.number().int(), note: z.string().optional() }),
      async run(args) {
        seen = args;
        return args.number + 1;
      },
    });
    expect(probe.check?.({ number: "7", note: null })).toBeNull();
    expect(await probe.run({ number: "7", note: null }, {} as ToolContext)).toBe(8);
    expect(seen).toEqual({ number: 7 });
    await expect(probe.run({}, {} as ToolContext)).rejects.toBeInstanceOf(ToolInputError);
  });

  it("sends the model a compact schema", () => {
    expect(modelSchema(z.object({ a: z.string().trim().min(1).describe("d"), n: z.number().int().optional(), list: z.array(z.string()).min(1) }))).toEqual({
      type: "object",
      properties: { a: { type: "string", description: "d" }, n: { type: "integer" }, list: { type: "array", items: { type: "string" } } },
      required: ["a", "list"],
    });
  });

  it("carries its own preview length instead of a name check in the loop", () => {
    expect(toolByName("repo_read_pull_request")!.previewChars).toBe(40_000);
    expect(toolByName("repo_read_file")!.previewChars).toBeUndefined();
  });
});
