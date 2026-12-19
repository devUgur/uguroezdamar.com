import { usd } from "@/src/lib/format";
import { roleName, stateWord } from "@/src/lib/words";
import type { TimelineEntry } from "../../types";
import { toolWords } from "../transcript/toolWords";

export interface TimelineLine {
  title: string;
  detail: string | null;
  /** Something went wrong or waits for the owner: the line stands out. */
  alert: boolean;
}

const SOURCE: Record<string, string> = { owner: "von dir", workflow: "vom Ablauf", git: "durch Git" };
const VERDICT: Record<string, string> = { pass: "bestanden", changes_requested: "Nacharbeit nötig", needs_human: "braucht dich" };
const LINK: Record<string, string> = { commit: "Commit", pull_request: "Pull Request", deployment: "Auslieferung" };
const STEP: Record<string, string> = { implement: "Umsetzung", qa: "QA", review: "Review", plan: "Planung", design: "Entwurf", verify: "Prüfung" };

const minutes = (from: number, to: number | null) => (to && to > from ? ` · ${Math.max(1, Math.round((to - from) / 60_000))} Min.` : "");

/** One entry of a ticket's timeline in the owner's words. */
export function timelineLine(entry: TimelineEntry): TimelineLine {
  switch (entry.kind) {
    case "status":
      return { title: `${stateWord(entry.from)} → ${stateWord(entry.to)}`, detail: [SOURCE[entry.source] ?? entry.source, entry.reason].filter(Boolean).join(" · "), alert: entry.to === "blocked" };
    case "step":
      return {
        title: `${STEP[entry.step] ?? entry.step}${entry.attempt > 1 ? `, Runde ${entry.attempt}` : ""}: ${roleName(entry.agentId)} · ${stateWord(entry.status)}${minutes(entry.at, entry.endedAt)}`,
        detail: entry.summary,
        alert: entry.status === "failed",
      };
    case "run":
      return {
        title: `Lauf von ${roleName(entry.agentId)} · ${stateWord(entry.status)}${minutes(entry.at, entry.endedAt)}`,
        detail: [`${entry.steps} ${entry.steps === 1 ? "Schritt" : "Schritte"}`, entry.costUsd > 0 ? usd(entry.costUsd) : "ohne Kosten"].join(" · "),
        alert: entry.status === "failed" || entry.status === "step_limit",
      };
    case "verdict":
      return { title: `QA: ${entry.verdict ? (VERDICT[entry.verdict] ?? entry.verdict) : stateWord(entry.status)}`, detail: entry.summary, alert: entry.verdict !== null && entry.verdict !== "pass" };
    case "rule":
      return { title: `${entry.decision === "deny" ? "Abgelehnt von einer Regel" : "Wartete auf deine Freigabe"}: ${toolWords(entry.tool).label}`, detail: entry.reason, alert: entry.decision === "deny" };
    case "link":
      return {
        title: `${LINK[entry.link] ?? entry.link} ${entry.link === "pull_request" ? `#${entry.ref}` : entry.ref.slice(0, 7)}${entry.state ? ` · ${stateWord(entry.state)}` : ""}`,
        detail: entry.title,
        alert: entry.state === "failure",
      };
  }
}
