import { cloudflareUsage } from "../../../../apps/api/src/cloudflare/usage.ts";
import { billingPeriod, parsePlan, PLAN_KEY, quotaStates, type HostPlan, type QuotaState } from "../../../../apps/api/src/usage/quotas.ts";
import { account, readPlan, storedPlan, writePlan, type Account } from "../lib/cloudflare-account.ts";
import type { Stage } from "../lib/stages.ts";

/**
 * `cf usage` shows the account's plan and how much of it is used; `cf sync` hands the plan to the agent API, which
 * cannot read subscriptions itself. Both use the API's own catalog and adapter, so CLI and settings show the same.
 */
const number = new Intl.NumberFormat("de-DE", { maximumFractionDigits: 1 });

function amount(value: number, unit: QuotaState["unit"]): string {
  if (unit === "bytes") return value >= 1e9 ? `${number.format(value / 1e9)} GB` : `${number.format(value / 1e6)} MB`;
  if (value >= 1e9) return `${number.format(value / 1e9)} Mrd.`;
  if (value >= 1e6) return `${number.format(value / 1e6)} Mio.`;
  return number.format(Math.round(value));
}

const WINDOW: Record<QuotaState["window"], string> = { day: "am Tag", month: "im Monat", total: "gesamt" };

function signedIn(): Account | null {
  const target = account();
  if (!target) console.error("Wrangler ist in diesem Checkout nicht angemeldet. Anmelden: pnpm ugur cf login");
  return target;
}

const describe = (plan: HostPlan) => `${plan.label}, ${number.format(plan.usdPerMonth)} $ im Monat${plan.since ? `, seit ${plan.since}` : ""}`;

/** Compares what matters; when it was read does not. */
function differs(stored: unknown, plan: HostPlan): boolean {
  const content = (value: HostPlan) => JSON.stringify({ ...value, syncedAt: null });
  return content(parsePlan(stored)) !== content(plan);
}

export async function cloudflareUsageReport(): Promise<number> {
  const target = signedIn();
  if (!target) return 1;
  const plan = await readPlan(target);
  const period = billingPeriod(plan);
  const reading = await cloudflareUsage(target.token, target.id).read(period.from, plan.databases ?? {});
  const { quotas } = quotaStates(plan, reading);
  console.log(`${describe(plan)}\nAbrechnungszeitraum ${period.from} bis ${period.to}\n`);
  let service = "";
  for (const quota of quotas) {
    if (quota.service !== service) console.log(`${(service = quota.service)}`);
    const share = `${number.format(quota.share * 100)} %`.padStart(8);
    const over = quota.overUsd > 0 ? `  +${quota.overUsd.toFixed(2)} $` : "";
    console.log(`  ${quota.warn ? "!" : " "} ${quota.label.padEnd(26)}${share}  ${amount(quota.used, quota.unit)} von ${amount(quota.limit, quota.unit)} ${WINDOW[quota.window]}${quota.window === "month" ? `, heute ${amount(quota.today, quota.unit)}` : ""}${over}`);
  }
  if (reading.queries.length) {
    console.log("\nAbfragen mit den meisten gelesenen Zeilen (seit gestern)");
    for (const query of reading.queries.slice(0, 8)) {
      console.log(`  ${amount(query.rowsRead, "count").padStart(10)} Zeilen  ${String(query.count).padStart(6)}×  je ${amount(query.rowsRead / Math.max(query.count, 1), "count")}  ${query.sql.slice(0, 90)}`);
    }
  }
  return 0;
}

export async function cloudflareSync(stages: Stage[], apply: boolean): Promise<number> {
  const target = signedIn();
  if (!target) return 1;
  const plan = await readPlan(target);
  console.log(`Cloudflare: ${describe(plan)}`);
  for (const stage of stages) {
    const stored = await storedPlan(target, stage, PLAN_KEY);
    const changed = differs(stored, plan);
    if (!apply) {
      console.log(`  ${stage}: ${stored === null ? "noch nie abgeglichen" : changed ? `bekannt ist ${describe(parsePlan(stored))}` : "stimmt überein"}`);
      continue;
    }
    await writePlan(target, stage, PLAN_KEY, plan);
    console.log(`  ✓ ${stage}: ${changed ? "übernommen" : "unverändert, Zeitpunkt aufgefrischt"}`);
  }
  if (!apply) console.log("Nichts geändert. Übernehmen mit --apply.");
  return 0;
}
