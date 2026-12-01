import type { SqlPort } from "../platform/ports.ts";

/**
 * What a ticket's implementation produced, as the platform recorded it (ADR 0056, A5): the pull request, the last
 * commit, the files and the last verification. Handoffs carry these facts instead of asking the next role to find
 * them in the previous agent's text: they are exact, short, and the reviewer saves the calls to look them up.
 */
export interface DeliveryFacts {
  pullRequest: { number: number; url: string | null } | null;
  commit: { sha: string; url: string | null } | null;
  files: string[];
  /** The last code_verify of the ticket: its state and the commit or branch it ran on. */
  verify: { state: string; ref: string | null; commit: string | null; way: string | null } | null;
}

const FILES_SHOWN = 12;

export async function deliveryFacts(db: SqlPort, tenantId: string, projectId: string, taskId: string): Promise<DeliveryFacts> {
  const from = `task:${taskId}`;
  const [pull, commits, verified] = await Promise.all([
    db.prepare("SELECT to_id, evidence FROM graph_edges WHERE tenant_id = ? AND project_id = ? AND from_id = ? AND type = 'opened' ORDER BY created_at DESC LIMIT 1")
      .bind(tenantId, projectId, from)
      .first<{ to_id: string; evidence: string | null }>(),
    db.prepare("SELECT to_id, evidence FROM graph_edges WHERE tenant_id = ? AND project_id = ? AND from_id = ? AND type = 'committed' ORDER BY created_at DESC LIMIT 20")
      .bind(tenantId, projectId, from)
      .all<{ to_id: string; evidence: string | null }>(),
    db.prepare("SELECT data FROM events WHERE tenant_id = ? AND task_id = ? AND type = 'code_verified' ORDER BY id DESC LIMIT 1")
      .bind(tenantId, taskId)
      .first<{ data: string | null }>(),
  ]);
  const ids = commits.results.map((row) => row.to_id);
  const { results: touched } = ids.length
    ? await db.prepare(`SELECT DISTINCT to_id FROM graph_edges WHERE tenant_id = ? AND project_id = ? AND type = 'touches' AND from_id IN (${ids.map(() => "?").join(", ")})`)
        .bind(tenantId, projectId, ...ids)
        .all<{ to_id: string }>()
    : { results: [] as { to_id: string }[] };
  const last = commits.results[0];
  const number = pull ? Number(pull.to_id.slice("pr:".length)) : NaN;
  let verify: DeliveryFacts["verify"] = null;
  try {
    const data = verified?.data ? (JSON.parse(verified.data) as { state?: unknown; ref?: unknown; commit?: unknown; way?: unknown }) : null;
    if (data && typeof data.state === "string") {
      verify = { state: data.state, ref: typeof data.ref === "string" ? data.ref : null, commit: typeof data.commit === "string" ? data.commit : null, way: typeof data.way === "string" ? data.way : null };
    }
  } catch {
    // An unreadable event is no verification.
  }
  return {
    pullRequest: Number.isInteger(number) ? { number, url: pull?.evidence ?? null } : null,
    commit: last ? { sha: last.to_id.slice("commit:".length), url: last.evidence } : null,
    files: touched.map((row) => row.to_id.slice("file:".length)).sort(),
    verify,
  };
}

/** The facts as a few lines for a prompt or a handoff; empty when nothing was recorded. */
export function factsText(facts: DeliveryFacts): string {
  const lines = [
    facts.pullRequest ? `Pull Request: #${facts.pullRequest.number}${facts.pullRequest.url ? ` ${facts.pullRequest.url}` : ""}` : "",
    facts.commit ? `Letzter Commit: ${facts.commit.sha.slice(0, 12)}` : "",
    facts.verify ? `Letzte Prüfung (code_verify): ${facts.verify.state}${facts.verify.commit ? ` auf ${facts.verify.commit.slice(0, 12)}` : facts.verify.ref ? ` auf ${facts.verify.ref}` : ""}${facts.verify.way ? `, Weg ${facts.verify.way}` : ""}` : "",
    facts.files.length ? `Geänderte Dateien (${facts.files.length}): ${facts.files.slice(0, FILES_SHOWN).join(", ")}${facts.files.length > FILES_SHOWN ? ", …" : ""}` : "",
  ].filter(Boolean);
  return lines.join("\n");
}
