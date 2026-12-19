import { describe, expect, it } from "vitest";
import type { Env } from "../apps/api/src/env.ts";
// The engine first: it loads the tools before the work modules, as the API's entry does.
import { stepFinished } from "../apps/api/src/workflow/engine.ts";
import { SubrequestBudget } from "../apps/api/src/runtime/budget.ts";
import type { ToolContext } from "../apps/api/src/tools/port.ts";
import { toolByName } from "../apps/api/src/tools/registry.ts";
import { appendNote } from "../apps/api/src/work/amend.ts";
import { keysIn, similarTo, stems } from "../apps/api/src/work/similar.ts";
import { designDecision, designMarked } from "../apps/api/src/workflow/design.ts";
import { ownerOnly, planProblems, type PlanDraft } from "../apps/api/src/workflow/plan-draft.ts";
import { apiHarness } from "./_helpers/api-env.ts";

/**
 * Running work is amended, not repeated (05.12.2026). Ugur's answer to an open question of UGR-11 had become a new
 * initiative "Nachtrag zu den Tickets …" with its own planning and a design step, while UGR-11 waited for a measurement
 * on his iPhone that only he could take. The texts below are those of the dev database, shortened.
 */
const NACHTRAG = [
  "Nachtrag zu den Tickets „Handy-Hänger Menü-Schublade“ (Untersuchen + Beheben): Ugur hat die offene Messfrage beantwortet.",
  "1) Messweg: Messung darf über den Web Inspector (Safari am Mac, iPhone per Kabel) erfolgen. Das Untersuchungsticket soll belegen, wo die ~1 s verloren geht",
  "(Abbau des Schubladen-Inhalts in packages/ui/src/primitives/stage-dialog.tsx, Neuzeichnen in apps/office/src/features/agents/ui/office/useDesk.ts, StageWindow.tsx).",
  "2) Gerät/Browser: iPhone, Safari.",
].join("\n");
const UNTERSUCHEN = {
  id: "t11", key: "UGR-11", kind: "task", status: "in_progress",
  title: "Untersuchen: Hänger von ca. 1 s nach dem Zuziehen einer Menü-Schublade auf dem Handy",
  text: [
    "Untersuchen: Hänger von ca. 1 s nach dem Zuziehen einer Menü-Schublade auf dem Handy",
    "Ziel: Belegen, welche Codestelle die etwa eine Sekunde beim Zuziehen einer Menü-Schublade auf dem iPhone verursacht – mit Messung, nicht mit Vermutung.",
    "Kontext (auf dev gelesen): Auf dem Telefon öffnet apps/office/src/ui/window/StageWindow.tsx die Schublade über packages/ui/src/primitives/stage-dialog.tsx; useDesk.ts setzt die Adresse.",
  ].join("\n"),
};
const STARTSEITE = {
  id: "t3", key: "UGR-3", kind: "task", status: "ready",
  title: "Startseite für das Projekt",
  text: "Startseite für das Projekt\nEine einfache Startseite (statisches HTML, index.html), die in zwei Sätzen sagt, was das Projekt ist, auf README und Issues verlinkt.",
};

