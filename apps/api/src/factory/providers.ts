import type { Env } from "../env.ts";
import { GithubAccessError } from "../github/app.ts";
import { githubToken, personalToken } from "../github/credentials.ts";
import { tenantInstallations } from "../github/tenants.ts";
import type { StarterFile } from "./blueprints.ts";

/**
 * What the factory asks of the providers (ADR 0072), and nothing else: at GitHub a repository is created, filled once
 * and archived; at Cloudflare a Worker is deleted. Every call is repeatable: asked twice, it finds what the first
 * call left and says so. No model takes part, and no answer of a provider reaches a log with a value in it.
 *
 * Creating and archiving a repository goes through Ugur's own access (github/credentials.ts, personalToken): a GitHub
 * App may not create repositories in a personal account. So the factory is the owner's, like the tool before it.
 */
export class FactoryError extends Error {
  constructor(message: string, readonly status = 502) {
    super(message);
  }
}

const GITHUB = "https://api.github.com";
const CLOUDFLARE = "https://api.cloudflare.com/client/v4";

interface Answer<T> {
  ok: boolean;
  status: number;
  body: T;
}

async function github<T>(token: string, path: string, init: RequestInit = {}): Promise<Answer<T>> {
  const response = await fetch(`${GITHUB}${path}`, {
    ...init,
    headers: { accept: "application/vnd.github+json", authorization: `Bearer ${token}`, "user-agent": "uguroezdamar-api", "x-github-api-version": "2022-11-28", ...(init.body ? { "content-type": "application/json" } : {}) },
  });
  return { ok: response.ok, status: response.status, body: (await response.json().catch(() => ({}))) as T };
}

const post = (body: unknown, method = "POST"): RequestInit => ({ method, body: JSON.stringify(body) });

/** GitHub's own words for a refusal; they name the rule that was broken and carry no secret. */
function refusal(what: string, answer: Answer<{ message?: string }>): FactoryError {
  const said = typeof answer.body?.message === "string" ? `: ${answer.body.message.slice(0, 200)}` : "";
  if (answer.status === 401) return new FactoryError(`${what}: GitHub nimmt den Zugang nicht an (401). Den persönlichen Zugang der Plattform erneuern.`, 502);
  if (answer.status === 403 || answer.status === 404) return new FactoryError(`${what}: Dem Zugang fehlt das Recht dafür (${answer.status})${said}`, 403);
  return new FactoryError(`${what}: GitHub antwortet ${answer.status}${said}`, answer.status === 422 ? 409 : 502);
}

function ownToken(env: Env, tenantId: string): string {
  try {
    return personalToken(env, tenantId);
  } catch (error) {
    if (error instanceof GithubAccessError) throw new FactoryError(error.message, error.status);
    throw error;
  }
}

/** The account new repositories are created in: the one the owner's access belongs to. */
export async function githubAccount(env: Env, tenantId: string): Promise<string> {
  const user = await github<{ login?: string; message?: string }>(ownToken(env, tenantId), "/user");
  if (!user.ok || !user.body.login) throw refusal("Konto lesen", user);
  return user.body.login;
}

export interface RepoFacts {
  id: number;
  fullName: string;
  url: string;
  private: boolean;
  archived: boolean;
  defaultBranch: string;
}

interface RawRepo {
  id: number;
  full_name: string;
  html_url: string;
  private: boolean;
  archived?: boolean;
  default_branch?: string;
  message?: string;
}

const asRepo = (raw: RawRepo): RepoFacts => ({ id: raw.id, fullName: raw.full_name, url: raw.html_url, private: raw.private, archived: Boolean(raw.archived), defaultBranch: raw.default_branch || "main" });

/** The repository as GitHub has it, or null when there is none of that name. */
export async function findRepository(env: Env, tenantId: string, fullName: string): Promise<RepoFacts | null> {
  const found = await github<RawRepo>(ownToken(env, tenantId), `/repos/${fullName}`);
  if (found.status === 404) return null;
  if (!found.ok) throw refusal(`Repository ${fullName} lesen`, found);
  return asRepo(found.body);
}

/**
 * Whether the platform's deploy workflow is published under this tag. A project that calls a tag that is not there
 * gets no run at all: GitHub refuses the caller, no deployment is reported, and the factory would wait for a dev
 * address that never comes.
 */
export async function workflowPublished(env: Env, tenantId: string, platformRepo: string, tag: string): Promise<boolean> {
  const found = await github<{ message?: string }>(ownToken(env, tenantId), `/repos/${platformRepo}/git/ref/tags/${tag}`);
  if (found.status === 404) return false;
  if (!found.ok) throw refusal(`Tag ${tag} in ${platformRepo} lesen`, found);
  return true;
}

/** Creates the repository with a first commit, or returns the one this run already made. */
export async function createRepository(env: Env, tenantId: string, input: { owner: string; name: string; description: string; private: boolean }): Promise<RepoFacts> {
  const existing = await findRepository(env, tenantId, `${input.owner}/${input.name}`);
  if (existing) return existing;
  const created = await github<RawRepo>(ownToken(env, tenantId), "/user/repos", post({ name: input.name, description: input.description.slice(0, 300), private: input.private, auto_init: true }));
  if (!created.ok || !created.body.full_name) throw refusal(`Repository ${input.name} anlegen`, created);
  return asRepo(created.body);
}

const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));
/** How long the one retry for a repository's first commit waits; a test sets it to nothing. */
export const timing = { retryMs: 1500 };

/**
 * The starter as one commit on a new branch that starts at `from`. A branch that exists was made by an earlier
 * attempt of this run: it is left as it is. The default branch gets no workflow this way, so nothing deploys to
 * production before a pull request brings it there.
 */
