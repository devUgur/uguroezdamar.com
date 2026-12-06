import type { ChatMessage } from "../../types";

/** A message just sent, and how many stored messages there were then: the history that holds it is longer. */
export interface Pending {
  text: string;
  after: number;
}

/** Enough of a text to know it again; what is stored may be cut at the end. */
const SAME_CHARS = 200;
const start = (text: string | null | undefined) => (text ?? "").trim().slice(0, SAME_CHARS);

/**
 * What was sent and is not in the fresh history yet. Only a message the history holds leaves: one sent while the
 * history was being read (a second message right away) stays in sight until it is stored, too.
 */
export function unstored(pending: readonly Pending[], messages: readonly ChatMessage[]): Pending[] {
  const kept = pending.filter(({ text, after }) => !messages.slice(after).some((message) => message.role === "user" && start(message.content) === start(text)));
  return kept.length === pending.length ? (pending as Pending[]) : kept;
}
