import type { TranscriptEntry } from "./transcript";

/** What a stretch of work comes to, for the one line that stands for it while it is closed. */
export interface WorkSummary {
  steps: number;
  tools: number;
  failed: number;
  tokens: number;
  costUsd: number;
}

/**
 * The protocol cut into the work behind each answer (ADR 0049, Nachtrag): everything an agent did between a message and
 * its answer belongs to that answer, keyed by when the answer was written, which is also the `at` of the stored message.
 * A run that ended without an answer stays in front of the next one, marked; what follows the last answer (a run in
 * progress, the coder of a ticket, a run that failed) is `trailing`.
 */
export function workOfAnswers(entries: TranscriptEntry[]): { byAnswer: Map<number, TranscriptEntry[]>; trailing: TranscriptEntry[] } {
  const byAnswer = new Map<number, TranscriptEntry[]>();
  let open: TranscriptEntry[] = [];
  for (const entry of entries) {
    if (entry.kind === "user") {
      if (open.length) open.push({ key: `${entry.key}-cut`, kind: "note", tone: "info", text: "ohne Antwort beendet" });
      continue;
    }
    if (entry.kind === "text" && entry.final) {
      if (entry.at !== undefined && open.length) byAnswer.set(entry.at, open);
      open = [];
      continue;
    }
    open.push(entry);
  }
  return { byAnswer, trailing: open };
}

export function summarize(entries: TranscriptEntry[]): WorkSummary {
  const summary: WorkSummary = { steps: 0, tools: 0, failed: 0, tokens: 0, costUsd: 0 };
  for (const entry of entries) {
    if (entry.kind === "step") {
      summary.steps += 1;
      summary.tokens += entry.tokensIn + entry.tokensOut;
      summary.costUsd += entry.costUsd;
    }
    if (entry.kind === "tool") {
      summary.tools += 1;
      if (entry.state === "failed") summary.failed += 1;
    }
  }
  return summary;
}
