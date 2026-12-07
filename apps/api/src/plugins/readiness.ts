import type { Env } from "../env.ts";
import { bindingsOf, type BindingProblem } from "./bindings.ts";
import type { Connection, Plugin, ProjectFacts } from "./contract.ts";
import { github } from "./github.ts";
import { modelProviders } from "./models.ts";

/**
 * The plugins the situation asks on every call: their stores are one query each and no provider is called. Kept apart
 * from registry.ts, which also reads the machines (work/seats.ts) and through them the situation itself.
 */
const ALWAYS: readonly Plugin[] = [modelProviders, github];

/**
 * What keeps each project from working at all (structure plan S6, the wait reasons "no binding" and "connection"): a
 * capability nothing moves without that no connection provides, or whose connections are all broken. Only what is
 * certain is said: a plugin whose store could not be read blocks nothing. For the situation and the autopilot's tick.
 */
export async function blockedProjects(env: Env, tenantId: string, projects: readonly { id: string; name: string; repo: string | null }[]): Promise<Map<string, BindingProblem>> {
  const out = new Map<string, BindingProblem>();
  if (!projects.length) return out;
  const read = await Promise.all(
    ALWAYS.map(async (plugin) => {
      try {
        return { plugin, connections: await plugin.connections(env, tenantId) };
      } catch (error) {
        console.error(`[plugins] ${plugin.id} not read`, error instanceof Error ? error.message : error);
        return null;
      }
    }),
  );
  const plugins = read.flatMap((entry) => (entry ? [entry.plugin] : []));
  const connections: Connection[] = read.flatMap((entry) => entry?.connections ?? []);
  for (const row of projects) {
    // Only the primary repository counts here: it is the one the agents write to (ADR 0064, P1).
    const project: ProjectFacts = { id: row.id, name: row.name, repos: row.repo ? [row.repo] : [], placement: "local-first", coder: null, hosts: [] };
    const problem = bindingsOf(project, plugins, connections, []).find((entry) => entry.problem?.blocksAll && plugins.some((plugin) => plugin.capabilities.includes(entry.capability)))?.problem;
    if (problem) out.set(project.id, problem);
  }
  return out;
}
