import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { readFlows } from "../apps/api/scripts/definitions.ts";
import { codeStep, FLOW_DEFINITIONS, onTicket, producedBy, verdictStep, writesArtifacts } from "../apps/api/src/workflow/flows.ts";
import { GOAL_STEP, PRODUCT_CHARS, PRODUCT_FILE } from "../apps/api/src/workflow/onboarding.ts";
import { PLANNER } from "../apps/api/src/workflow/planning.ts";
import { REVIEW_STEP } from "../apps/api/src/workflow/review.ts";

/**
 * Orchestration plan O1 (03.12.2026): the flows are files of building blocks, and the engine acts on what a block says
 * about itself (what it produces and reads, how its flow ends), never on its name. A new step or flow is a file. The
 * four flows were moved without a change of behaviour; the workflow tests are the proof, these tests guard the seams.
 */
function flowDir(files: Record<string, string>): string {
  const root = mkdtempSync(join(tmpdir(), "flows-"));
  for (const [path, text] of Object.entries(files)) {
    mkdirSync(join(root, path, ".."), { recursive: true });
    writeFileSync(join(root, path), text);
  }
  return root;
}
const flow = (fields: string) => `---\nname: x\norder: 1\nlabel: X\n${fields}\n---\nHinweis.\n`;
const step = (name: string, fields: string) => `---\nname: ${name}\nlabel: ${name}\n${fields}\n---\nTu das.\n`;
const ROLES = ["developer", "reviewer", "product-owner"];

describe("flows as building blocks (orchestration plan O1)", () => {
  it("reads the flows from their files, with what each step produces", () => {
    expect(Object.keys(FLOW_DEFINITIONS)).toEqual(["onboarding", "planning", "delivery", "review", "quick", "ci-failure", "upkeep"]);
    expect([codeStep("delivery"), verdictStep("delivery"), onTicket("delivery"), writesArtifacts("delivery")]).toEqual(["implement", "qa", true, false]);
    expect([codeStep("planning"), onTicket("planning"), writesArtifacts("planning")]).toEqual([null, false, true]);
    expect(FLOW_DEFINITIONS.planning!.steps.map((entry) => entry.produces)).toEqual(["notes", "design", "plan"]);
    expect(FLOW_DEFINITIONS.review!.finish).toBe("empty-patch");
    expect(FLOW_DEFINITIONS.delivery!.finish).toBe("autonomy");
    // Steps of earlier versions have no block: their old runs are left alone.
    expect(producedBy("planning", "architecture")).toBeNull();
  });

  it("keeps the names other modules rely on in the files", () => {
    expect(producedBy("onboarding", GOAL_STEP)).toBe("goal");
    expect(producedBy("review", REVIEW_STEP)).toBe("patch");
    const planner = [FLOW_DEFINITIONS.planning!.steps.find((entry) => entry.redrafts), FLOW_DEFINITIONS.onboarding!.steps[0], FLOW_DEFINITIONS.review!.steps[0]];
    expect(planner.map((entry) => entry?.agentId)).toEqual([PLANNER, PLANNER, PLANNER]);
    expect(FLOW_DEFINITIONS.onboarding!.steps[0]!.instruction).toContain(PRODUCT_FILE);
    expect(FLOW_DEFINITIONS.onboarding!.steps[0]!.instruction).toContain(PRODUCT_CHARS.toLocaleString("de-DE"));
  });

  it("refuses a flow file that would do the wrong thing, with the reason", () => {
    const base = { "x/FLOW.md": flow("on: ticket\nfinish: owner"), "x/1-build.md": step("build", "role: developer\nproduces: code"), "x/2-check.md": step("check", "role: reviewer\nproduces: verdict") };
    expect(readFlows(ROLES, flowDir(base))[0]?.steps.map((entry) => entry.produces)).toEqual(["code", "verdict"]);
    expect(() => readFlows(ROLES, flowDir({ ...base, "x/1-build.md": step("build", "role: designer\nproduces: code") }))).toThrow(/Rolle „designer“/);
    expect(() => readFlows(ROLES, flowDir({ ...base, "x/1-build.md": step("build", "role: developer\nproduces: plan") }))).toThrow(/plan passt nicht zu einem Ablauf auf ticket/);
    expect(() => readFlows(ROLES, flowDir({ "x/FLOW.md": base["x/FLOW.md"], "x/1-check.md": step("check", "role: reviewer\nproduces: verdict") }))).toThrow(/vor einem Urteil/);
    expect(() => readFlows(ROLES, flowDir({ "x/FLOW.md": base["x/FLOW.md"], "x/1-build.md": base["x/1-build.md"], "x/3-check.md": step("check", "role: reviewer\nproduces: verdict") }))).toThrow(/ohne Lücke/);
    expect(() => readFlows(ROLES, flowDir({ "x/FLOW.md": flow("on: initiative\nfinish: owner"), "x/1-plan.md": step("plan", "role: product-owner\nproduces: plan") }))).toThrow(/subject/);
    expect(() => readFlows(ROLES, flowDir({ ...base, "x/1-build.md": step("build", "role: developer\nproduces: code\nreads: wetter") }))).toThrow(/Eingang „wetter“/);
  });

  it("refuses a flow that starts by itself and does more than report (E18)", () => {
    const head = "on: ticket\nstart: check_failed\nswitch: off\nmax-per-day: 2\nfinish: report\ntickets: 1\nticket-status: ready\nticket-priority: urgent";
    const read = step("read", "role: developer\nproduces: report");
    const build = { "x/1-build.md": step("build", "role: developer\nproduces: code") };
    expect(readFlows(ROLES, flowDir({ "x/FLOW.md": flow(head), "x/1-read.md": read }))[0]).toMatchObject({ start: { event: "check_failed", switch: "off", everyDays: null, maxPerDay: 2 }, report: { maxTickets: 1, status: "ready", priority: "urgent" } });
    expect(() => readFlows(ROLES, flowDir({ "x/FLOW.md": flow(head), ...build }))).toThrow(/gehören zusammen/);
    expect(() => readFlows(ROLES, flowDir({ "x/FLOW.md": flow("on: ticket\nstart: check_failed\nswitch: off\nmax-per-day: 2\nfinish: owner"), ...build }))).toThrow(/endet mit einem Bericht/);
    expect(() => readFlows(ROLES, flowDir({ "x/FLOW.md": flow(head.replace("check_failed", "schedule")), "x/1-read.md": read }))).toThrow(/every-days/);
    expect(() => readFlows(ROLES, flowDir({ "x/FLOW.md": flow(head), "x/1-read.md": read, "x/2-build.md": build["x/1-build.md"] }))).toThrow(/genau einen Schritt/);
  });

  it("leaves step names out of the engine: it acts on what a step produces", () => {
    for (const file of ["engine.ts", "steps.ts", "scorers.ts"]) {
      const source = readFileSync(join(import.meta.dirname, "..", "apps", "api", "src", "workflow", file), "utf8");
      // Compared, queried or started by name; `'qa'` as a ticket's status in SQL is no step and may stay.
      expect(source, file).not.toMatch(/(?:[=!]==\s*|step = |run, )["'](?:implement|qa|intake|plan)["']/);
    }
  });
});
