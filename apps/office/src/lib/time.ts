const relative = new Intl.RelativeTimeFormat("de-DE", { numeric: "auto", style: "short" });
const STEPS: [Intl.RelativeTimeFormatUnit, number][] = [
  ["year", 365 * 24 * 3600],
  ["month", 30 * 24 * 3600],
  ["week", 7 * 24 * 3600],
  ["day", 24 * 3600],
  ["hour", 3600],
  ["minute", 60],
];

/** "vor 3 Std.": how long ago, from seconds since the epoch. */
export function ago(seconds: number, now = Date.now()): string {
  const diff = seconds - now / 1000;
  for (const [unit, size] of STEPS) {
    if (Math.abs(diff) >= size) return relative.format(Math.round(diff / size), unit);
  }
  return "gerade eben";
}

/** The full moment, for the title and the detail. */
export function when(seconds: number): string {
  return new Date(seconds * 1000).toLocaleString("de-DE", { timeZone: "Europe/Berlin", day: "2-digit", month: "2-digit", year: "numeric", hour: "2-digit", minute: "2-digit" });
}

export const short = (sha: string) => sha.slice(0, 7);
