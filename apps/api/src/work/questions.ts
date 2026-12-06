/**
 * What the team asks Ugur (Projektfabrik F1): a question he answers with one click wherever that is possible. yes_no
 * and choice carry the agent's recommendation, which the office shows as the marked button; text stays free.
 * Every answer is text, so Ugur can always write his own instead of clicking.
 */
export const QUESTION_KINDS = ["yes_no", "choice", "text"] as const;
export type QuestionKind = (typeof QUESTION_KINDS)[number];

export const YES = "Ja";
export const NO = "Nein";
const MIN_OPTIONS = 2;
const MAX_OPTIONS = 6;
const OPTION_CHARS = 200;
const TEXT_CHARS = 1_000;

export class QuestionError extends Error {}

export interface QuestionInput {
  question: string;
  why?: string | undefined;
  kind?: QuestionKind | undefined;
  options?: string[] | undefined;
  proposal?: string | undefined;
}

/** A question as it is stored: options only for choice, the proposal one of the answers for yes_no and choice. */
export interface StoredQuestion {
  question: string;
  why: string | null;
  kind: QuestionKind;
  options: string[] | null;
  proposal: string | null;
}

function yesNo(value: string): string | null {
  if (/^(ja|yes|j|y)\b/i.test(value)) return YES;
  if (/^(nein|no|n)\b/i.test(value)) return NO;
  return null;
}

/** Checks one question and brings it into the stored form; a QuestionError names what the agent has to fix. */
export function normalizeQuestion(input: QuestionInput): StoredQuestion {
  const question = input.question.trim().slice(0, TEXT_CHARS);
  if (!question) throw new QuestionError("Eine Frage ist leer.");
  const why = input.why?.trim().slice(0, TEXT_CHARS) || null;
  const proposal = input.proposal?.trim().slice(0, TEXT_CHARS) || null;
  const kind = input.kind ?? (input.options?.length ? "choice" : "text");

  if (kind === "yes_no") {
    const recommended = proposal ? yesNo(proposal) : null;
    if (proposal && !recommended) throw new QuestionError(`„${question}“: Bei yes_no ist proposal „Ja“ oder „Nein“.`);
    return { question, why, kind, options: null, proposal: recommended };
  }
  if (kind === "choice") {
    const options: string[] = [];
    for (const raw of input.options ?? []) {
      const option = raw.trim().slice(0, OPTION_CHARS);
      if (option && !options.some((known) => known.toLowerCase() === option.toLowerCase())) options.push(option);
    }
    if (options.length < MIN_OPTIONS || options.length > MAX_OPTIONS) {
      throw new QuestionError(`„${question}“: Eine Auswahl hat ${MIN_OPTIONS} bis ${MAX_OPTIONS} verschiedene options.`);
    }
    const recommended = proposal ? (options.find((option) => option.toLowerCase() === proposal.toLowerCase()) ?? null) : null;
    if (proposal && !recommended) throw new QuestionError(`„${question}“: proposal ist eine der options.`);
    return { question, why, kind, options, proposal: recommended };
  }
  return { question, why, kind: "text", options: null, proposal };
}

/** The answers Ugur can click: Ja and Nein, the options of a choice, none for a free question. */
export function answerOptions(kind: string | null, options: string | null): string[] {
  if (kind === "yes_no") return [YES, NO];
  if (kind !== "choice" || !options) return [];
  try {
    const parsed: unknown = JSON.parse(options);
    return Array.isArray(parsed) ? parsed.filter((entry): entry is string => typeof entry === "string") : [];
  } catch {
    return [];
  }
}

/** How a question row reaches the office. */
export function questionKind(kind: string | null): QuestionKind {
  return (QUESTION_KINDS as readonly string[]).includes(kind ?? "") ? (kind as QuestionKind) : "text";
}
