import type { Env } from "../env.ts";

/**
 * The guide files of a repository, said once in the order (efficiency plan E10).
 *
 * Every step is told to read AGENTS.md first, and agents then look for the files they know from other repositories:
 * over a hundred reads of files that do not exist (audit of 12.12.2026). The knowledge index already knows which
 * documents a repository has (knowledge/chunk.ts indexes the guide files, the root's Markdown and docs/), so the order
 * names them and says which of the usual ones are missing.
 */
export const GUIDE_FILES = ["AGENTS.md", "CLAUDE.md", "README.md", "CONTRIBUTING.md", "PRODUCT.md", "PLAN.md"] as const;

const DECISION = /(^|\/)(decisions|adrs?)\/[^/]+\.mdx?$/i;

/** The map from the indexed paths; "" when the index is empty, since nothing is known then. */
export function mapOf(paths: readonly string[]): string {
  if (!paths.length) return "";
  const root = new Map(paths.filter((path) => !path.includes("/")).map((path) => [path.toLowerCase(), path]));
  const there = GUIDE_FILES.map((name) => root.get(name.toLowerCase())).filter((path): path is string => Boolean(path));
  const missing = GUIDE_FILES.filter((name) => !root.has(name.toLowerCase()));
  const decisions = paths.filter((path) => DECISION.test(path));
  const folder = decisions[0]?.replace(/\/[^/]+$/, "");
  const docs = paths.filter((path) => path.startsWith("docs/") && !DECISION.test(path)).length;
  const parts = [
    there.length ? there.join(", ") : "",
    docs ? `${docs} ${docs === 1 ? "Dokument" : "Dokumente"} unter docs/` : "",
    folder ? `${decisions.length} ${decisions.length === 1 ? "Entscheidung" : "Entscheidungen"} (ADR) unter ${folder}/` : "",
  ].filter(Boolean);
  return [
    `Leitdateien dieses Repositories: ${parts.length ? parts.join("; ") : "keine"}.`,
    missing.length ? `Es gibt nicht: ${missing.join(", ")}. Suche nicht danach; verlangt deine Aufgabe eine davon zu lesen, entfällt das.` : "",
  ].filter(Boolean).join(" ");
}

/** The map of a project, from the files its knowledge index holds. */
export async function projectMap(env: Env, tenantId: string, projectId: string): Promise<string> {
  const { results } = await env.DB.prepare("SELECT source FROM knowledge_sources WHERE tenant_id = ? AND project_id = ? AND source LIKE 'file:%' ORDER BY source LIMIT 2000")
    .bind(tenantId, projectId).all<{ source: string }>();
  return mapOf((results ?? []).map((row) => row.source.slice("file:".length)));
}
