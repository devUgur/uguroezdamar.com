import type { Env } from "../env.ts";
import { NO_CAPABLE_MODEL } from "../models/port.ts";
import { planOf } from "../work/plan.ts";
import { designIn } from "./design.ts";
import { FLOW_DEFINITIONS, type StepDefinition } from "./flows.ts";
import { reportIn } from "./report.ts";

/**
 * What the engine does on its own before a step waits for Ugur (05.12.2026, after the design step of UGR-11 stopped six
 * times at its step limit and every round asked him to press "Erneut versuchen"). Two rules:
 *
 * - A step is done only when it delivered what it produces: a design with its wireframes, a plan with a backlog, any
 *   written artifact with text. A goal keeps its own way: a thin PRODUCT.md is shown to Ugur with its problems and he
 *   sends it back (ADR 0059), so only an empty answer counts as a failed pass there. A pass that did not is a failed pass, not a result that
 *   reaches Ugur's desk or the next role.
 * - A failed pass runs again by itself, at most AUTO_RETRIES times in a row and told what went wrong. Only then, or when
 *   another pass cannot help (no capable model reachable), Ugur decides, with the reason in the note.
 */
export const AUTO_RETRIES = 2;
/** Marks a failed pass the engine already ran again by itself; the passes in a row with it are counted. */
export const AUTO_PREFIX = "Automatisch wiederholt:";
/** Marks a pass that ended because every model was busy; the step waited and ran again (models/port.ts, MODELS_BUSY). */
export const BUSY_PREFIX = "Modelle ausgelastet:";
/** Waits for busy models in a row before Ugur decides: with waits of up to an hour, most of a day. */
export const MAX_BUSY_WAITS = 12;

/** When a parked step goes on, as a time of day in Germany. */
export function resumeTime(at: number): string {
  return new Date(at).toLocaleTimeString("de-DE", { timeZone: "Europe/Berlin", hour: "2-digit", minute: "2-digit" });
}

/** Marks a pass that ended without delivering what its step produces. */
export const GAP_PREFIX = "Ergebnis unvollständig:";

const ARTIFACTS: readonly StepDefinition["produces"][] = ["notes", "design", "plan", "goal"];
const EMPTY = new Set(["", "(keine Antwort)", "Wie soll es weitergehen?"]);

/**
 * What the answer of a step that writes an artifact lacks, or null. The plan's backlog lives in the database and is
 * checked by the engine; code and verdict have their own checks (pull request, green run, QA verdict).
 */
export function answerGap(produced: StepDefinition["produces"] | null, output: string): string | null {
  if (!produced || !ARTIFACTS.includes(produced)) return null;
  if (EMPTY.has(output.trim())) return "Die Antwort ist leer.";
  if (produced === "design") {
    const problems = designIn(output).problems;
    return problems.length ? problems.join(" ") : null;
  }
  return null;
}

/** What the pass did not deliver, with a plan's backlog read from the database; null when it is complete. */
export async function resultGap(env: Env, run: { tenant_id: string; task_id: string; kind: string }, produced: StepDefinition["produces"] | null, output: string): Promise<string | null> {
  if (produced === "report") return reportIn(output, FLOW_DEFINITIONS[run.kind]?.report?.maxTickets ?? 0).problem;
  const gap = answerGap(produced, output);
  if (gap || produced !== "plan") return gap;
  const plan = await planOf(env, run.tenant_id, run.task_id);
  const tickets = plan.unplanned.length + plan.sprints.reduce((sum, sprint) => sum + sprint.tickets.length, 0);
  return tickets ? null : "Kein Backlog: Zu diesem Vorhaben gibt es kein Ticket. Lege den Plan mit plan_submit an; meldet es Probleme, behebe sie und sende ihn erneut.";
}

/** Whether running the step again can help. Not while no capable model is reachable: that needs a key or a machine. */
export function retryHelps(output: string): boolean {
  return !output.includes(NO_CAPABLE_MODEL);
}

/** What Ugur reads when a step waits for him because no capable model was reachable. */
export function noModelNote(label: string, output: string): string {
  return `${label} wartet: ${NO_CAPABLE_MODEL}. Ein schwächeres Modell nimmt die Plattform für diese Arbeit nicht, es dreht sich im Kreis. Hinterlege einen Schlüssel für ein starkes Modell (z. B. Claude) oder lass den Schritt auf deinem Rechner laufen, dann „Erneut versuchen“. Versuche: ${output.slice(0, 400)}`;
}

const STEP_LIMIT = /^Ich habe nach \d+ Schritten angehalten/;

/** What the new pass is told about the one before. */
export function retryNote(gap: string | null, output: string): string {
  if (gap) return `Dein voriger Durchgang hat nicht geliefert, was dieser Schritt verlangt: ${gap} Liefere es diesmal vollständig, in der verlangten Form.`;
  if (STEP_LIMIT.test(output.trim())) {
    return "Der vorige Durchgang hat sein Schrittlimit erreicht, ohne ein Ergebnis zu liefern. Lies nur, was du für dein Ergebnis wirklich brauchst, rufe nichts zweimal auf und liefere früher.";
  }
  return `Der vorige Durchgang ist gescheitert: ${output.replace(/\s+/g, " ").trim().slice(0, 300)} Dies ist ein neuer Durchgang.`;
}
