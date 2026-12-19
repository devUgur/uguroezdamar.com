import type { TargetKind } from "./choices.ts";

/**
 * Why something waits (platform masterplan, R3), machine-readable and pure: one code and one sentence per project, ticket,
 * seat and free employee. The situation computes it from its own rows (situation.ts); for a project with the autopilot
 * on, the tick's own verdict is taken (autopilot.ts stores it), so "nothing to do" is only said where it is true.
 */
export const WAIT_CODES = ["owner", "connection", "no_binding", "dev_broken", "quota", "dependency", "hours", "autopilot_paused", "autopilot_off", "no_goal", "next_step", "nothing"] as const;
export type WaitCode = (typeof WAIT_CODES)[number];

export const WAIT_LABEL: Record<WaitCode, string> = {
  owner: "Wartet auf dich",
  connection: "Verbindung nicht erreichbar",
  no_binding: "Keine Verbindung für eine Fähigkeit",
  dev_broken: "Dev läuft nicht",
  quota: "Wartet auf Kontingent",
  dependency: "Wartet auf eine Abhängigkeit",
  hours: "Außerhalb des Betriebsfensters",
  autopilot_paused: "Autopilot angehalten",
  autopilot_off: "Betriebsart „Aus“",
  no_goal: "Kein Ziel",
  next_step: "Nächster Schritt folgt",
  nothing: "Nichts zu tun",
};

export const isWaitCode = (value: unknown): value is WaitCode => typeof value === "string" && (WAIT_CODES as readonly string[]).includes(value);

export interface WaitReason {
  code: WaitCode;
  /** The code in Ugur's words. */
  label: string;
  /** The sentence behind it: what exactly waits, and for what. */
  text: string;
  projectId?: string;
  /** The ticket, initiative or sprint it is about, and what that is. */
  targetId?: string;
  on?: TargetKind;
}

/** A ticket that does not run, with its reason. */
export interface TicketWait extends WaitReason {
  taskId: string;
  title: string;
}

const TEXT_LENGTH = 300;

export function wait(code: WaitCode, text: string, more: Pick<WaitReason, "projectId" | "targetId" | "on"> = {}): WaitReason {
  const line = text.replace(/\s+/g, " ").trim();
  return { code, label: WAIT_LABEL[code], text: line.length > TEXT_LENGTH ? `${line.slice(0, TEXT_LENGTH - 1)}…` : line, ...more };
}

/**
 * How the note of a ticket begins that passed QA and is not merged because dev does not run (environments/incidents.ts).
 * It waits for the repair, not for Ugur, and is merged by the platform once dev runs again.
 */
export const WAITS_FOR_DEV = "Wartet auf Dev";
export const heldByDev = (note: string | null | undefined): boolean => Boolean(note?.startsWith(WAITS_FOR_DEV));

/** A parked step waits for a plan or a machine with room, unless it was parked because no machine can be reached. */
export const parkedCode = (cause: string | null | undefined): "quota" | "connection" => (cause === "connection" ? "connection" : "quota");

/** A step of the situation, as far as the reason needs it (situation.ts, NextStep). */
interface Step {
  kind: string;
  label: string;
  detail?: string;
  stuck?: string;
  targetId?: string;
  on?: TargetKind;
}

/** The steps only Ugur takes, and those that start work. */
const OWNER_STEPS = ["answer_questions", "accept", "approvals", "unblock"];
const START_STEPS = ["start_sprint", "start_task", "plan"];

export interface ProjectFacts {
  id: string;
  name: string;
  hasGoal: boolean;
  steps: readonly Step[];
  /** Flows at work right now: running and not parked. */
  working: number;
  /** The reason of the first flow that is parked until a machine or a plan has room (workflow/waits.ts). */
  parked: string | null;
  /** Why it is parked: a plan or a busy machine (quota), or no machine that can be reached (connection). */
  parkedCause?: string | null;
  /** A capability nothing moves without has no usable connection (plugins/registry.ts). */
  blocked?: { code: "connection" | "no_binding"; text: string } | null;
  autopilot: "on" | "off" | "paused";
  pausedReason: string | null;
  /** What the autopilot's last tick said when it took no step (autopilot.ts). */
  lastReason: WaitCode | null;
  lastNote: string | null;
}

/** Why a project stands still; null while somebody works in it. */
export function projectWait(facts: ProjectFacts): WaitReason | null {
  if (facts.working > 0) return null;
  const at = { projectId: facts.id };
  // What nothing moves without comes first: no step the owner or the autopilot takes would get anywhere.
  if (facts.blocked) return wait(facts.blocked.code, facts.blocked.text, at);
  if (facts.parked) return wait(parkedCode(facts.parkedCause), facts.parked, at);
  if (facts.autopilot === "paused") return wait("autopilot_paused", facts.pausedReason ?? "Der Autopilot ist angehalten. Wähle die Betriebsart erneut, wenn die Ursache behoben ist.", at);
  if (facts.autopilot === "on") {
    // The tick decided with everything it knows (grace periods, hours, the day's cap); its verdict is the reason.
    if (facts.lastReason && facts.lastNote) return wait(facts.lastReason, facts.lastNote, at);
    return wait("next_step", "Der Autopilot nimmt den nächsten Schritt mit dem nächsten Takt.", at);
  }
  const owner = facts.steps.find((step) => OWNER_STEPS.includes(step.kind));
  if (owner) return wait("owner", `${owner.label}. ${owner.stuck ?? owner.detail ?? ""}`, { ...at, targetId: owner.targetId, on: owner.on });
  // "Aus" is Ugur's own choice, so it is the state; what the project would need first is said in the sentence. Before,
  // "no goal" read like a blocker and every free person of the office showed it (07.12.2026, albiononlinepro).
  if (!facts.hasGoal) return wait("autopilot_off", `„${facts.name}“ steht auf „Aus“ und hat noch kein Ziel (PRODUCT.md). Ohne Ziel plant das Team nichts.`, at);
  const start = facts.steps.find((step) => START_STEPS.includes(step.kind));
  if (start) return wait("autopilot_off", `${start.label}: wartet auf deinen Klick. In „Begleitet“ oder „Selbstständig“ ginge es von selbst.`, { ...at, targetId: start.targetId, on: start.on });
  return wait("nothing", `In „${facts.name}“ läuft nichts und nichts ist geplant.`, at);
}