describe("open work a new initiative would repeat", () => {
  it("finds the tickets the note of 05.12.2026 was about, and nothing unrelated", () => {
    const found = similarTo(NACHTRAG, [STARTSEITE, UNTERSUCHEN]);
    expect(found.map((work) => work.key)).toEqual(["UGR-11"]);
    expect(found[0]!.why).toMatch(/gemeinsame Begriffe/);
    expect(similarTo("Eine Seite mit den Öffnungszeiten der Praxis und einer Karte zur Anfahrt.", [UNTERSUCHEN])).toEqual([]);
  });

  it("takes a ticket key in the text as a match by itself", () => {
    expect(keysIn("Bitte ugr-11 und UGR-12 ergänzen, nicht UTF-8")).toEqual(new Set(["UGR-11", "UGR-12", "UTF-8"]));
    expect(similarTo("Zu UGR-3: der Titel soll größer sein.", [STARTSEITE, UNTERSUCHEN]).map((work) => work.key)).toEqual(["UGR-3"]);
  });

  it("compares stems, not common words, and a path by its file name", () => {
    expect(stems("Die Schublade und die Schubladen werden nicht geschlossen")).toEqual(new Set(["schubl", "geschl"]));
    expect(stems("Siehe apps/office/src/ui/window/StageWindow.tsx und C:\\x\\useDesk.ts")).toEqual(new Set(["siehe", "stagew", "usedes"]));
  });

  it("does not count what most of the project's open work shares (calibrated on dev, 05.12.2026)", () => {
    // MNP-10, a home page that links the README, against the README's epic and its siblings: all say "Projekt" and "README".
    const project = (key: string, text: string) => ({ id: key, key, kind: "task", title: text.split("\n")[0]!, status: "backlog", text });
    const open = [
      project("MNP-3", "Epic: README beschreibt Projekt und Entwicklung\nDas Repository soll eine README haben, die in ein bis zwei Sätzen sagt, was das Projekt ist."),
      project("MNP-4", "AGENTS.md für das Projekt\nAGENTS.md beschreibt Zweck des Projekts, Sprache und Markdown-Regeln; README verlinkt sie."),
      project("MNP-6", "Arbeitsweise in der README\nDer Abschnitt in der README nennt die Arbeitsweise des Projekts."),
      project("MNP-9", "Projektgrundlagen: .gitignore, README-Entwicklungshinweise und CI für Markdown-Check\nREADME.md um einen Abschnitt Entwicklung erweitern; GitHub-Actions-Workflow prüft Markdown mit markdownlint bei push und pull_request."),
    ];
    expect(similarTo("Startseite für das Projekt\nEine einfache Startseite (statisches HTML, index.html), die in zwei Sätzen sagt, was das Projekt ist, auf README und Issues verlinkt.", open)).toEqual([]);
    expect(similarTo("README und CI\nErweitere die README um einen Abschnitt Entwicklung. Lege eine GitHub-Actions-CI an, die bei jedem push und pull_request die Markdown-Dateien mit markdownlint prüft.", open).map((work) => work.key)).toEqual(["MNP-9"]);
  });
});

describe("work only Ugur can do", () => {
  it("is found in the criteria of UGR-11 and UGR-12", () => {
    expect(ownerOnly("Die Messanleitung steht im Ticket: Schritte am iPhone, was Ugur exportiert oder fotografiert und wohin damit.")).toMatch(/nur Ugur/);
    expect(ownerOnly("Zur Messung sind Gerät (iPhone-Modell), iOS- und Safari-Version und Zeitpunkt der Aufnahme im Ticket vermerkt.")).toMatch(/Gerät/);
    expect(ownerOnly("Rechner-Fenster verhalten sich unverändert (bei der Abnahme durch Ugur protokolliert).")).toMatch(/nur Ugur/);
  });

  it("leaves criteria the team can check alone", () => {
    expect(ownerOnly("Die neue Zustandsregel hat Vitest-Tests in tests/office-stage.test.ts; pnpm test ist grün.")).toBeNull();
    expect(ownerOnly("Bestehende Tickets sind unverändert; Merge und Deploy bleiben bei Ugur.")).toBeNull();
    expect(ownerOnly("Die Seite zeigt auf dem iPhone keinen waagrechten Scrollbalken (Playwright, 390 px).")).toBeNull();
    // The way of working, met by not merging (MNP-4, MNP-6, MNP-8 on dev).
    expect(ownerOnly("Der PR ist gegen main gerichtet und wird nicht gemergt (Merge durch Ugur).")).toBeNull();
    expect(ownerOnly("AGENTS.md beschreibt das Branch-Modell (main + agent/…, PR durch Ugur).")).toBeNull();
    expect(ownerOnly("Wie Ugur entschieden hat, prüft der Test nur die schmale Ansicht.")).toBeNull();
    expect(ownerOnly("Die Gestaltung folgt dem von Ugur freigegebenen Entwurf.")).toBeNull();
    expect(ownerOnly("Die Farben sind durch Ugur am Gerät bestätigt.")).toMatch(/nur Ugur/);
    expect(ownerOnly("Sichtprüfung durch Ugur auf dem Telefon.")).toMatch(/nur Ugur/);
  });

  it("stops a plan with such a criterion and says where it belongs", () => {
    const plan: PlanDraft = {
      epics: [{ key: "e", title: "Schublade", goal: "Der Hänger ist belegt und behoben.", tickets: [
        { key: "messen", title: "Untersuchen", kind: "task", description: "Ursache des Hängers belegen.", acceptanceCriteria: ["Ugur misst am iPhone und trägt den längsten Block in ms ein."], claims: [{ when: "die Tests laufen", then: "sind sie grün", evidence: "test", with: "pnpm test" }], serves: "Meilenstein 1: Anmeldung klappt", points: 2, areas: ["apps/office"] },
      ] }],
      sprints: [{ name: "S1", goal: "Ursache belegt und benannt.", tickets: ["messen"] }],
    };
    const problems = planProblems(plan);
    expect(problems).toHaveLength(1);
    expect(problems[0]).toContain("messen:");
    expect(problems[0]).toContain("Bei der Abnahme durch Ugur:");
  });
});

