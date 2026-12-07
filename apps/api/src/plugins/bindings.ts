import type { Env } from "../env.ts";
import { effectivePlacement } from "../projects/policy.ts";
import { CAPABILITIES, CAPABILITY_IDS, type CapabilityId, type CapabilityUse } from "./capabilities.ts";
import { usable, type Connection, type Plugin, type ProjectFacts } from "./contract.ts";

/**
 * Which connection a project uses for a capability (ADR 0071, point 2), computed from three sources in this order:
 * what the owner bound (`project_bindings`, for capabilities of use "choice"), what the plugin says the project's own
 * settings mean, and otherwise every connection of the account that offers it. Pure: the rows come from registry.ts.
 */
export type BindingHow = "bound" | "derived" | "default" | "none";

/** What is wrong with a capability a project needs. no_binding: nothing provides it. connection: what provides it cannot be used now. */
export interface BindingProblem {
  code: "no_binding" | "connection";
  capability: CapabilityId;
  text: string;
  /** Nothing in the project can go on without it; false: only the steps that need it wait. */
  blocksAll: boolean;
}

export interface BindingRow {
  capability: CapabilityId;
  label: string;
  text: string;
  use: CapabilityUse;
  /** For a derived capability: the setting it follows from. */
  from: string | null;
  /** The project cannot work without it. */
  required: boolean;
  how: BindingHow;
  /** The connection the owner bound; null when none is, also when the bound one is gone. */
  bound: string | null;
  /** What the project uses for it now. */
  connections: Connection[];
  /** What the owner could bind; empty for a capability that is not chosen here. */
  candidates: Connection[];
  problem: BindingProblem | null;
}

export interface ExplicitBinding {
  projectId: string;
  capability: string;
  connectionId: string;
}

/** Without these nothing in a project moves: no agent thinks without a model, and no work lands without its repository. */
const BLOCKS_ALL: readonly CapabilityId[] = ["model.chat", "git.repository"];

function requiredFor(project: ProjectFacts, capability: CapabilityId): boolean {
  if (capability === "model.chat") return true;
  if (capability === "git.repository") return project.repos.length > 0;
  // A project that works only on the owner's machines has nothing else to implement with (ADR 0055).
  if (capability === "code.execute") return project.placement === "local-only";
  return false;
}

const MISSING: Partial<Record<CapabilityId, (project: ProjectFacts) => string>> = {
  "model.chat": () => "Kein Modellanbieter ist angeschlossen. Hinterlege unter Modelle einen Schlüssel.",
  "git.repository": (project) => `Kein GitHub-Konto ist verbunden, dem ${project.repos[0] ?? "das Repository"} gehört. Verbinde es im Projekte-Fenster.`,
  "code.execute": (project) =>
    project.coder ? `Das Projekt arbeitet nur auf deinen Rechnern und verlangt ${project.coder}; kein Rechner hat dieses CLI angemeldet.` : "Das Projekt arbeitet nur auf deinen Rechnern, aber keiner ist gekoppelt oder hat ein Coding-CLI.",
};

export function bindingsOf(project: ProjectFacts, plugins: readonly Plugin[], connections: readonly Connection[], explicit: readonly ExplicitBinding[]): BindingRow[] {
  const mine = explicit.filter((entry) => entry.projectId === project.id);
  return CAPABILITY_IDS.map((capability): BindingRow => {
    const meta = CAPABILITIES[capability];
    const offered = connections.filter((entry) => entry.capabilities.includes(capability));
    const choice = meta.use === "choice" ? mine.find((entry) => entry.capability === capability) : undefined;
    const chosen = choice ? offered.find((entry) => entry.id === choice.connectionId) : undefined;
    // What the project's own settings say, plugin by plugin; a plugin without a rule offers all of its connections.
    const observed = plugins.flatMap((plugin) => {
      const own = offered.filter((entry) => entry.plugin === plugin.id);
      if (!own.length) return [];
      return plugin.uses ? plugin.uses(project, capability, own) : meta.use === "choice" ? [] : own;
    });
    const used = chosen ? [chosen] : choice ? [] : observed;
    const how: BindingHow = chosen ? "bound" : !used.length ? "none" : meta.use === "default" ? "default" : "derived";
    const required = requiredFor(project, capability) || Boolean(choice);
    const at = { capability, blocksAll: BLOCKS_ALL.includes(capability) };
    let problem: BindingProblem | null = null;
    if (choice && !chosen) problem = { ...at, code: "no_binding", text: `„${meta.label}“ ist an eine Verbindung gebunden, die es nicht mehr gibt. Wähle in der Projektakte unter Verbindungen eine andere.` };
    else if (required && !used.length) problem = { ...at, code: "no_binding", text: MISSING[capability]?.(project) ?? `Für „${meta.label}“ ist keine Verbindung da.` };
    else if (required && !used.some(usable)) {
      const first = used[0]!;
      problem = { ...at, code: "connection", text: `${first.label}: ${first.reason ?? "nicht erreichbar"}${used.length > 1 ? ` (und ${used.length - 1} weitere nicht nutzbar)` : ""}` };
    }
    return {
      capability,
      label: meta.label,
      text: meta.text,
      use: meta.use,
      from: "from" in meta ? meta.from : null,
      required,
      how,
      bound: chosen?.id ?? null,
      connections: used,
      candidates: meta.use === "choice" ? offered : [],
      problem,
    };
  });
}

