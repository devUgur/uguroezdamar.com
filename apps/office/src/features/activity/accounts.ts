import type { AccountUse, ActivityRun, ActivitySeat } from "./types";

const CLOUD = "cloud";

/** Where a run happened, by the name of its workplace. A removed machine keeps its id. */
export function seatName(run: Pick<ActivityRun, "seatId">, seats: readonly Pick<ActivitySeat, "id" | "name">[]): string {
  if (!run.seatId) return "Cloud";
  return seats.find((seat) => seat.id === run.seatId)?.name ?? "entfernter Rechner";
}

/**
 * Adds runs up by the account that paid for them: each plan or API key on the machines by the owner's name for it, and
 * everything in the cloud as one line. Two machines signed in under the same name are one account, which is the point:
 * a plan's quota is shared by all machines that use it. Sorted by tokens, the busiest first.
 */
export function accountUse(runs: readonly ActivityRun[], seats: readonly Pick<ActivitySeat, "id" | "name">[], now: number): AccountUse[] {
  const byKey = new Map<string, AccountUse>();
  for (const run of runs) {
    const onMachine = Boolean(run.seatId);
    const mode = onMachine ? (run.accountMode ?? "subscription") : CLOUD;
    const label = onMachine ? (run.account ?? "Abo") : "API-Schlüssel der Anbieter";
    const key = onMachine ? `${run.coder ?? ""}|${mode}|${label}` : CLOUD;
    const use = byKey.get(key) ?? { key, coder: onMachine ? (run.coder ?? null) : null, mode, label, seats: [], runs: 0, running: 0, failed: 0, tokensIn: 0, tokensOut: 0, costUsd: 0, activeMs: 0 };
    const seat = seatName(run, seats);
    if (!use.seats.includes(seat)) use.seats.push(seat);
    use.runs += 1;
    if (run.status === "running") use.running += 1;
    if (run.status === "failed") use.failed += 1;
    use.tokensIn += run.tokensIn;
    use.tokensOut += run.tokensOut;
    use.costUsd += run.costUsd;
    use.activeMs += Math.max(0, (run.endedAt ?? now) - run.startedAt);
    byKey.set(key, use);
  }
  return [...byKey.values()].sort((left, right) => right.tokensIn + right.tokensOut - (left.tokensIn + left.tokensOut));
}

/** A span of time in words: 45 s, 12 Min., 1 Std. 5 Min. */
export function span(ms: number): string {
  const seconds = Math.max(0, Math.round(ms / 1000));
  if (seconds < 60) return `${seconds} s`;
  const minutes = Math.round(seconds / 60);
  if (minutes < 60) return `${minutes} Min.`;
  return `${Math.floor(minutes / 60)} Std. ${minutes % 60} Min.`;
}
