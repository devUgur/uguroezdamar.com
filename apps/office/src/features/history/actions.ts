"use server";

import { revalidatePath } from "next/cache";
import { agentsApi } from "@/src/adapters/agents-api";
import { getCurrentSession } from "@/src/adapters/session";
import { ownerAction, reason } from "@/src/adapters/viewer";
import { field, PROJECT_ID, type ActionState } from "@/src/lib/action";
import { logQuery } from "./queries";
import type { CommitDetail, FileDiff, HistoryFilter, LogPage } from "./types";

const SHA = /^[0-9a-f]{40}$/;
const CURSOR = /^\d{1,12}:[0-9a-f]{40}$/;

type Answer<T> = T | { error: string };

/** Server Actions are public endpoints: each one checks the session and its input itself. */
async function read<T>(projectId: string, path: string): Promise<Answer<T>> {
  const session = await getCurrentSession();
  if (!session) return { error: "Nicht angemeldet. Bitte die Seite neu laden." };
  if (!PROJECT_ID.test(projectId)) return { error: "Ungültiges Projekt." };
  try {
    return await agentsApi<T>(`/api/projects/${projectId}/git${path}`, session.email);
  } catch (error) {
    return { error: reason(error) };
  }
}

/** The next page of the graph, after the cursor the last one gave. */
export async function loadMoreCommits(projectId: string, filter: HistoryFilter, before: string): Promise<Answer<LogPage>> {
  if (!CURSOR.test(before)) return { error: "Ungültige Position." };
  return read<LogPage>(projectId, `/log?${logQuery(filter, before)}`);
}

/** One commit with its tickets, pull requests and files (the files come from GitHub, cached per SHA). */
export async function loadCommit(projectId: string, sha: string): Promise<Answer<CommitDetail>> {
  if (!SHA.test(sha)) return { error: "Ungültiger Commit." };
  return read<CommitDetail>(projectId, `/commits/${sha}`);
}

/** The patch of one file of a commit. */
export async function loadDiff(projectId: string, sha: string, path: string): Promise<Answer<FileDiff>> {
  if (!SHA.test(sha) || !path || path.length > 1000) return { error: "Ungültige Datei." };
  return read<FileDiff>(projectId, `/commits/${sha}/diff?path=${encodeURIComponent(path)}`);
}

/** Reads the repository again: branch heads and the history GitHub has (owner only). */
export async function syncHistory(_: ActionState | null, form: FormData): Promise<ActionState> {
  return ownerAction("github:write", async ({ actor, scopes }) => {
    const projectId = field(form, "projectId");
    if (!PROJECT_ID.test(projectId)) throw new Error("Ungültiges Projekt.");
    const report = await agentsApi<{ commits: number; changed: number; error: string | null }>(`/api/projects/${projectId}/git/sync`, actor, { method: "POST", scopes });
    revalidatePath(`/settings/projects/${projectId}/history`);
    const text = `${report.commits} Commits eingelesen, ${report.changed} Branches geändert.`;
    return report.error ? `${text} GitHub meldet: ${report.error}` : text;
  });
}
