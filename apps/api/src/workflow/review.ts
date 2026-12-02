import { z } from "zod";
import type { StepDefinition } from "./delivery.ts";
import { PLAN_TICKET } from "./plan-draft.ts";
import { PLANNER } from "./planning.ts";

const ref = () => z.string().trim().min(1).max(24);

/** The operations of a patch; checked against the plan by patchProblems (work/plan-patch.ts). */
export const PATCH_OP = z.discriminatedUnion("op", [
  z.object({ op: z.literal("epic"), key: ref(), title: z.string().trim().min(3).max(200), goal: z.string().trim().min(10) }),
  z.object({ op: z.literal("sprint"), key: ref(), name: z.string().trim().min(2).max(120), goal: z.string().trim().min(10).max(200) }),
  PLAN_TICKET.extend({ op: z.literal("add"), epic: ref(), sprint: ref() }),
  z.object({ op: z.literal("move"), ticket: ref(), sprint: ref() }),
  z.object({ op: z.literal("drop"), ticket: ref(), reason: z.string().trim().min(5).max(300) }),
]);
export const PLAN_PATCH = z.object({ ops: z.array(PATCH_OP).max(40) });
export type PlanPatch = z.output<typeof PLAN_PATCH>;
export type PatchOp = PlanPatch["ops"][number];

/**
 * The review after a sprint (ADR 0059, Z4): the planner compares what the sprint delivered with the plan, the open
 * criteria and the project's PRODUCT.md, and answers with a patch against the plan instead of a new plan. An empty
 * patch lets the next sprint start without the owner; any change waits for him (E6 is open).
 */
export const REVIEW_STEP = "review";

export const REVIEW: StepDefinition[] = [
  {
    id: REVIEW_STEP,
    agentId: PLANNER,
    label: "Rückblick",
    instruction: [
      "Ein Sprint dieses Vorhabens ist fertig. Gleiche den Plan mit dem ab, was geliefert ist, und ändere nur, was sich zeigt: Plane nicht neu.",
      "Prüfe: Sind die Abnahmekriterien der fertigen Tickets im Code erfüllt? Fehlt etwas für das Ziel des Vorhabens oder einen Meilenstein der PRODUCT.md? Passt der nächste Sprint noch zur Kapazität und zu dem, was jetzt im Repository steht? Ist ein geplantes Ticket überflüssig geworden?",
      "Antworte mit einer kurzen Begründung (höchstens 2.000 Zeichen) und „Übergabe:“, dann genau einem Block ```patch mit einer Zeile kompaktem JSON, danach nichts mehr.",
      'Form: {"ops":[…]}, jede Operation eine von: {"op":"add","key","epic","sprint","title","kind":"story|task","description","acceptanceCriteria":["…"],"points":0.5-5,"priority"?,"dependsOn"?:["…"],"areas":["pfad/"]} · {"op":"move","ticket","sprint"} · {"op":"drop","ticket","reason"} · {"op":"epic","key","title","goal"} · {"op":"sprint","key","name","goal"} (neuer Sprint am Ende).',
      "Bestehendes nennst du mit dem Verweis in eckigen Klammern aus dem Plan, Neues mit einem eigenen Schlüssel (höchstens 24 Zeichen). Begonnene Tickets und Sprints bleiben, wie sie sind; Tickets kommen nur in geplante Sprints. Ein Ticket passt in einen Pull Request.",
      'Ist nichts zu ändern, ist der Block {"ops":[]}: Dann startet der nächste Sprint ohne Ugur. Ändere keinen Code und lege nichts mit Werkzeugen an; die Plattform wendet den Patch nach Ugurs Freigabe an.',
    ].join("\n"),
  },
];

export const REVIEW_REVISION_NOTE =
  "Ugur hat deinen Rückblick gelesen und verlangt Änderungen (siehe „Ugurs Änderungswünsche“). Dein voriger Rückblick steht oben als Artefakt. Schreibe den Patch vollständig neu gegen den Plan, wie er jetzt ist: Übernimm, was er nicht beanstandet hat, und ändere, was er verlangt.";

/** What a coding CLI on a machine is told on top of the step's prompt. */
export function machineReviewRules(machine: string): string {
  return [
    `Du arbeitest auf dem Rechner „${machine}“ in einem frischen Checkout des Projekts. Lies Repository und PRODUCT.md selbst; ändere keine Dateien, was du änderst, wird verworfen.`,
    "Du hast hier keine Werkzeuge der Plattform. Fehlt dir etwas, schreibe es in die Begründung und schlage den Patch vor, den du begründet annehmen kannst.",
    "Antwort samt Block höchstens 18.000 Zeichen; der Block ```patch steht am Ende.",
  ].join("\n");
}

const PATCH_BLOCK = /```patch\s*\n([\s\S]*?)```\s*$/;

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
