/**
 * What a coding CLI says when its plan is used up, read for two things (ADR 0059, Z1): which window ran out (the
 * five-hour session or the week) and when it opens again. The CLIs word it differently and no format is documented, so
 * every part is optional: unknown words leave the window or the time null, and the caller falls back to its estimate.
 *
 * Forms seen in the wild:
 * - "Claude AI usage limit reached|1764688800" (epoch seconds, older Claude Code in print mode)
 * - "5-hour limit reached ∙ resets 3pm (Europe/Berlin)", "Weekly limit reached ∙ resets Oct 9 at 10am (Europe/Berlin)"
 * - "You've hit your usage limit. Try again in 2 hours 13 minutes." / "Try again at 3:04 PM." (Codex)
 */
export type QuotaWindow = "session" | "week";

export interface LimitNotice {
  window: QuotaWindow | null;
  /** Epoch milliseconds; null when the words name no time, or one that makes no sense. */
  resetsAt: number | null;
}

const MINUTE_MS = 60_000;
const DAY_MS = 86_400_000;
/** No plan window is longer than a week; a time further out is a misreading. */
const LATEST_MS = 8 * DAY_MS;

const MONTHS = ["jan", "feb", "mar", "apr", "may", "jun", "jul", "aug", "sep", "oct", "nov", "dec"];
const WEEKDAYS = ["sun", "mon", "tue", "wed", "thu", "fri", "sat"];

const EPOCH = /limit reached\|(\d{10})\b/i;
const RELATIVE = /(?:try again|resets?|available again)\s+in\s+(?:(\d+)\s*(?:hours?|hrs?|h)\b)?\s*(?:and\s+)?(?:(\d+)\s*(?:minutes?|mins?|m)\b)?/i;
const ABSOLUTE =
  /(?:resets?|try again)\s+(?:at\s+|on\s+)?(?:(sun|mon|tue|wed|thu|fri|sat)[a-z]*\.?\s+)?(?:(jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*\.?\s+(\d{1,2})(?:,?\s+\d{4})?,?\s+(?:at\s+)?)?(\d{1,2})(?::(\d{2}))?\s*(am|pm)\b(?:\s*\(([A-Za-z_]+(?:\/[A-Za-z_+-]+)*)\))?/i;

export function limitWindow(text: string): QuotaWindow | null {
  if (/weekly|\bweek\b|7-day|seven-day/i.test(text)) return "week";
  if (/5-hour|five-hour|5 hour|session limit/i.test(text)) return "session";
  return null;
}

/** The offset of a time zone at a moment, in milliseconds (positive east of UTC); null for a zone the runtime does not know. */
function zoneOffset(at: number, zone: string): number | null {
  let parts: Intl.DateTimeFormatPart[];
  try {
    parts = new Intl.DateTimeFormat("en-US", { timeZone: zone, hourCycle: "h23", year: "numeric", month: "numeric", day: "numeric", hour: "numeric", minute: "numeric" }).formatToParts(at);
  } catch {
    return null;
  }
  const part = (type: string) => Number(parts.find((entry) => entry.type === type)?.value);
  const wall = Date.UTC(part("year"), part("month") - 1, part("day"), part("hour") % 24, part("minute"));
  return Math.round((wall - Math.floor(at / MINUTE_MS) * MINUTE_MS) / MINUTE_MS) * MINUTE_MS;
}

/** The moment a wall-clock time in a zone stands for, right around daylight saving changes too. */
function fromWallClock(year: number, month: number, day: number, hour: number, minute: number, zone: string): number | null {
  const wall = Date.UTC(year, month, day, hour, minute);
  const first = zoneOffset(wall, zone);
  if (first === null) return null;
  const second = zoneOffset(wall - first, zone) ?? first;
  return wall - second;
}

/** The calendar date of a moment in a zone. */
function dateIn(at: number, zone: string): { year: number; month: number; day: number; weekday: number } | null {
  const offset = zoneOffset(at, zone);
  if (offset === null) return null;
  const local = new Date(at + offset);
  return { year: local.getUTCFullYear(), month: local.getUTCMonth(), day: local.getUTCDate(), weekday: local.getUTCDay() };
}

function absolute(match: RegExpMatchArray, now: number): number | null {
  const [, weekdayWord, monthWord, dayWord, hourWord, minuteWord, meridiem, zoneWord] = match;
  const zone = zoneWord ?? "UTC";
  const today = dateIn(now, zone);
  if (!today) return null;
  const hour = (Number(hourWord) % 12) + (meridiem!.toLowerCase() === "pm" ? 12 : 0);
  const minute = Number(minuteWord ?? 0);
  if (hour > 23 || minute > 59) return null;
  const at = (year: number, month: number, day: number) => fromWallClock(year, month, day, hour, minute, zone);

  if (monthWord && dayWord) {
    const month = MONTHS.indexOf(monthWord.toLowerCase());
    const day = Number(dayWord);
    const thisYear = at(today.year, month, day);
    // "Jan 2" read on Dec 30 is next year.
    return thisYear !== null && thisYear < now - DAY_MS ? at(today.year + 1, month, day) : thisYear;
  }
  // A weekday or nothing: the next such day at that time, today included while the time is still ahead.
  const wanted = weekdayWord ? WEEKDAYS.indexOf(weekdayWord.toLowerCase()) : null;
  for (let ahead = 0; ahead <= 7; ahead += 1) {
    const date = dateIn(now + ahead * DAY_MS, zone);
    if (!date || (wanted !== null && date.weekday !== wanted)) continue;
    const candidate = at(date.year, date.month, date.day);
    if (candidate !== null && candidate > now) return candidate;
  }
  return null;
}

export function parseLimitNotice(text: string, now: number = Date.now()): LimitNotice {
  const tail = text.slice(-2_000);
  const window = limitWindow(tail);
  let resetsAt: number | null = null;

  const epoch = tail.match(EPOCH);
  const relative = tail.match(RELATIVE);
  const clock = tail.match(ABSOLUTE);
  if (epoch) resetsAt = Number(epoch[1]) * 1000;
  else if (relative && (relative[1] || relative[2])) resetsAt = now + (Number(relative[1] ?? 0) * 60 + Number(relative[2] ?? 0)) * MINUTE_MS;
  else if (clock) resetsAt = absolute(clock, now);

  if (resetsAt !== null && (resetsAt <= now || resetsAt > now + LATEST_MS)) resetsAt = null;
  return { window, resetsAt };
}
