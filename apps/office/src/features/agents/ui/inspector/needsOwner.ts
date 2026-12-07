import type { OfficeBoard, OfficeScope } from "../../types";
import { phaseOf } from "../initiatives/phase";
import type { Selection } from "./selection";

/** Where a click leads: a place of the inspector, or a conversation of the chats. */
export type OwnerTarget = Selection | { kind: "thread"; id: string };

/** Where something that waits for Ugur comes from: the part of the office that rang. */
export type OwnerSource = "approval" | "initiative" | "ticket" | "answer";

/** The source in Ugur's words, singular and plural. */
export const SOURCE_LABEL: Record<OwnerSource, { one: string; many: string; hint: string }> = {
  approval: { one: "Freigabe", many: "Freigaben", hint: "Ein Agent will etwas tun, das deine Berechtigungen nicht allein erlauben." },
  initiative: { one: "Vorhaben", many: "Vorhaben", hint: "Die Planung eines Vorhabens braucht deine Antwort oder dein Ja." },
  ticket: { one: "Ticket", many: "Tickets", hint: "Ein Ticket wartet auf deinen Merge, oder das Team kommt nicht weiter." },
  answer: { one: "Antwort", many: "Antworten", hint: "Eine weitergegebene Arbeit ist zurück, die Antwort liegt im Gespräch." },
};

export interface OwnerItem {
  key: string;
  source: OwnerSource;
  title: string;
  /** Why it waits, in one line. */
  reason: string;
  /** More of why, when the office knows it: the open question, the note of the run, the warning. */
  detail: string | null;
  /** The project it belongs to; null on the company level. */
  projectId: string | null;
  /** The ticket's key (UGR-42), when there is one. */
  ticketKey: string | null;
  /** The agent who asks; null when the office does not know. */
  agentId: string | null;
  /** Since when it waits, in ms; null when the office does not know. */
  at: number | null;
  target: OwnerTarget;
}

/**
 * Everything in the scope that only Ugur can move on: approvals, tickets, plans, and answers of work an agent handed
 * on (orchestration plan O2), which wait in the conversation it came from. Approvals first, they expire.
 */
export function needsOwner(board: Pick<OfficeBoard, "approvals" | "deliveries" | "initiatives" | "tasks"> & Partial<Pick<OfficeBoard, "answers">>, scope: OfficeScope): OwnerItem[] {
  const tasks = new Map(board.tasks.map((task) => [task.id, task]));
  const approvals = board.approvals
    .filter((approval) => !scope || !approval.projectId || approval.projectId === scope)
    .map(
      (approval): OwnerItem => ({
        key: `approval:${approval.id}`,
        source: "approval",
        title: approval.summary ?? approval.action,
        reason: approval.risk === "security" ? "Freigabe, sicherheitsrelevant" : "Freigabe",
        detail: approval.warnings[0] ?? null,
        projectId: approval.projectId ?? null,
        ticketKey: null,
        agentId: approval.agentId,
        at: approval.createdAt ? approval.createdAt * 1000 : null,
        target: { kind: "approvals" },
      }),
    );
  const tickets = board.deliveries.flatMap((delivery): OwnerItem[] => {
    if (delivery.status !== "waiting_owner" && delivery.status !== "awaiting_acceptance") return [];
    const task = tasks.get(delivery.taskId);
    if (!task || (scope && task.projectId !== scope)) return [];
    const last = delivery.steps.at(-1);
    return [
      {
        key: `task:${task.id}`,
        source: "ticket",
        title: task.title,
        reason: delivery.status === "awaiting_acceptance" ? "Wartet auf deinen Merge" : "Das Team kommt nicht weiter",
        detail: delivery.note,
        projectId: task.projectId,
        ticketKey: task.key,
        agentId: last?.agentId ?? task.agent?.id ?? null,
        at: last?.startedAt ?? task.updatedAt * 1000,
        target: { kind: "task", id: task.id },
      },
    ];
  });
  const plans = board.initiatives
    .filter((initiative) => (!scope || initiative.projectId === scope) && phaseOf(initiative).needsOwner)
    .map((initiative): OwnerItem => {
      const question = initiative.questions.find((entry) => entry.answer === null);
      const step = (initiative.review ?? initiative.planning)?.steps.at(-1);
      return {
        key: `initiative:${initiative.id}`,
        source: "initiative",
        title: initiative.title,
        reason: phaseOf(initiative).text,
        detail: question?.question ?? null,
        projectId: initiative.projectId,
        ticketKey: null,
        agentId: question?.askedBy ?? step?.agentId ?? null,
        at: step?.startedAt ?? initiative.createdAt * 1000,
        target: { kind: "initiative", id: initiative.id },
      };
    });
  const answers = (board.answers ?? [])
    .filter((answer) => !scope || answer.projectId === scope)
    .map(
      (answer): OwnerItem => ({
        key: `answer:${answer.id}`,
        source: "answer",
        title: answer.brief,
        reason: "Antwort im Gespräch",
        detail: null,
        projectId: answer.projectId,
        ticketKey: null,
        agentId: answer.toAgent,
        at: answer.at,
        target: { kind: "thread", id: answer.fromThread },
      }),
    );
  return [...approvals, ...plans, ...tickets, ...answers];
}

/** The items by project, in the order of their first item; the company level (no project) last. */
export function byProject(items: OwnerItem[]): { projectId: string | null; items: OwnerItem[] }[] {
  const groups = new Map<string | null, OwnerItem[]>();
  for (const item of items) groups.set(item.projectId, [...(groups.get(item.projectId) ?? []), item]);
  return [...groups].map(([projectId, entries]) => ({ projectId, items: entries })).sort((a, b) => Number(a.projectId === null) - Number(b.projectId === null));
}

/** Where the items come from, in one line: "1 Freigabe · 2 Vorhaben". */
export function sourcesLine(items: OwnerItem[]): string {
  const order: OwnerSource[] = ["approval", "initiative", "ticket", "answer"];
  return order
    .map((source) => ({ source, count: items.filter((item) => item.source === source).length }))
    .filter(({ count }) => count)
    .map(({ source, count }) => `${count} ${count === 1 ? SOURCE_LABEL[source].one : SOURCE_LABEL[source].many}`)
    .join(" · ");
}

/** How long something waits already, short: "seit 5 Min.", "seit 3 Std.", "seit 2 Tagen". */
export function waitingSince(at: number | null, now: number | null): string | null {
  if (at === null || now === null) return null;
  const minutes = Math.floor(Math.max(0, now - at) / 60_000);
  if (minutes < 1) return "gerade eben";
  if (minutes < 60) return `seit ${minutes} Min.`;
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return `seit ${hours} Std.`;
  const days = Math.floor(hours / 24);
  return days === 1 ? "seit 1 Tag" : `seit ${days} Tagen`;
}
