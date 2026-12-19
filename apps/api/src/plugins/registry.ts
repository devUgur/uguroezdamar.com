import type { Env } from "../env.ts";
import { bindingsOf, explicitBindings, projectFacts, type BindingRow, type ExplicitBinding } from "./bindings.ts";
import { codingClis } from "./coders.ts";
import type { Connection, Plugin, ProjectFacts } from "./contract.ts";
import { github } from "./github.ts";
import { hosting } from "./hosting.ts";
import { mcpServers } from "./mcp.ts";
import { modelProviders } from "./models.ts";

/** Every plugin of the platform, in the order the office shows them. A new kind of connection is one entry here. */
export const PLUGINS: readonly Plugin[] = [modelProviders, codingClis, github, mcpServers, hosting];

export const pluginOf = (id: string): Plugin | undefined => PLUGINS.find((plugin) => plugin.id === id);

export interface ConnectionList {
  connections: Connection[];
  /** Plugins whose store could not be read, with the reason; their connections are missing above, not empty. */
  failed: { plugin: string; label: string; reason: string }[];
}

/** The connections of a tenant, of every plugin or of the named ones. A plugin that fails is named, the others still answer. */
export async function listConnections(env: Env, tenantId: string, only?: readonly string[]): Promise<ConnectionList> {
  const plugins = only ? PLUGINS.filter((plugin) => only.includes(plugin.id)) : PLUGINS;
  const answers = await Promise.all(
    plugins.map(async (plugin) => {
      try {
        return { plugin, connections: await plugin.connections(env, tenantId), reason: null };
      } catch (error) {
        console.error(`[plugins] ${plugin.id} not read`, error instanceof Error ? error.message : error);
        return { plugin, connections: [] as Connection[], reason: "Der Speicher dieses Plugins ließ sich nicht lesen." };
      }
    }),
  );
  return {
    connections: answers.flatMap((answer) => answer.connections),
    failed: answers.flatMap((answer) => (answer.reason ? [{ plugin: answer.plugin.id, label: answer.plugin.label, reason: answer.reason }] : [])),
  };
}

export interface ProjectBindings {
  project: ProjectFacts;
  rows: BindingRow[];
}

/** The bindings of the tenant's projects, or of one, with every plugin read. */
export async function projectBindings(env: Env, tenantId: string, projectId = ""): Promise<{ list: ConnectionList; explicit: ExplicitBinding[]; projects: ProjectBindings[] }> {
  const [list, facts, explicit] = await Promise.all([listConnections(env, tenantId), projectFacts(env, tenantId, projectId), explicitBindings(env, tenantId, projectId)]);
  return { list, explicit, projects: facts.map((project) => ({ project, rows: bindingsOf(project, PLUGINS, list.connections, explicit) })) };
}
