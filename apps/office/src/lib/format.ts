/** German numbers, the same on every page that shows cost or use. */
const integer = new Intl.NumberFormat("de-DE", { maximumFractionDigits: 0 });
const short = new Intl.NumberFormat("de-DE", { maximumFractionDigits: 1 });

/** What an amount is counted in; travels as plain text, so server pages can hand it to charts. */
export type Unit = "usd" | "count" | "bytes" | "gbs" | "cpuMs";

/** Dollars with enough digits for cheap models. */
export function usd(value: number | null | undefined): string {
  const amount = Number(value ?? 0);
  if (amount > 0 && amount < 0.00005) return "< 0,0001 $";
  const digits = amount !== 0 && Math.abs(amount) < 0.01 ? 4 : 2;
  return `${amount.toLocaleString("de-DE", { minimumFractionDigits: digits, maximumFractionDigits: digits })} $`;
}

export function tokens(value: number | null | undefined): string {
  const amount = Number(value ?? 0);
  if (amount >= 1_000_000) return `${short.format(amount / 1_000_000)} Mio.`;
  if (amount >= 10_000) return `${integer.format(amount / 1_000)} Tsd.`;
  return integer.format(amount);
}

/** An amount in its unit, short enough for a line. */
export function amount(value: number, unit: Unit): string {
  if (unit === "usd") return usd(value);
  if (unit === "bytes") return value >= 1e9 ? `${short.format(value / 1e9)} GB` : value >= 1e6 ? `${short.format(value / 1e6)} MB` : `${short.format(value / 1e3)} kB`;
  if (unit === "cpuMs") return value >= 3_600_000 ? `${short.format(value / 3_600_000)} Std.` : value >= 1_000 ? `${short.format(value / 1_000)} s` : `${integer.format(value)} ms`;
  const text = value >= 1e9 ? `${short.format(value / 1e9)} Mrd.` : value >= 1e6 ? `${short.format(value / 1e6)} Mio.` : integer.format(value);
  return unit === "gbs" ? `${text} GB-s` : text;
}

export function percent(part: number, whole: number): string {
  if (!whole) return "–";
  const share = (part / whole) * 100;
  return share > 0 && share < 1 ? "< 1 %" : `${Math.round(share)} %`;
}

/** A UTC day (YYYY-MM-DD) as day and month. */
export function dayLabel(day: string): string {
  return new Date(`${day}T00:00:00Z`).toLocaleDateString("de-DE", { day: "2-digit", month: "2-digit", timeZone: "UTC" });
}

export function moment(value: number): string {
  return new Date(value).toLocaleString("de-DE", { timeZone: "Europe/Berlin", day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" });
}
