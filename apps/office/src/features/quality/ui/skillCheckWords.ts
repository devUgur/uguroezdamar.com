import type { SkillCheck } from "../types";

const percent = (value: number) => `${Math.round(value * 100)} %`;
const pair = (value: { with: number; without: number }, show: (value: number) => string) => `${show(value.with)} mit, ${show(value.without)} ohne`;

/** Below this many cases a difference is said to be an indication only. */
export const FEW_CASES = 10;

/**
 * A skill check in the owner's words (E16): the figures side by side, one sentence on what they show, and what limits
 * them. A skill is called useful only by pass rate; fewer tokens alone do not make it so.
 */
export function skillCheckWords(check: SkillCheck): { firstPass: string; finalPass: string; tokens: string; verdict: string; alert: boolean; limits: string[] } {
  const first = Math.round((check.firstPass.with - check.firstPass.without) * 100);
  const final = Math.round((check.finalPass.with - check.finalPass.without) * 100);
  const gain = first !== 0 ? first : final;
  const where = first !== 0 ? "im ersten Anlauf" : "am Ende";
  const verdict = gain > 0 ? `Mit Skill ${gain} Punkte mehr ${where}.` : gain < 0 ? `Mit Skill ${-gain} Punkte weniger ${where}.` : "Kein Unterschied in der Bestehensquote.";
  const limits = [
    check.stale ? "Der Skill wurde seitdem geändert: neu messen." : "",
    check.sameModels ? "" : "Die Runden liefen mit verschiedenen Modellen: Der Unterschied kann am Modell liegen.",
    check.cases < FEW_CASES ? `Nur ${check.cases} ${check.cases === 1 ? "Aufgabe" : "Aufgaben"}: ein Hinweis, kein Beweis.` : "",
  ].filter(Boolean);
  return {
    firstPass: pair(check.firstPass, percent),
    finalPass: pair(check.finalPass, percent),
    tokens: pair(check.meanTokens, (value) => value.toLocaleString("de-DE")),
    verdict,
    alert: gain < 0,
    limits,
  };
}