interface ProjectRow {
  id: string;
  name: string;
  repo: string | null;
  placement: string | null;
  coder: string | null;
}

/** What the plugins need to know about the tenant's active projects, or about one of them. */
export async function projectFacts(env: Env, tenantId: string, projectId = ""): Promise<ProjectFacts[]> {
  const bind = [tenantId, projectId, projectId];
  const [projects, repos, apps] = await Promise.all([
    env.DB.prepare("SELECT id, name, repo, placement, coder FROM projects WHERE tenant_id = ? AND status = 'active' AND (? = '' OR id = ?) ORDER BY name").bind(...bind).all<ProjectRow>(),
    env.DB.prepare("SELECT project_id, repo FROM project_repositories WHERE tenant_id = ? AND status = 'active' AND (? = '' OR project_id = ?) ORDER BY is_primary DESC, created_at").bind(...bind).all<{ project_id: string; repo: string }>(),
    env.DB.prepare("SELECT project_id, target, account FROM project_apps WHERE tenant_id = ? AND target IS NOT NULL AND (? = '' OR project_id = ?)").bind(...bind).all<{ project_id: string; target: string; account: string | null }>(),
  ]);
  return projects.results.map((row) => {
    const listed = repos.results.filter((entry) => entry.project_id === row.id).map((entry) => entry.repo);
    return {
      id: row.id,
      name: row.name,
      repos: [...new Set([...(row.repo ? [row.repo] : []), ...listed])],
      placement: effectivePlacement(row.placement),
      coder: row.coder,
      hosts: apps.results.filter((entry) => entry.project_id === row.id).map((entry) => ({ target: entry.target, account: entry.account })),
    };
  });
}

export async function explicitBindings(env: Env, tenantId: string, projectId = ""): Promise<ExplicitBinding[]> {
  const { results } = await env.DB.prepare("SELECT project_id, capability, connection_id FROM project_bindings WHERE tenant_id = ? AND (? = '' OR project_id = ?)")
    .bind(tenantId, projectId, projectId)
    .all<{ project_id: string; capability: string; connection_id: string }>();
  return results.map((row) => ({ projectId: row.project_id, capability: row.capability, connectionId: row.connection_id }));
}

/** Binds a capability of a project to a connection, or lifts the binding with null. */
export async function setBinding(env: Env, tenantId: string, actor: string, projectId: string, capability: CapabilityId, connectionId: string | null): Promise<void> {
  if (connectionId === null) {
    await env.DB.prepare("DELETE FROM project_bindings WHERE tenant_id = ? AND project_id = ? AND capability = ?").bind(tenantId, projectId, capability).run();
    return;
  }
  await env.DB.prepare(
    `INSERT INTO project_bindings (tenant_id, project_id, capability, connection_id, set_by) VALUES (?, ?, ?, ?, ?)
     ON CONFLICT (tenant_id, project_id, capability) DO UPDATE SET connection_id = excluded.connection_id, set_by = excluded.set_by, updated_at = unixepoch()`,
  ).bind(tenantId, projectId, capability, connectionId, actor).run();
}
