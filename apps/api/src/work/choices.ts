import type { NextKind, NextStep } from "./situation.ts";

/**
 * The choice under an answer (flow-plan.md, K4): two to five next steps, one of them recommended, and Ugur can always
 * write his own. An agent offers them with the tool `offer_choices` in the same turn as its answer, so it costs no
 * extra model round. When it read the situation and offered nothing, the platform takes the situation's next steps.
 * Stored with the `message` event, like the origin; the office shows the choice under the newest answer only.
 */
export const CHOICES_TOOL = "offer_choices";

export interface NextOption {
  label: string;
  recommended?: true;
  /** What the office can do itself with one click; without it the label is sent as Ugur's message. */
  action?: { kind: NextKind; projectId: string; targetId?: string };
}

export const MIN_OPTIONS = 2;
export const MAX_OPTIONS = 5;
const LABEL_CHARS = 120;

/** Trimmed, without repeats, two to five, exactly one recommended (the first, unless another is marked). */
export function normalizeOptions(raw: readonly { label: string; recommended?: boolean | undefined; action?: NextOption["action"] }[]): NextOption[] {
  const seen = new Set<string>();
  const options: NextOption[] = [];
  for (const entry of raw) {
    const label = entry.label.replace(/\s+/g, " ").trim().slice(0, LABEL_CHARS);
    const key = label.toLowerCase();
    if (!label || seen.has(key)) continue;
    seen.add(key);
    options.push({ label, ...(entry.recommended ? { recommended: true as const } : {}), ...(entry.action ? { action: entry.action } : {}) });
    if (options.length === MAX_OPTIONS) break;
  }
  if (options.length < MIN_OPTIONS) return [];
  const marked = options.findIndex((option) => option.recommended);
  return options.map((option, index) => {
    const { recommended: _recommended, ...rest } = option;
    return index === (marked === -1 ? 0 : marked) ? { ...rest, recommended: true as const } : rest;
  });
}

/** The situation's next steps as a choice: its order is the platform's recommendation. */
export function optionsFromSituation(steps: readonly NextStep[]): NextOption[] {
  return normalizeOptions(
    steps.map((step) => ({ label: step.label, action: { kind: step.kind, projectId: step.projectId, ...(step.targetId ? { targetId: step.targetId } : {}) } })),
  );
}

/** A stored choice read back; anything that does not look like one is dropped. */
export function storedOptions(value: unknown): NextOption[] | undefined {
  if (!Array.isArray(value)) return undefined;
  const options = value.flatMap((entry): NextOption[] => {
    if (!entry || typeof entry !== "object") return [];
    const { label, recommended, action } = entry as Record<string, unknown>;
    if (typeof label !== "string" || !label) return [];
    const target = action && typeof action === "object" ? (action as Record<string, unknown>) : null;
    const valid = target && typeof target.kind === "string" && typeof target.projectId === "string";
    return [
      {
        label,
        ...(recommended === true ? { recommended: true as const } : {}),
        ...(valid ? { action: { kind: target.kind as NextKind, projectId: target.projectId as string, ...(typeof target.targetId === "string" ? { targetId: target.targetId } : {}) } } : {}),
      },
    ];
  });
  return options.length ? options : undefined;
}
