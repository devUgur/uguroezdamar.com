import type { DataCell } from "./types";

const number = new Intl.NumberFormat("de-DE");
export const count = (value: number): string => number.format(value);

/** Columns that hold a moment; the API stores seconds or milliseconds, tell them apart by their size. */
const MOMENT = /(_at|^ts|_since|_until|window_start)$/;

export function moment(value: number): string {
  return new Date(value > 100_000_000_000 ? value : value * 1000).toLocaleString("de-DE", { timeZone: "Europe/Berlin", dateStyle: "short", timeStyle: "medium" });
}

export function cellText(column: string, value: DataCell): string {
  if (value === null) return "–";
  if (typeof value === "object") return "geschützt";
  if (typeof value === "number") return MOMENT.test(column) && value > 1_000_000_000 ? moment(value) : String(value);
  return value;
}
