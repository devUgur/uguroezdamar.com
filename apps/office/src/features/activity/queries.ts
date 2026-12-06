import "server-only";

import { agentsApi } from "@/src/adapters/agents-api";
import { requireSession } from "@/src/adapters/session";
import { reason } from "@/src/adapters/viewer";
import type { Activity, ActivityRun, ActivitySeat, PlanPolicy, PlanQuota } from "./types";

const DAY_MS = 86_400_000;

/** Who works where right now, and every run of today and the last week. One part that fails leaves the others standing. */
export async function getActivity(): Promise<Activity> {
  const { email } = await requireSession("/settings/activity");
  const now = Date.now();
  const day = new Date(now).toISOString().slice(0, 10);
  const errors: string[] = [];
  const load = <T,>(request: Promise<T>, fallback: T): Promise<T> =>
    request.catch((error: unknown) => {
      errors.push(reason(error));
      return fallback;
    });
  const [seats, quota, today, recent, projects] = await Promise.all([
    load(agentsApi<{ seats: ActivitySeat[] }>("/api/seats", email), { seats: [] }),
    // An API from before the quota (ADR 0059) answers 404: no plans to show, no error.
    agentsApi<{ accounts: PlanQuota[]; policy?: PlanPolicy }>("/api/usage/quota", email, { quiet: true }).catch(() => ({ accounts: [], policy: undefined })),
    load(agentsApi<ActivityRun[]>(`/api/usage/runs?from=${day}&limit=500`, email), []),
    load(agentsApi<ActivityRun[]>(`/api/usage/runs?from=${now - 7 * DAY_MS}&limit=60`, email), []),
    agentsApi<{ id: string; name: string }[]>("/api/projects", email, { quiet: true }).catch(() => []),
  ]);
  return { seats: seats.seats, quota: quota.accounts, policy: quota.policy ?? null, today, recent, names: Object.fromEntries(projects.map(({ id, name }) => [id, name])), now, error: errors[0] ?? null };
}