describe("the design decided by the intake", () => {
  it("reads the intake's last mark; Ugur's choice comes first, the profile last", () => {
    expect(designMarked("Ziel: Hänger beheben.\n\n**Entwurf:** nein")).toBe(false);
    expect(designMarked("Entwurf: nein\n…\nEntwurf: ja")).toBe(true);
    expect(designMarked("Der Entwurf liegt schon vor.")).toBeNull();
    expect(designDecision(null, ["Entwurf: nein"], "web-app")).toBe(false);
    expect(designDecision(null, ["Entwurf: ja"], "service")).toBe(true);
    expect(designDecision(1, ["Entwurf: nein"], "service")).toBe(true);
    expect(designDecision(null, ["Ohne Zeile."], "web-app")).toBe(true);
  });
});

describe("a note to a ticket", () => {
  it("goes to the end of the description, cutting the old text rather than the note", () => {
    expect(appendNote("Ziel: x", "Nachtrag: y")).toBe("Ziel: x\n\nNachtrag: y");
    expect(appendNote(null, "Nachtrag: y")).toBe("Nachtrag: y");
    const long = appendNote("a".repeat(50), "Nachtrag: y", 30);
    expect(long).toHaveLength(30);
    expect(long.endsWith("Nachtrag: y")).toBe(true);
  });
});

function office() {
  const chats: { agentId: string; text: string }[] = [];
  const h = apiHarness({ AGENTS: { get: () => ({ chat: async (input: { agentId: string; text: string }) => (chats.push(input), { accepted: true }), stop: async () => undefined, notice: async () => undefined }) } });
  const context = (taskId?: string): ToolContext => ({
    env: h.env, tenantId: "owner", agentId: "chef", threadId: "talk", projectId: "uguroezdamar", repo: "devUgur/uguroezdamar.com", budget: new SubrequestBudget(), ...(taskId ? { taskId } : {}),
  });
  const tool = (name: string) => toolByName(name)!;
  const running = () => h.db.prepare("SELECT thread_id, step, agent_id FROM workflow_steps WHERE status = 'running' ORDER BY started_at DESC, rowid DESC").first<{ thread_id: string; step: string; agent_id: string }>();
  const run = (id: string) => h.db.prepare("SELECT status, step FROM workflow_runs WHERE task_id = ? ORDER BY created_at DESC LIMIT 1").bind(id).first<{ status: string; step: string }>();
  return { ...h, chats, context, tool, running, run };
}

