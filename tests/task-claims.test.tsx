import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { TaskClaims } from "../apps/office/src/features/agents/ui/board/TaskClaims";
import { claimLine, claimsBrief, claimsOf, CLAIMS_MAX, saveClaims, type ClaimInput } from "../apps/api/src/work/claims.ts";
import { filePlan } from "../apps/api/src/work/file-plan.ts";
import { discardDraft } from "../apps/api/src/work/plan.ts";
import { PLAN_DRAFT, type PlanDraft, planProblems } from "../apps/api/src/workflow/plan-draft.ts";
import { apiHarness } from "./_helpers/api-env.ts";

/**
 * Hardening plan H5a: every ticket of a plan carries its validation contract, a short list of statements with the
 * proof each one asks for. The planner writes it, the platform numbers and keeps it, and the ticket shows it.
 */
const PROJECT = "uguroezdamar";
const claim = (extra: Partial<ClaimInput> = {}): ClaimInput => ({ when: "eine falsche E-Mail eingegeben wird", then: "zeigt das Formular die Meldung „Unbekannte Adresse“", evidence: "test", with: "tests/login.test.ts: unbekannte Adresse", ...extra });
const plan = (claims: ClaimInput[]): PlanDraft => ({
  epics: [{ key: "auth", title: "Anmeldung", goal: "Kunden können sich anmelden.", tickets: [
    { key: "login", title: "Login", kind: "story", description: "Anmeldung per E-Mail, mit Tests.", acceptanceCriteria: ["Login klappt"], claims, serves: "Meilenstein 1: Anmeldung klappt", points: 3, areas: ["src/auth"] },
  ] }],
  sprints: [{ name: "Sprint 1", goal: "Kunden können sich anmelden.", tickets: ["login"] }],
});

describe("the validation contract of a ticket", () => {
  it("belongs to every ticket of a plan: one to seven claims, each with its proof", () => {
    expect(PLAN_DRAFT.safeParse(plan([claim()])).success).toBe(true);
    expect(PLAN_DRAFT.safeParse(plan([])).success).toBe(false);
    expect(PLAN_DRAFT.safeParse(plan(Array.from({ length: CLAIMS_MAX + 1 }, () => claim()))).success).toBe(false);
    expect(PLAN_DRAFT.safeParse(plan([{ ...claim(), evidence: "screenshot" as never }])).success).toBe(false);
    const { claims: _none, ...bare } = plan([claim()]).epics[0]!.tickets[0]!;
    expect(PLAN_DRAFT.safeParse({ ...plan([claim()]), epics: [{ ...plan([claim()]).epics[0]!, tickets: [bare] }] }).success).toBe(false);
  });

  it("refuses a claim only Ugur could prove, naming it", () => {
    expect(planProblems(plan([claim()]))).toEqual([]);
    const problems = planProblems(plan([claim(), claim({ when: "die Seite auf dem iPhone geladen wird", then: "ist sie in unter 2 s da, von Ugur gemessen", evidence: "response", with: "Messung im Web Inspector" })])).join("\n");
    expect(problems).toContain("Prüfaussagen, die nur Ugur belegen könnte: login A2");
  });

  it("is filed with the ticket, numbered in the planner's order, shown by the API and gone with a discarded draft", async () => {
    const h = apiHarness();
    const initiative = (await h.request("/api/tasks", { method: "POST", body: { projectId: PROJECT, kind: "initiative", title: "Anmeldung", description: "Kunden sollen sich anmelden können." } })).body as { id: string };
    expect(initiative.id).toBeTruthy();
    const second = claim({ when: "`pnpm check` läuft", then: "endet es mit Code 0", evidence: "command", with: "pnpm check" });
    await filePlan(h.env, { actor: "agent:product-owner", tenantId: "owner", scopes: [] }, { projectId: PROJECT, initiativeId: initiative.id, plan: plan([claim(), second]) });

    const listed = (await h.request(`/api/tasks?project=${PROJECT}`)).body as { id: string; title: string; claims: { key: string; when: string; evidence: string; with: string; state: string; proof: string | null }[] }[];
    const login = listed.find((task) => task.title === "Login")!;
    expect(login.claims).toEqual([
      expect.objectContaining({ key: "A1", when: "eine falsche E-Mail eingegeben wird", evidence: "test", state: "open", proof: null }),
      expect.objectContaining({ key: "A2", evidence: "command", with: "pnpm check", state: "open" }),
    ]);
    // An epic has none.
    expect(listed.find((task) => task.title === "Anmeldung" && task.id !== initiative.id)?.claims).toEqual([]);

    // What a run on the ticket reads.
    const brief = claimsBrief(await claimsOf(h.db, "owner", login.id));
    expect(brief).toContain("Prüfaussagen (vor der Arbeit festgelegt");
    expect(brief).toContain("- A2 WENN `pnpm check` läuft, DANN endet es mit Code 0 (Beleg: Befehl – pnpm check)");
    expect(claimsBrief([])).toBe("");
    expect(claimLine({ key: "A1", when: "x gilt", then: "y folgt", evidence: "code", with: "src/a.ts" })).toBe("A1 WENN x gilt, DANN y folgt (Beleg: Stelle im Code – src/a.ts)");

    // Written whole: a second contract replaces the first.
    await saveClaims(h.db, "owner", login.id, [second]);
    expect((await claimsOf(h.db, "owner", login.id)).map((entry) => [entry.key, entry.with])).toEqual([["A1", "pnpm check"]]);

    await discardDraft(h.env, "owner", initiative.id);
    expect((await h.db.prepare("SELECT COUNT(*) AS n FROM task_claims").first<{ n: number }>())?.n).toBe(0);
  });

  it("stands in the ticket, and a ticket without one shows nothing", () => {
    expect(renderToStaticMarkup(<TaskClaims claims={[]} />)).toBe("");
    const html = renderToStaticMarkup(<TaskClaims claims={[
      { key: "A1", when: "eine falsche E-Mail eingegeben wird", then: "zeigt das Formular eine Meldung", evidence: "test", with: "tests/login.test.ts", state: "open", proof: null },
      { key: "A2", when: "pnpm check läuft", then: "endet es mit Code 0", evidence: "command", with: "pnpm check", state: "failed", proof: "Code 1: Lint-Fehler in src/auth.ts" },
    ]} />);
    expect(html).toContain("Prüfaussagen");
    expect(html).toContain("Wenn eine falsche E-Mail eingegeben wird, dann zeigt das Formular eine Meldung.");
    expect(html).toContain("Beleg: Test · tests/login.test.ts");
    expect(html).toContain("offen");
    expect(html).toContain("nicht erfüllt");
    expect(html).toContain("Befund: Code 1: Lint-Fehler in src/auth.ts");
  });
});
