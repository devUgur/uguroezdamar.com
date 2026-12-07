import type { Env } from "../env.ts";
import { STALL_MS } from "./limits.ts";

/**
 * The last line of defence for a run that went quiet: its host died in the middle of a stage, and the wake-up that
 * would take it up again (thread-runtime.ts, cutOff) was lost with it. The maintenance asks each such thread for its
 * status; a quiet cloud run then wakes and goes on or ends with the reason (ThreadRuntime.activeRun). A machine's run
 * waits for its machine and is left alone here.
 */
export async function wakeQuietRuns(env: Env, now = Date.now()): Promise<number> {
  const { results } = await env.DB.prepare("/* tenant:platform */ SELECT thread_key, tenant_id, value FROM thread_values WHERE key = 'run' LIMIT 200")
    .all<{ thread_key: string; tenant_id: string; value: string }>();
  let woken = 0;
  for (const row of results) {
    const run = parse(row.value);
    if (!run || run.machine || typeof run.touchedAt !== "number" || now - run.touchedAt <= 2 * STALL_MS) continue;
    const asked = await env.AGENTS.get(row.thread_key)
      .status(row.tenant_id)
      .then(() => true)
      .catch((error: unknown) => {
        console.error("[runtime] quiet run not woken", row.thread_key, error instanceof Error ? error.message : error);
        return false;
      });
    if (asked) woken += 1;
  }
  return woken;
}

function parse(value: string): { touchedAt?: unknown; machine?: unknown } | null {
  try {
    const parsed: unknown = JSON.parse(value);
    return parsed && typeof parsed === "object" ? (parsed as { touchedAt?: unknown; machine?: unknown }) : null;
  } catch {
    return null;
  }
}