/** Which reason of several projects a free person is told: what Ugur can change first, "nothing to do" last. */
/** Reasons that describe a project at rest, not something that holds it back. */
const RESTING: readonly WaitCode[] = ["autopilot_off", "nothing"];

const RANK: Record<WaitCode, number> = { owner: 0, connection: 1, no_binding: 2, dev_broken: 3, quota: 4, hours: 5, autopilot_paused: 6, autopilot_off: 7, no_goal: 8, dependency: 9, next_step: 10, nothing: 11 };

/**
 * Why a free seat or employee has no work, over the projects it serves. Projects that work come last: whoever is free
 * beside them waits for the step before theirs. Never null: a free person always has a reason.
 */
export function idleReason(projects: readonly { id: string; name: string; waiting: WaitReason | null }[]): WaitReason {
  if (!projects.length) return wait("nothing", "Es gibt noch kein Projekt.");
  const waiting = projects.flatMap((project) => (project.waiting ? [{ project, reason: project.waiting }] : []));
  const working = projects.filter((project) => !project.waiting);
  // Among equals, a reason with something to click comes before one that only describes a state.
  const first = [...waiting].sort((a, b) => RANK[a.reason.code] - RANK[b.reason.code] || Number(Boolean(b.reason.targetId)) - Number(Boolean(a.reason.targetId)))[0];
  // Something that holds a project back counts before "another one is at work". A project that rests by Ugur's choice
  // ("Aus") or has nothing to do does not: whoever is free waits for the projects that run, not for one switched off.
  if (first && (!RESTING.includes(first.reason.code) || !working.length)) {
    const named = projects.length > 1 && !first.reason.text.includes(`„${first.project.name}“`) ? `„${first.project.name}“: ` : "";
    return { ...first.reason, text: wait(first.reason.code, `${named}${first.reason.text}`).text };
  }
  const names = working.slice(0, 3).map((project) => `„${project.name}“`).join(", ");
  return wait("dependency", `In ${names} arbeitet gerade jemand anderes; der nächste Schritt folgt, wenn dieser fertig ist.`, working.length === 1 ? { projectId: working[0]!.id } : {});
}

const STATUS: Record<string, string> = { backlog: "im Backlog", ready: "bereit", in_progress: "in Arbeit", review: "im Review", qa: "in der QA", blocked: "blockiert" };

export interface TicketFacts {
  id: string;
  title: string;
  projectId: string;
  /** The ticket's open flow, if it has one. */
  flow: { status: string; note: string | null; parked: string | null; parkedCause?: string | null } | null;
  status: string;
  /** A ticket it depends on that is not done. */
  heldBy: { title: string; status: string } | null;
}

/** What holds a ticket that could start: the owner's limit or budget (quota), or a running ticket in the same areas (dependency). */
export interface TicketHold {
  code: "quota" | "dependency";
  text: string;
}

/**
 * Why a ticket does not run; null while its flow works. For a ticket that could start: `hold` is what work/limits.ts
 * says against it, `project` the reason of its project.
 */
export function ticketWait(ticket: TicketFacts, around: { project: WaitReason | null; hold: TicketHold | null }): TicketWait | null {
  const base = { taskId: ticket.id, title: ticket.title };
  const at = { projectId: ticket.projectId, targetId: ticket.id, on: "ticket" as const };
  if (ticket.flow) {
    if (ticket.flow.parked) return { ...base, ...wait(parkedCode(ticket.flow.parkedCause), ticket.flow.parked, at) };
    if (ticket.flow.status === "running") return null;
    if (ticket.flow.status === "awaiting_acceptance" && heldByDev(ticket.flow.note)) return { ...base, ...wait("dev_broken", ticket.flow.note ?? "", at) };
    const fallback = ticket.flow.status === "awaiting_acceptance" ? "Wartet auf deinen Merge." : "Wartet auf deine Entscheidung.";
    return { ...base, ...wait("owner", ticket.flow.note?.trim() || fallback, at) };
  }
  if (ticket.status === "blocked") return { ...base, ...wait("owner", "Blockiert: Jemand muss den Grund beheben oder das Ticket freigeben.", at) };
  if (ticket.heldBy) return { ...base, ...wait("dependency", `Baut auf „${ticket.heldBy.title}“ auf (${STATUS[ticket.heldBy.status] ?? ticket.heldBy.status}) und startet, sobald das gemergt ist.`, at) };
  if (around.hold) return { ...base, ...wait(around.hold.code, around.hold.text, at) };
  if (around.project) return { ...base, ...wait(around.project.code, around.project.text, at) };
  return { ...base, ...wait("next_step", "Startet mit dem nächsten Schritt des Sprints.", at) };
}
