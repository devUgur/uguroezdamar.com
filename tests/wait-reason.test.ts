import { describe, expect, it } from "vitest";
import { decide, type AutopilotFacts } from "../apps/api/src/work/autopilot-plan.ts";
import { idleReason, type ProjectFacts, projectWait, ticketWait, wait, WAIT_CODES, WAIT_LABEL } from "../apps/api/src/work/reason.ts";
import { type Seat, withIdle } from "../apps/api/src/work/seats.ts";
import type { NextStep } from "../apps/api/src/work/situation.ts";

/**
 * Platform masterplan, R3 (structure plan S2, 06.12.2026): whatever stands still says why, as a code a machine reads
 * and a sentence Ugur reads. Before, a free figure only said "bereit", and the autopilot's note was the one place that
 * knew more. "Nothing to do" is the last answer, given only when nothing else holds.
 */
const step = (kind: NextStep["kind"], extra: Partial<NextStep> = {}): NextStep => ({ kind, label: kind, projectId: "shop", ...extra });
const project = (over: Partial<ProjectFacts> = {}): ProjectFacts => ({
  id: "shop", name: "Shop", hasGoal: true, steps: [], working: 0, parked: null, autopilot: "off", pausedReason: null, lastReason: null, lastNote: null, ...over,
});

describe("why a project stands still", () => {
  it("has no reason while somebody works in it", () => {
    expect(projectWait(project({ working: 1, steps: [step("accept", { on: "ticket" })] }))).toBeNull();
  });

  it("names the connection, not quota, for a flow parked because no machine can be reached", () => {
    const parked = "Kein Rechner mit Claude Code ist verbunden.";
    expect(projectWait(project({ parked, parkedCause: "connection" }))).toMatchObject({ code: "connection", label: "Verbindung nicht erreichbar", text: parked });
    expect(projectWait(project({ parked, parkedCause: "quota" }))).toMatchObject({ code: "quota" });
    expect(projectWait(project({ parked, parkedCause: null }))).toMatchObject({ code: "quota" });
  });

  it("puts a missing connection before everything but work that is running", () => {
    const blocked = wait("no_binding", "Für „acme/shop“ ist kein GitHub-Konto verbunden.");
    expect(projectWait(project({ blocked, autopilot: "off", hasGoal: false }))).toMatchObject({ code: "no_binding", label: "Keine Verbindung für eine Fähigkeit", text: expect.stringContaining("acme/shop") });
    expect(projectWait(project({ blocked, working: 1 }))).toBeNull();
  });

  it("names quota for a flow that is parked until a machine or a plan has room", () => {
    expect(projectWait(project({ parked: "Das 5-Stunden-Fenster des Abos „Max“ ist für Tickets voll; es wartet bis Mo., 14:00." }))).toMatchObject({ code: "quota", label: "Wartet auf Kontingent", text: expect.stringContaining("5-Stunden-Fenster") });
  });

  it("with the autopilot off: Ugur first, then \"Aus\" with the missing goal, then the step he could start, and only then nothing", () => {
    const accept = step("accept", { label: "Plan freigeben: „Kundenportal“", detail: "Fertig und wartet auf dein Okay.", targetId: "ini", on: "initiative" });
    expect(projectWait(project({ steps: [accept, step("start_task")] }))).toMatchObject({ code: "owner", text: "Plan freigeben: „Kundenportal“. Fertig und wartet auf dein Okay.", targetId: "ini", on: "initiative" });
    expect(projectWait(project({ hasGoal: false, steps: [step("goal"), step("plan")] }))).toMatchObject({ code: "autopilot_off", label: "Betriebsart „Aus“", text: expect.stringMatching(/steht auf „Aus“ und hat noch kein Ziel \(PRODUCT\.md\)/) });
    expect(projectWait(project({ steps: [step("start_sprint", { label: "Sprint „Anmeldung“ in „Shop“ starten", targetId: "s1", on: "sprint" })] }))).toMatchObject({
      code: "autopilot_off", label: "Betriebsart „Aus“", text: expect.stringMatching(/^Sprint „Anmeldung“ in „Shop“ starten: wartet auf deinen Klick\./), targetId: "s1",
    });
    expect(projectWait(project({ steps: [step("autonomy")] }))).toMatchObject({ code: "nothing", label: "Nichts zu tun" });
  });

  it("with the autopilot on: the verdict of its last tick, and until there is one, that the next step follows", () => {
    const on = project({ autopilot: "on", steps: [step("accept", { on: "ticket" })] });
    expect(projectWait({ ...on, lastReason: "owner", lastNote: "Ticket abnehmen: „Login“. Wartet auf deinen Merge: QA bestanden." })).toMatchObject({ code: "owner", text: expect.stringContaining("Wartet auf deinen Merge") });
    expect(projectWait({ ...on, lastReason: "hours", lastNote: "Außerhalb des Betriebsfensters startet der Autopilot keine neue Arbeit." })).toMatchObject({ code: "hours", label: "Außerhalb des Betriebsfensters" });
    expect(projectWait({ ...on, lastReason: "nothing", lastNote: "Der letzte Plan des Autopiloten war leer: Ziel erreicht oder unklar." })).toMatchObject({ code: "nothing" });
    // It took a step and nothing runs yet: not "nothing to do".
    expect(projectWait(on)).toMatchObject({ code: "next_step" });
    expect(projectWait(project({ autopilot: "paused", pausedReason: "Autopilot angehalten: 3 Fehlschläge in 24 Stunden." }))).toMatchObject({ code: "autopilot_paused", text: expect.stringContaining("3 Fehlschläge") });
  });

  it("every code has a label, and a long sentence is cut for a card", () => {
    for (const code of WAIT_CODES) expect(WAIT_LABEL[code]).toBeTruthy();
    expect(wait("owner", `a\n  b ${"x".repeat(400)}`).text).toHaveLength(300);
  });
});

