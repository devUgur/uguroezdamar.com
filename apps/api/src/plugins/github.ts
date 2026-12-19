import { configuredOwners } from "../github/tenants.ts";
import { OWNER_TENANT } from "../tenancy.ts";
import { PLUGIN_CONTRACT, type Connection, type Plugin, type ProjectFacts } from "./contract.ts";

const MANAGE = "/settings/projects";

/**
 * GitHub (ADR 0032): one connection per account the tenant installed the platform's app on, and for the owner the
 * accounts named by hand in GITHUB_OWNERS, which the platform's own token reaches.
 */
export const github: Plugin = {
  id: "github",
  label: "GitHub",
  contract: PLUGIN_CONTRACT,
  text: "Repositories eines GitHub-Kontos: lesen, Zweige, Commits, Pull Requests und Deployments.",
  capabilities: ["git.repository"],
  fields: [{ name: "installation", label: "Installation der GitHub App auf dem Konto (im Browser bei GitHub)", secret: false }],
  // Creating or registering a repository is its own hard class of the catalog.
  rights: ["project"],
  cost: { kind: "none", text: "Kostet nichts je Aufruf; Minuten von GitHub Actions rechnet GitHub selbst ab." },
  manage: MANAGE,

  async connections(env, tenantId) {
    const { results } = await env.DB.prepare("SELECT installation_id, account, selection, status, created_at FROM tenant_installations WHERE tenant_id = ? ORDER BY account")
      .bind(tenantId)
      .all<{ installation_id: number; account: string; selection: string; status: string; created_at: number }>();
    const base = { plugin: "github", capabilities: ["git.repository" as const], projectId: null, manage: MANAGE };
    const out: Connection[] = [];
    const seen = new Set<string>();
    for (const row of results) {
      const key = row.account.toLowerCase();
      // An account installed twice: the active installation is the one that counts.
      if (seen.has(key) && row.status !== "active") continue;
      const active = row.status === "active";
      const entry: Connection = {
        ...base,
        id: `github:${key}`,
        key,
        label: `GitHub · ${row.account}`,
        owner: "account",
        state: active ? "ok" : "error",
        reason: active ? null : `Die Installation der GitHub App auf „${row.account}“ ist nicht mehr aktiv (${row.status}). Verbinde das Konto neu.`,
        checkedAt: row.created_at,
        detail: row.selection === "all" ? "Installation · alle Repositories" : "Installation · ausgewählte Repositories",
      };
      if (seen.has(key)) out.splice(out.findIndex((item) => item.key === key), 1, entry);
      else out.push(entry);
      seen.add(key);
    }
    if (tenantId === OWNER_TENANT) {
      for (const account of configuredOwners(env)) {
        if (seen.has(account)) continue;
        out.push({ ...base, id: `github:${account}`, key: account, label: `GitHub · ${account}`, owner: "platform", state: "ok", reason: null, checkedAt: null, detail: "Zugang der Plattform (GITHUB_OWNERS)" });
      }
    }
    return out;
  },

  /** A repository is reached through the connection of the account that owns it. */
  uses(project: ProjectFacts, _capability, connections) {
    const owners = new Set(project.repos.map((repo) => repo.split("/")[0]?.toLowerCase() ?? ""));
    return connections.filter((entry) => owners.has(entry.key));
  },
};
