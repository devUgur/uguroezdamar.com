import { z } from "zod";
import { PLAN_TICKET } from "./plan-draft.ts";

const ref = () => z.string().trim().min(1).max(24);
/**
 * Prose of a patch: too long is cut, not refused. One reason of 340 characters made the whole review unreadable, and
 * the autopilot went on without any of its changes (skip_review, 07.12.2026).
 */
const prose = (min: number, max: number) => z.string().trim().min(min).transform((text) => (text.length > max ? `${text.slice(0, max - 1).trimEnd()}…` : text));

/** The operations of a patch; checked against the plan by patchProblems (work/plan-patch.ts). */
export const PATCH_OP = z.discriminatedUnion("op", [
  z.object({ op: z.literal("epic"), key: ref(), title: prose(3, 200), goal: z.string().trim().min(10) }),
  z.object({ op: z.literal("sprint"), key: ref(), name: prose(2, 120), goal: prose(10, 200) }),
  PLAN_TICKET.extend({ op: z.literal("add"), epic: ref(), sprint: ref() }),
  z.object({ op: z.literal("move"), ticket: ref(), sprint: ref() }),
  z.object({ op: z.literal("drop"), ticket: ref(), reason: prose(5, 300) }),
]);
export const PLAN_PATCH = z.object({ ops: z.array(PATCH_OP).max(40) });
export type PlanPatch = z.output<typeof PLAN_PATCH>;
export type PatchOp = PlanPatch["ops"][number];

/**
 * The review after a sprint (ADR 0059, Z4): the planner compares what the sprint delivered with the plan, the open
 * criteria and the project's PRODUCT.md, and answers with a patch against the plan instead of a new plan. An empty
 * patch lets the next sprint start without the owner; any change waits for him (E6 is open). The step is
 * `definitions/flows/review/` (orchestration plan O1).
 */
export const REVIEW_STEP = "review";

/** What a coding CLI on a machine is told on top of the step's prompt. */
export function machineReviewRules(machine: string): string {
  return [
    `Du arbeitest auf dem Rechner „${machine}“ in einem frischen Checkout des Projekts. Lies Repository und PRODUCT.md selbst; ändere keine Dateien, was du änderst, wird verworfen.`,
    "Du hast hier keine Werkzeuge der Plattform. Fehlt dir etwas, schreibe es in die Begründung und schlage den Patch vor, den du begründet annehmen kannst.",
    "Antwort samt Block höchstens 18.000 Zeichen; der Block ```patch steht am Ende.",
  ].join("\n");
}

const PATCH_BLOCK = /```patch\s*\n([\s\S]*?)```\s*$/;

/** The tool a review hands its reasons and patch in with (tools/submit.ts); the block is for a CLI without it. */
export const PATCH_SUBMIT = "patch_submit";

/** The answer of a review in the form patchIn reads: reasons and handoff, then the patch as the closing block. */
export function patchText(text: string, patch: PlanPatch): string {
  return `${text.trim()}\n\n\`\`\`patch\n${JSON.stringify(patch)}\n\`\`\``;
}

export interface ReviewAnswer {
  /** The answer without the block: reasons and handoff. */
  text: string;
  patch: PlanPatch | null;
  /** Why the block cannot be read; checks against the plan come on top (patchProblems). */
  problems: string[];
}

export function patchIn(answer: string): ReviewAnswer {
  const match = PATCH_BLOCK.exec(answer.trimEnd());
  if (!match) return { text: answer.trim(), patch: null, problems: ["Kein Block ```patch am Ende der Antwort."] };
  const text = answer.slice(0, match.index).trim();
  let raw: unknown;
  try {
    raw = JSON.parse(match[1] ?? "");
  } catch {
    return { text, patch: null, problems: ["Der Patch-Block ist kein gültiges JSON (abgeschnitten oder fehlerhaft)."] };
  }
  const parsed = PLAN_PATCH.safeParse(raw);
  if (!parsed.success) return { text, patch: null, problems: parsed.error.issues.slice(0, 8).map((issue) => `${issue.path.join(".") || "Patch"}: ${issue.message}`) };
  return { text, patch: parsed.data, problems: [] };
}