describe("the autopilot's decision", () => {
  const facts = (over: Partial<AutopilotFacts> = {}): AutopilotFacts => ({
    now: 0, questionAge: {}, graceSeconds: 1_800, withinHours: true, hasGoal: true, initiativesToday: 0, initiativesPerDay: 2, stuck: {}, ownerGraceSeconds: 7_200, ...over,
  });

  it("says why it waits as a code, and none when it has a move and nothing held anything back", () => {
    expect(decide([step("answer_questions", { targetId: "ini" })], facts({ questionAge: { ini: 60 } })).why).toBe("owner");
    expect(decide([step("accept", { targetId: "t1", on: "ticket" })], facts()).why).toBe("owner");
    expect(decide([step("plan")], facts({ withinHours: false })).why).toBe("hours");
    expect(decide([step("plan")], facts({ initiativesToday: 2 })).why).toBe("quota");
    expect(decide([step("plan")], facts())).toMatchObject({ moves: [{ kind: "next_initiative" }], why: null, waiting: null });
  });
});

describe("why a ticket does not run", () => {
  const ticket = { id: "t1", title: "Passwort zurücksetzen", projectId: "shop", status: "ready", flow: null, heldBy: null };
  const none = { project: null, hold: null };

  it("waits for Ugur with its flow's own note, for quota while parked, and has no reason while it runs", () => {
    expect(ticketWait({ ...ticket, flow: { status: "awaiting_acceptance", note: "Wartet auf deinen Merge: QA bestanden.", parked: null } }, none)).toMatchObject({ taskId: "t1", code: "owner", text: "Wartet auf deinen Merge: QA bestanden.", on: "ticket" });
    expect(ticketWait({ ...ticket, flow: { status: "waiting_owner", note: null, parked: null } }, none)).toMatchObject({ code: "owner", text: "Wartet auf deine Entscheidung." });
    expect(ticketWait({ ...ticket, flow: { status: "running", note: null, parked: "Der Rechner „Ugur“ ist offline." } }, none)).toMatchObject({ code: "quota", text: "Der Rechner „Ugur“ ist offline." });
    expect(ticketWait({ ...ticket, flow: { status: "running", note: null, parked: "Der Rechner „Ugur“ ist offline.", parkedCause: "connection" } }, none)).toMatchObject({ code: "connection" });
    expect(ticketWait({ ...ticket, flow: { status: "running", note: null, parked: null } }, none)).toBeNull();
    expect(ticketWait({ ...ticket, status: "blocked" }, none)).toMatchObject({ code: "owner" });
  });

  it("names the ticket it builds on, then the limit that holds it, then the reason of its project", () => {
    const held = { ...ticket, heldBy: { title: "Login", status: "review" } };
    const hold = { code: "quota" as const, text: "In diesem Projekt läuft schon ein Ticket (Obergrenze 1)." };
    expect(ticketWait(held, { project: null, hold })).toMatchObject({ code: "dependency", text: "Baut auf „Login“ auf (im Review) und startet, sobald das gemergt ist." });
    expect(ticketWait(ticket, { project: wait("autopilot_off", "x"), hold })).toMatchObject({ code: "quota", text: expect.stringContaining("Obergrenze 1") });
    expect(ticketWait(ticket, { project: wait("autopilot_off", "Sprint starten: wartet auf deinen Klick."), hold: null })).toMatchObject({ code: "autopilot_off" });
    expect(ticketWait(ticket, none)).toMatchObject({ code: "next_step" });
  });
});

