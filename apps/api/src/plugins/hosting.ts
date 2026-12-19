import { OWNER_TENANT } from "../tenancy.ts";
import { hostPlan } from "../usage/infra.ts";
import { PLUGIN_CONTRACT, type Connection, type Plugin, type ProjectFacts } from "./contract.ts";

const TARGETS: Record<string, string> = {
  "cloudflare-workers": "Cloudflare Workers",
  "cloudflare-pages": "Cloudflare Pages",
  vercel: "Vercel",
  expo: "Expo",
  "github-release": "GitHub Releases",
  npm: "npm",
  container: "Container",
};

const keyOf = (target: string, account: string | null) => `${target}:${(account ?? "").toLowerCase()}`;

/**
 * Where apps are delivered to (ADR 0063). The platform holds no access of its own to a host yet: it knows the targets
 * from each project's manifest and from GitHub's deployments, so these connections are observed, not set up. For the
 * owner the plan of the platform's own Cloudflare account is added (ADR 0053, `pnpm ugur cf sync`).
 */
export const hosting: Plugin = {
  id: "host",
  label: "Hosting",
  contract: PLUGIN_CONTRACT,
  text: "Cloudflare, Vercel und andere Ziele, auf denen die Apps der Projekte laufen.",
  capabilities: ["app.host"],
  fields: [{ name: "manifest", label: "Ziel und Konto je App in .github/platform.json", secret: false }],
  rights: ["infra"],
  cost: { kind: "plan", text: "Ein Plan beim Anbieter; die Auslastung des Cloudflare-Kontos der Plattform steht unter Verbrauch · Infrastruktur." },
  manage: "/settings/projects",

  async connections(env, tenantId) {
    const { results } = await env.DB.prepare("SELECT target, account, COUNT(*) AS apps, MAX(updated_at) AS seen FROM project_apps WHERE tenant_id = ? AND target IS NOT NULL GROUP BY target, account ORDER BY target, account")
      .bind(tenantId)
      .all<{ target: string; account: string | null; apps: number; seen: number | null }>();
    const out: Connection[] = results.map((row) => ({
      id: `host:${keyOf(row.target, row.account)}`,
      plugin: "host",
      key: keyOf(row.target, row.account),
      label: `${TARGETS[row.target] ?? row.target}${row.account ? ` · ${row.account}` : ""}`,
      owner: "account",
      capabilities: ["app.host"],
      state: "unknown",
      reason: "Beobachtet aus dem Manifest und den Deployments bei GitHub. Die Plattform hat hier keinen eigenen Zugang und legt dort nichts an.",
      checkedAt: row.seen,
      detail: `${Number(row.apps)} ${Number(row.apps) === 1 ? "App" : "Apps"}`,
      projectId: null,
      manage: "/settings/projects",
    }));
    if (tenantId === OWNER_TENANT) {
      const plan = await hostPlan(env);
      out.push({
        id: "host:platform",
        plugin: "host",
        key: "platform",
        label: "Cloudflare-Konto der Plattform",
        owner: "platform",
        capabilities: [],
        state: plan.syncedAt ? "ok" : "unknown",
        reason: plan.syncedAt ? null : "Der Plan ist nur angenommen. `pnpm ugur cf sync` liest ihn bei Cloudflare.",
        checkedAt: plan.syncedAt ? Math.floor(plan.syncedAt / 1000) : null,
        detail: `${plan.label} · trägt API und Office, nicht die Apps der Projekte`,
        projectId: null,
        manage: "/settings/usage",
      });
    }
    return out;
  },

  /** What the project's manifest names; a binding of the owner goes before it (bindings.ts). */
  uses(project: ProjectFacts, _capability, connections) {
    const keys = new Set(project.hosts.map((host) => keyOf(host.target, host.account)));
    return connections.filter((entry) => keys.has(entry.key));
  },
};
