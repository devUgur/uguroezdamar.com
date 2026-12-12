/** Words and numbers of the usage pages. */
export { percent, tokens, usd } from "@/src/lib/format";

const integer = new Intl.NumberFormat("de-DE");

export function ms(value: number | null | undefined): string {
  if (value === null || value === undefined) return "–";
  return value >= 1_000 ? `${(value / 1_000).toLocaleString("de-DE", { maximumFractionDigits: 1 })} s` : `${integer.format(value)} ms`;
}

export function time(value: number | null | undefined): string {
  if (!value) return "–";
  return new Date(value).toLocaleString("de-DE", { timeZone: "Europe/Berlin", day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit", second: "2-digit" });
}

export const PRICE_SOURCE: Record<string, string> = {
  catalog: "Listenpreis",
  provider_default: "Schätzung je Anbieter",
  paid_default: "Sicherheitsschätzung",
  reported: "vom Anbieter berechnet",
  free: "kostenlos",
  subscription: "im Abo, ohne Preis je Token",
};

export const PRICE_TIER: Record<string, string> = {
  standard: "",
  peak: "Spitzenzeit",
  offpeak: "Nebenzeit",
};

export const RUN_STATUS: Record<string, string> = {
  running: "läuft",
  done: "fertig",
  failed: "fehlgeschlagen",
  stopped: "gestoppt",
  step_limit: "Schrittlimit",
};

export const RUN_KIND: Record<string, string> = { chat: "Chat", task: "Aufgabe", review: "QA-Prüfung" };