describe("work_amend and the duplicate check", () => {
  it("sends a note to open tickets to work_amend instead of a new initiative, unless it is separate", async () => {
    const h = office();
    await h.db.prepare("UPDATE projects SET key = 'UGR' WHERE id = 'uguroezdamar'").run();
    const ticket = (await h.request("/api/tasks", { method: "POST", body: { title: UNTERSUCHEN.title, description: UNTERSUCHEN.text, projectId: "uguroezdamar" } })).body as { id: string; key: string };
    const start = h.tool("initiative_start");
    await expect(start.run({ title: "Nachtrag zu den Tickets „Handy-Hänger Menü-Schublade“", brief: NACHTRAG }, h.context())).rejects.toThrow(/work_amend/);
    expect((await h.db.prepare("SELECT COUNT(*) AS n FROM tasks WHERE kind = 'initiative'").first<{ n: number }>())?.n).toBe(0);

    const separate = await start.run({ title: "Nachtrag", brief: NACHTRAG, separate: true }, h.context()) as { initiativeId: string };
    expect(separate.initiativeId).toEqual(expect.any(String));
    expect(ticket.id).toEqual(expect.any(String));
  });

  it("puts Ugur's measurement into the waiting ticket, which goes on with it", async () => {
    const h = office();
    await h.db.prepare("UPDATE projects SET key = 'UGR' WHERE id = 'uguroezdamar'").run();
    const created = (await h.request("/api/tasks", { method: "POST", body: { title: "Hänger beheben", description: "Ziel: kein Hänger.", projectId: "uguroezdamar" } })).body as { id: string };
    await h.request(`/api/tasks/${created.id}`, { method: "PATCH", body: { status: "ready" } });
    await h.request(`/api/tasks/${created.id}/delivery`, { method: "POST" });
    // QA needed his judgement: the run waits for him (UGR-11, 05.12.2026).
    await h.db.prepare("UPDATE workflow_steps SET status = 'done'").run();
    await h.db.prepare("UPDATE workflow_runs SET status = 'waiting_owner', note = 'QA braucht deine Einschätzung' WHERE task_id = ?").bind(created.id).run();
    await h.db.prepare("UPDATE tasks SET status = 'qa' WHERE id = ?").bind(created.id).run();
    const number = (await h.db.prepare("SELECT number FROM tasks WHERE id = ?").bind(created.id).first<{ number: number }>())!.number;

    const done = await h.tool("work_amend").run({ target: `ugr-${number}`, text: "Gemessen am iPhone 15, Safari 18: längster Block 940 ms im Abbau der Schublade.", criteria: ["Der längste Block nach dem Zuziehen liegt unter 100 ms (Trace)."] }, h.context()) as { ok: boolean; kind: string; note: string };
    expect(done).toMatchObject({ ok: true, kind: "ticket" });
    expect(done.note).toContain("läuft mit dem Nachtrag weiter");
    const task = await h.db.prepare("SELECT description, acceptance_criteria, status FROM tasks WHERE id = ?").bind(created.id).first<{ description: string; acceptance_criteria: string | null; status: string }>();
    expect(task?.description).toMatch(/^Ziel: kein Hänger\.\n\nNachtrag von Ugur \(\d+\.\d+\.\d{4}\): Gemessen am iPhone 15/);
    expect(task?.acceptance_criteria).toContain("unter 100 ms");
    expect(task?.status).toBe("in_progress");
    expect(await h.run(created.id)).toMatchObject({ status: "running" });
    expect(h.chats.at(-1)?.text).toContain("Ugur hat das Ticket ergänzt");
  });

  it("keeps a ticket that waits for Ugur's acceptance where it is and tells how it goes back", async () => {
    const h = office();
    const created = (await h.request("/api/tasks", { method: "POST", body: { title: "Footer verlinken", description: "Impressum fehlt", projectId: "uguroezdamar" } })).body as { id: string };
    await h.request(`/api/tasks/${created.id}`, { method: "PATCH", body: { status: "ready" } });
    await h.request(`/api/tasks/${created.id}/delivery`, { method: "POST" });
    await h.db.prepare("UPDATE workflow_steps SET status = 'done'").run();
    await h.db.prepare("UPDATE workflow_runs SET status = 'awaiting_acceptance' WHERE task_id = ?").bind(created.id).run();
    const prompts = h.chats.length;

    const done = await h.tool("work_amend").run({ target: created.id, text: "Den Datenschutz bitte auch verlinken." }, h.context()) as { ok: boolean; note: string };
    expect(done.note).toContain("„Ändern lassen“");
    expect(await h.run(created.id)).toMatchObject({ status: "awaiting_acceptance" });
    expect(h.chats.length).toBe(prompts);
    expect((await h.db.prepare("SELECT description FROM tasks WHERE id = ?").bind(created.id).first<{ description: string }>())?.description).toContain("Den Datenschutz bitte auch verlinken.");
  });

  it("answers what a waiting planning asked with Ugur's words and lets it go on", async () => {
    const h = office();
    const created = await h.request("/api/initiatives", { method: "POST", body: { projectId: "uguroezdamar", title: "Kundenportal", brief: "Kunden sollen sich anmelden und ihre Rechnungen sehen können." } });
    const id = (created.body as { initiativeId: string }).initiativeId;
    await h.tool("ask_owner").run({ questions: [{ question: "Rechnungen als PDF?", kind: "yes_no", proposal: "ja" }] }, h.context(id));
    await stepFinished(h.env as Env, { tenantId: "owner", threadId: (await h.running())!.thread_id, outcome: "done", output: "Eine Frage an Ugur.\nÜbergabe:\n- Frage gestellt" });
    expect(await h.run(id)).toMatchObject({ status: "waiting_owner" });

    const done = await h.tool("work_amend").run({ target: id, text: "Ja, als PDF, und die Anmeldung nur mit E-Mail." }, h.context()) as { ok: boolean; note: string };
    expect(done).toMatchObject({ ok: true });
    expect(done.note).toContain("1 offene Frage beantwortet");
    expect((await h.db.prepare("SELECT answer FROM owner_questions WHERE initiative_id = ?").bind(id).first<{ answer: string }>())?.answer).toBe("Ugur im Gespräch: Ja, als PDF, und die Anmeldung nur mit E-Mail.");
    expect(await h.run(id)).toMatchObject({ status: "running" });
    const prompt = h.chats.at(-1)!.text;
    expect(prompt).toContain("Ugur im Gespräch: Ja, als PDF");
    expect(prompt).toContain("Nachtrag aus dem Gespräch");
  });

  it("refuses a done ticket, a finished planning and a conversation that is a step of a flow", async () => {
    const h = office();
    const created = (await h.request("/api/tasks", { method: "POST", body: { title: "Footer", description: "Impressum fehlt", projectId: "uguroezdamar" } })).body as { id: string };
    await h.db.prepare("UPDATE tasks SET status = 'done' WHERE id = ?").bind(created.id).run();
    const amend = h.tool("work_amend");
    expect(await amend.run({ target: created.id, text: "Bitte auch den Datenschutz verlinken." }, h.context())).toMatchObject({ error: expect.stringContaining("erledigt") });
    await h.db.prepare("INSERT INTO tasks (id, tenant_id, project_id, title, status, kind) VALUES ('ini', 'owner', 'uguroezdamar', 'Alt', 'backlog', 'initiative')").run();
    expect(await amend.run({ target: "ini", text: "Bitte auch den Datenschutz verlinken." }, h.context())).toMatchObject({ error: expect.stringContaining("gibt es in diesem Projekt nicht") });
    await h.db.prepare("UPDATE tasks SET id = '00000000-0000-4000-8000-000000000001' WHERE id = 'ini'").run();
    expect(await amend.run({ target: "00000000-0000-4000-8000-000000000001", text: "Bitte auch den Datenschutz verlinken." }, h.context())).toMatchObject({ error: expect.stringContaining("beendet") });
    expect(await amend.run({ target: created.id, text: "Bitte auch den Datenschutz verlinken." }, h.context("00000000-0000-4000-8000-000000000001"))).toMatchObject({ error: expect.stringContaining("nur im Gespräch") });
  });
});
