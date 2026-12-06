import type { Env } from "../env.ts";

/**
 * The previews of a ticket's open pull requests (ADR 0063): where its work can be seen before it is merged. Read by
 * the ticket's environments and by the note that the work waits for Ugur, so the result comes with its preview.
 */
export interface TaskPreview {
  projectId: string;
  app: string;
  url: string | null;
  state: string;
  sha: string | null;
  updatedAt: number;
  /** The preview shows the pull request's newest commit; false while a new push is not deployed yet. */
  current: boolean;
  pull: { number: number; title: string | null; url: string | null };
}

interface Row {
  project_id: string;
  app: string;
  url: string | null;
  state: string;
  sha: string | null;
  updated_at: number;
  pull_number: number;
  pull_title: string | null;
  pull_url: string | null;
  head_sha: string | null;
}

export async function previewsOfTask(env: Env, tenantId: string, taskId: string): Promise<TaskPreview[]> {
  // A pull request may be linked twice (Refs and Closes); DISTINCT keeps one preview per app and pull request.
  const { results } = await env.DB.prepare(
    `SELECT DISTINCT e.project_id, e.app, e.url, e.state, e.sha, e.updated_at, e.pull_number, pr.title AS pull_title, pr.url AS pull_url, pr.head_sha
       FROM work_links w
       JOIN pull_requests pr ON pr.tenant_id = w.tenant_id AND pr.project_id = w.project_id AND CAST(pr.number AS TEXT) = w.ref
       JOIN environments e ON e.tenant_id = pr.tenant_id AND e.project_id = pr.project_id AND e.stage = 'preview' AND e.pull_number = pr.number
      WHERE w.tenant_id = ? AND w.task_id = ? AND w.kind = 'pull_request' AND pr.state = 'open'
      ORDER BY e.pull_number DESC, e.app`,
  ).bind(tenantId, taskId).all<Row>();
  return results.map((row) => ({
    projectId: row.project_id,
    app: row.app,
    url: row.url,
    state: row.state,
    sha: row.sha,
    updatedAt: Number(row.updated_at),
    current: Boolean(row.sha && row.head_sha && row.sha === row.head_sha.toLowerCase()),
    pull: { number: Number(row.pull_number), title: row.pull_title, url: row.pull_url },
  }));
}

/** The previews as Markdown for a note in the chat: "Vorschau: [web · PR #26](https://…)". Empty without one. */
export function previewLine(previews: TaskPreview[]): string {
  const linked = previews.filter((preview) => preview.url && preview.state !== "failed");
  if (!linked.length) return "";
  const links = linked.map((preview) => `[${preview.app} · PR #${preview.pull.number}](${preview.url})${preview.current ? "" : " (älterer Stand, der neue folgt)"}`);
  return `Vorschau: ${links.join(", ")}`;
}