describe("why whoever is free has no work", () => {
  const shop = { id: "shop", name: "Shop", waiting: wait("owner", "Ticket abnehmen: „Login“. Wartet auf deinen Merge.", { projectId: "shop" }) };
  const blog = { id: "blog", name: "Blog", waiting: wait("autopilot_off", "Sprint in „Blog“ starten: wartet auf deinen Klick.", { projectId: "blog" }) };
  const idle = { id: "docs", name: "Doku", waiting: wait("nothing", "In „Doku“ läuft nichts und nichts ist geplant.", { projectId: "docs" }) };
  const busy = { id: "app", name: "App", waiting: null };

  it("is what Ugur can change first, with the project's name when there are several", () => {
    expect(idleReason([blog, shop, idle])).toMatchObject({ code: "owner", text: "„Shop“: Ticket abnehmen: „Login“. Wartet auf deinen Merge.", projectId: "shop" });
    // A sentence that names its project is not named twice.
    expect(idleReason([blog, idle]).text).toBe("Sprint in „Blog“ starten: wartet auf deinen Klick.");
    expect(idleReason([shop]).text).toBe("Ticket abnehmen: „Login“. Wartet auf deinen Merge.");
  });

  it("says that somebody else is at work before it says that there is nothing to do", () => {
    expect(idleReason([busy, idle])).toMatchObject({ code: "dependency", text: expect.stringContaining("In „App“ arbeitet gerade jemand anderes"), projectId: "app" });
    expect(idleReason([idle])).toMatchObject({ code: "nothing" });
    expect(idleReason([])).toMatchObject({ code: "nothing", text: "Es gibt noch kein Projekt." });
    // What holds another project back still counts more than the one that works.
    expect(idleReason([busy, shop]).code).toBe("owner");
  });

  it("does not blame a project that rests by Ugur's choice while another one works (07.12.2026)", () => {
    // Before, every free person of the office said that "albiononlinepro" (off, no goal) had no goal.
    const off = { id: "albion", name: "Albion", waiting: wait("autopilot_off", "„Albion“ steht auf „Aus“ und hat noch kein Ziel (PRODUCT.md).", { projectId: "albion" }) };
    expect(idleReason([off, busy, idle])).toMatchObject({ code: "dependency", projectId: "app" });
    // With nothing at work, the state is told, and a step to click comes before a project that only rests.
    expect(idleReason([off, idle]).code).toBe("autopilot_off");
    const start = { ...blog, waiting: { ...blog.waiting, targetId: "s1", on: "sprint" as const } };
    expect(idleReason([off, start])).toMatchObject({ code: "autopilot_off", projectId: "blog", targetId: "s1" });
  });

  it("is given to every ready seat over its own project, and to no seat that works or cannot take a ticket", () => {
    const seat = (id: string, state: Seat["readiness"]["state"], projectId: string | null = null) => ({ id, projectId, readiness: { state, blockers: [] } }) as unknown as Seat;
    const seats = withIdle([seat("cloud", "ready"), seat("node:a", "ready", "blog"), seat("node:b", "working"), seat("node:c", "blocked"), seat("node:d", "ready", "gone")], [shop, blog]);
    expect(seats.map((entry) => entry.idle?.code ?? null)).toEqual(["owner", "autopilot_off", null, null, "owner"]);
    expect(seats[1]?.idle?.projectId).toBe("blog");
  });
});
