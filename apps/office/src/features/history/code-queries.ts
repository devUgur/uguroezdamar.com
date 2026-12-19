import "server-only";

import { agentsApi } from "@/src/adapters/agents-api";
import { requireSession } from "@/src/adapters/session";
import { reason } from "@/src/adapters/viewer";
import { PROJECT_ID } from "@/src/lib/action";
import { isFolder, readmeOf } from "./tree";
import type { CodeBlob, CodeBranch, CodeHistory, CodeRepository, CodeTree, CodeView, Comparison, CompareView } from "./types";

/** What Git allows in a branch, tag or SHA, without "..": anything else in the URL is left out. */
const REF = /^(?!.*\.\.)[\w./@+-]{1,200}$/u;
const REPO = /^[\w.-]{1,100}\/[\w.-]{1,100}$/u;
const PATH = /^(?!.*(^|\/)\.\.(\/|$))[^\0]{1,1000}$/u;

export interface CodeParams {
  repo?: string;
  ref?: string;
  path?: string;
}

export function parseCodeParams(params: Record<string, string | undefined>): CodeParams {
  const path = params.path?.replace(/^\/+|\/+$/g, "");
  return {
    repo: params.repo && REPO.test(params.repo) ? params.repo : undefined,
    ref: params.ref && REF.test(params.ref) ? params.ref : undefined,
    path: path && PATH.test(path) ? path : undefined,
  };
}

const git = (projectId: string) => `/api/projects/${projectId}/git`;

async function frame(projectId: string, back: string, wanted: string | undefined) {
  const { email } = await requireSession(back);
  const [projects, { repositories }] = await Promise.all([
    agentsApi<{ id: string; name: string }[]>("/api/projects", email),
    agentsApi<{ repositories: CodeRepository[] }>(`${git(projectId)}/repos`, email),
  ]);
  const project = projects.find((entry) => entry.id === projectId);
  if (!project) return null;
  const repository = repositories.find((entry) => entry.repo.toLowerCase() === wanted?.toLowerCase()) ?? repositories.find((entry) => entry.primary) ?? repositories[0] ?? null;
  const branches = repository
    ? await agentsApi<{ branches: CodeBranch[] }>(`${git(projectId)}/branches?repo=${encodeURIComponent(repository.repo)}`, email).then(
        (answer) => answer.branches,
        () => [],
      )
    : [];
  return { email, project, repositories, repository, branches };
}

/** /settings/projects/[id]/code: the files of a branch or commit, one file with its history, or a folder. */
export async function getCode(projectId: string, params: CodeParams): Promise<CodeView | null> {
  if (!PROJECT_ID.test(projectId)) return null;
  const empty = { projectId, projectName: projectId, repositories: [], branches: [], location: { repo: "", ref: "", path: params.path ?? "" }, tree: null, blob: null, history: null };
  try {
    const known = await frame(projectId, `/settings/projects/${projectId}/code`, params.repo);
    if (!known) return null;
    const { email, project, repositories, repository, branches } = known;
    if (!repository) return { ...empty, projectName: project.name, repositories, error: null };
    const location = { repo: repository.repo, ref: params.ref ?? repository.defaultBranch, path: params.path ?? "" };
    const query = (more: Record<string, string>) => new URLSearchParams({ repo: location.repo, ref: location.ref, ...more }).toString();
    const tree = await agentsApi<CodeTree>(`${git(projectId)}/tree?${query({})}`, email);
    // Read at the tree's commit: file and history belong to the same state, even when the branch moves meanwhile.
    const at = (more: Record<string, string>) => new URLSearchParams({ repo: location.repo, ref: tree.sha, ...more }).toString();
    const folder = isFolder(tree.entries, location.path);
    const file = folder ? readmeOf(tree.entries, location.path) : location.path;
    const [blob, history] = await Promise.all([
      file ? agentsApi<CodeBlob>(`${git(projectId)}/blob?${at({ path: file })}`, email).catch(() => null) : Promise.resolve(null),
      !folder && location.path ? agentsApi<CodeHistory>(`${git(projectId)}/history?${query({ path: location.path })}`, email).catch(() => null) : Promise.resolve(null),
    ]);
    const missing = !folder && location.path && !blob ? `${location.path} gibt es in ${location.ref} nicht.` : null;
    return { projectId, projectName: project.name, repositories, branches, location, tree, blob, history, error: missing };
  } catch (error) {
    return { ...empty, error: reason(error) };
  }
}

/** /settings/projects/[id]/code/compare: the commits and changes between two branches or commits. */
export async function getComparison(projectId: string, params: { repo?: string; base?: string; head?: string }): Promise<CompareView | null> {
  if (!PROJECT_ID.test(projectId)) return null;
  const base = params.base && REF.test(params.base) ? params.base : "";
  const head = params.head && REF.test(params.head) ? params.head : "";
  const empty = { projectId, projectName: projectId, repositories: [], branches: [], repo: "", base, head, comparison: null };
  try {
    const known = await frame(projectId, `/settings/projects/${projectId}/code/compare`, params.repo && REPO.test(params.repo) ? params.repo : undefined);
    if (!known) return null;
    const { email, project, repositories, repository, branches } = known;
    const view = { ...empty, projectName: project.name, repositories, branches, repo: repository?.repo ?? "" };
    if (!repository) return { ...view, error: null };
    // Without a choice: the branch most work lands on against the default branch.
    const chosenBase = base || repository.defaultBranch;
    const chosenHead = head || (branches.some((branch) => branch.name === "dev") && chosenBase !== "dev" ? "dev" : chosenBase);
    const ready = { ...view, base: chosenBase, head: chosenHead };
    if (chosenBase === chosenHead) return { ...ready, error: null };
    const query = new URLSearchParams({ repo: repository.repo, base: chosenBase, head: chosenHead });
    try {
      return { ...ready, comparison: await agentsApi<Comparison>(`${git(projectId)}/compare?${query}`, email), error: null };
    } catch (error) {
      return { ...ready, error: reason(error) };
    }
  } catch (error) {
    return { ...empty, error: reason(error) };
  }
}