export async function commitStarter(env: Env, tenantId: string, repo: string, input: { branch: string; from: string; message: string; files: StarterFile[] }): Promise<{ sha: string; created: boolean }> {
  const token = ownToken(env, tenantId);
  const existing = await github<{ object?: { sha: string } }>(token, `/repos/${repo}/git/ref/heads/${input.branch}`);
  if (existing.ok && existing.body.object?.sha) return { sha: existing.body.object.sha, created: false };
  // GitHub writes the first commit of a new repository a moment after it answers; one short wait covers that.
  let base = await github<{ object?: { sha: string }; message?: string }>(token, `/repos/${repo}/git/ref/heads/${input.from}`);
  if (!base.ok) {
    await wait(timing.retryMs);
    base = await github(token, `/repos/${repo}/git/ref/heads/${input.from}`);
  }
  const head = base.body.object?.sha;
  if (!base.ok || !head) throw new FactoryError(`Der Branch ${input.from} von ${repo} ist noch nicht da. Den Lauf in einer Minute fortsetzen.`, 503);
  const commit = await github<{ tree?: { sha: string }; message?: string }>(token, `/repos/${repo}/git/commits/${head}`);
  if (!commit.ok || !commit.body.tree?.sha) throw refusal("Stand des Repositorys lesen", commit);
  const tree = await github<{ sha?: string; message?: string }>(token, `/repos/${repo}/git/trees`, post({ base_tree: commit.body.tree.sha, tree: input.files.map((file) => ({ path: file.path, mode: "100644", type: "blob", content: file.content })) }));
  if (!tree.ok || !tree.body.sha) throw refusal("Startdateien schreiben", tree);
  const made = await github<{ sha?: string; message?: string }>(token, `/repos/${repo}/git/commits`, post({ message: input.message, tree: tree.body.sha, parents: [head] }));
  if (!made.ok || !made.body.sha) throw refusal("Startdateien committen", made);
  const ref = await github<{ message?: string }>(token, `/repos/${repo}/git/refs`, post({ ref: `refs/heads/${input.branch}`, sha: made.body.sha }));
  // A workflow file needs the right to write workflows; GitHub says so here, in its own words.
  if (!ref.ok) throw refusal(`Branch ${input.branch} anlegen`, ref);
  return { sha: made.body.sha, created: true };
}

/** Archives the repository: read-only at GitHub, nothing lost, and undone with one click there. */
export async function archiveRepository(env: Env, tenantId: string, fullName: string): Promise<"archived" | "gone"> {
  const token = ownToken(env, tenantId);
  const found = await github<RawRepo>(token, `/repos/${fullName}`);
  if (found.status === 404) return "gone";
  if (!found.ok) throw refusal(`Repository ${fullName} lesen`, found);
  if (found.body.archived) return "archived";
  const archived = await github<RawRepo>(token, `/repos/${fullName}`, post({ archived: true }, "PATCH"));
  if (!archived.ok) throw refusal(`Repository ${fullName} archivieren`, archived);
  return "archived";
}

/**
 * Whether the team reaches the repository: the access its tools use (the GitHub App where one is connected) must see
 * it, or no agent can read it and no webhook arrives. An App installed for selected repositories does not see a new
 * one; then the owner's access adds it, where GitHub lets it.
 */
export async function teamSees(env: Env, tenantId: string, repo: RepoFacts): Promise<{ sees: boolean; hint: string | null }> {
  const owner = repo.fullName.split("/")[0] ?? "";
  const look = async (): Promise<boolean> => {
    try {
      return (await github(await githubToken(env, tenantId, owner), `/repos/${repo.fullName}`)).ok;
    } catch (error) {
      if (error instanceof GithubAccessError) return false;
      throw error;
    }
  };
  if (await look()) return { sees: true, hint: null };
  const installation = (await tenantInstallations(env, tenantId)).find((entry) => entry.account.toLowerCase() === owner.toLowerCase());
  if (!installation) return { sees: false, hint: `Für das Konto ${owner} ist keine GitHub App verbunden: unter Verbindungen verbinden, dann den Lauf fortsetzen.` };
  const added = await github(ownToken(env, tenantId), `/user/installations/${installation.installationId}/repositories/${repo.id}`, { method: "PUT" });
  if (added.ok && (await look())) return { sees: true, hint: null };
  return { sees: false, hint: `Die GitHub App sieht ${repo.fullName} nicht: unter https://github.com/settings/installations/${installation.installationId} das Repository hinzufügen (oder „Alle Repositories“ wählen), dann den Lauf fortsetzen.` };
}

/** Deletes a Worker with everything under it (its previews too). "gone" when there was none. */
export async function deleteWorker(access: { token: string; accountId: string }, name: string): Promise<"removed" | "gone"> {
  const response = await fetch(`${CLOUDFLARE}/accounts/${encodeURIComponent(access.accountId)}/workers/scripts/${encodeURIComponent(name)}?force=true`, {
    method: "DELETE",
    headers: { authorization: `Bearer ${access.token}` },
  });
  if (response.ok) return "removed";
  if (response.status === 404) return "gone";
  const body = (await response.json().catch(() => ({}))) as { errors?: { code?: number; message?: string }[] };
  // Cloudflare answers a Worker that does not exist with 404 or with its code 10007 under another status.
  if (body.errors?.some((entry) => entry.code === 10007)) return "gone";
  const said = (body.errors ?? []).map((entry) => `${entry.code ?? ""} ${entry.message ?? ""}`.trim()).join("; ").slice(0, 200);
  throw new FactoryError(`Worker ${name} löschen: Cloudflare antwortet ${response.status}${said ? ` (${said})` : ""}`, response.status === 401 || response.status === 403 ? 403 : 502);
}
