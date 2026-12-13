import { usd } from "@/src/lib/format";
import type { OrderMark } from "../../types";

const count = (amount: number, one: string, many: string) => `${amount} ${amount === 1 ? one : many}`;

/** One line under the owner's message: "2 Tickets · 1 Pull Request · 3 Läufe · 0,50 $". What is zero is left out. */
export function orderLine(order: OrderMark): string {
  return [
    order.tasks ? count(order.tasks, "Ticket", "Tickets") : "",
    order.pullRequests ? count(order.pullRequests, "Pull Request", "Pull Requests") : "",
    count(order.runs, "Lauf", "Läufe"),
    order.costUsd > 0 ? usd(order.costUsd) : "",
  ].filter(Boolean).join(" · ");
}

const PULL_STATE: Record<string, string> = { open: "offen", merged: "gemergt", closed: "geschlossen" };

/** The state of a pull request in the owner's words; unknown until the mirror has read it. */
export function pullState(state: string | null): string {
  return state ? (PULL_STATE[state] ?? state) : "Stand unbekannt";
}
