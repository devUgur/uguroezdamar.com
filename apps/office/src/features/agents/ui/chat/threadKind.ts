import { ForwardIcon, MessageSquareIcon, TicketIcon, type LucideIcon } from "lucide-react";
import type { Thread } from "../../types";

/**
 * How a conversation came about: one talks with the agent, another agent handed it something, or it works on a ticket
 * (a step of a delivery, a review, the planning of an initiative). The same words wherever a conversation is listed.
 */
export type ThreadKind = "talk" | "handed" | "ticket";

export const KIND_LABEL: Readonly<Record<ThreadKind, string>> = { talk: "Gespräch", handed: "Weitergegeben", ticket: "Ticket" };
export const KIND_ICON: Readonly<Record<ThreadKind, LucideIcon>> = { talk: MessageSquareIcon, handed: ForwardIcon, ticket: TicketIcon };

export function threadKind(thread: Pick<Thread, "taskId" | "createdBy">): ThreadKind {
  if (thread.taskId) return "ticket";
  return thread.createdBy?.startsWith("agent:") ? "handed" : "talk";
}
