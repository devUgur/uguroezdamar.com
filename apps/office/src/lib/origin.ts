/**
 * Who produced an answer, as the API stores it with the answer (apps/api/src/origin.ts), and the words for it. Every
 * place that shows an answer reads it here, so the chat, the protocol and the settings say the same.
 */
export interface Origin {
  runId: string;
  /** "cloud" or "node:<id>". */
  seatId: string;
  /** The seat's name when the answer was written. */
  seat: string;
  coder?: string;
  provider?: string;
  model?: string;
  earlier?: string[];
  account?: string;
  plan?: boolean;
  modelCalls: number;
  toolCalls: number;
  tokensIn: number;
  tokensOut: number;
  costUsd: number;
  durationMs: number;
}

/** The programs and providers by the name the owner knows; anything else keeps its id. */
const PROGRAM: Record<string, string> = {
  claude: "Claude Code",
  codex: "Codex",
  copilot: "GitHub Copilot",
  "claude-code": "Claude Code",
  anthropic: "Anthropic",
  openai: "OpenAI",
  google: "Google",
  openrouter: "OpenRouter",
  "workers-ai": "Workers AI",
  modal: "Modal",
};

/** The program that wrote the answer: the coding CLI on a machine, otherwise the provider the platform called. */
export function programOf(by: Origin): string | null {
  const id = by.coder ?? by.provider;
  return id ? (PROGRAM[id] ?? id) : null;
}

/** Where, with what, with which model: the one line under an answer. */
export function originLine(by: Origin): string {
  return [by.seat, programOf(by), by.model].filter(Boolean).join(" · ");
}

const count = (value: number) => value.toLocaleString("de-DE");

export function durationText(ms: number): string {
  const seconds = Math.round(ms / 1000);
  if (seconds < 60) return `${Math.max(1, seconds)} s`;
  return `${Math.floor(seconds / 60)} min ${seconds % 60} s`;
}

/** What an answer cost: a plan has no price per token, so it says so instead of "0 $". */
export function costText(by: Origin): string {
  if (by.plan) return "über das Abo, ohne Preis je Token";
  return `${by.costUsd.toLocaleString("de-DE", { minimumFractionDigits: 2, maximumFractionDigits: 4 })} $`;
}

/** Everything stored about an answer, as label and value, for the details behind the line. */
export function originRows(by: Origin): [string, string][] {
  const rows: [string, string][] = [["Arbeitsplatz", by.seatId === "cloud" ? "Cloud" : `${by.seat} (dein Rechner)`]];
  const program = programOf(by);
  if (program) rows.push([by.coder ? "Programm" : "Anbieter", program]);
  if (by.model) rows.push(["Modell", by.earlier?.length ? `${by.model} (davor im selben Lauf: ${by.earlier.join(", ")})` : by.model]);
  if (by.account) rows.push(["Konto", `${by.account}${by.plan === undefined ? "" : by.plan ? " · Abo" : " · API-Schlüssel"}`]);
  rows.push(["Aufwand", `${count(by.modelCalls)} ${by.modelCalls === 1 ? "Modellaufruf" : "Modellaufrufe"}, ${count(by.toolCalls)} ${by.toolCalls === 1 ? "Werkzeugaufruf" : "Werkzeugaufrufe"}`]);
  rows.push(["Tokens", `${count(by.tokensIn)} gelesen, ${count(by.tokensOut)} geschrieben`]);
  rows.push(["Kosten", costText(by)]);
  rows.push(["Dauer", durationText(by.durationMs)]);
  rows.push(["Lauf", by.runId]);
  return rows;
}

/** The time of an answer: today only the clock, otherwise with the day. */
export function timeText(ms: number, nowMs: number): string {
  const options: Intl.DateTimeFormatOptions = { timeZone: "Europe/Berlin", hour: "2-digit", minute: "2-digit" };
  const day = (value: number) => new Date(value).toLocaleDateString("de-DE", { timeZone: "Europe/Berlin" });
  return day(ms) === day(nowMs) ? new Date(ms).toLocaleTimeString("de-DE", options) : new Date(ms).toLocaleString("de-DE", { ...options, day: "2-digit", month: "2-digit" });
}
