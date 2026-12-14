import type { Env } from "../env.ts";
import { type GithubStages, storedProfile } from "../environments/profile.ts";
import { WORK_BRANCH } from "../tools/github.ts";
import { VaultError } from "./crypto.ts";
import { deliver, type Target } from "./store.ts";

/**
 * The vault for the platform's own deploy workflow (ADR 0072, addendum to ADR 0065): a run of
 * `.github/workflows/project-deploy.yml` in a project's repository reads the variables of that project and of the
 * stage it deploys to. Its authority is the identity GitHub signs for the job (OIDC), not a secret kept in the
 * repository: nothing has to be copied to GitHub, and nothing there can leak or expire.
 *
 * What the signed claims must say:
 * - who signed and for whom: GitHub's issuer, this API as the audience, not expired;
 * - which workflow runs: the platform's deploy workflow at a release tag. A project's own workflow file cannot ask,
 *   unless the project delivers itself and its environment profile names that file (ADR 0079);
 * - which repository: one that belongs to an active project;
 * - which stage: decided here from the claims, never asked for. Production only from the default branch. The names
 *   of the GitHub environments are the platform's, or the ones the project's profile declares.
 */
const ISSUER = "https://token.actions.githubusercontent.com";
const JWKS_URL = `${ISSUER}/.well-known/jwks`;
const WORKFLOW = "/.github/workflows/project-deploy.yml@refs/tags/env-v";
const LEEWAY = 60;
const KEYS_FRESH_MS = 10 * 60_000;
const KEYS_RETRY_MS = 30_000;

export class WorkflowAuthError extends Error {
  constructor(
    message: string,
    readonly status = 401,
  ) {
    super(message);
  }
}

interface Claims {
  iss?: unknown;
  aud?: unknown;
  exp?: unknown;
  nbf?: unknown;
  repository?: unknown;
  ref?: unknown;
  event_name?: unknown;
  environment?: unknown;
  job_workflow_ref?: unknown;
  run_id?: unknown;
}

function bytesOf(part: string): Uint8Array<ArrayBuffer> {
  const binary = atob(part.replace(/-/g, "+").replace(/_/g, "/"));
  const bytes = new Uint8Array(new ArrayBuffer(binary.length));
  for (let index = 0; index < binary.length; index += 1) bytes[index] = binary.charCodeAt(index);
  return bytes;
}

function jsonOf(part: string): Record<string, unknown> | null {
  try {
    const value: unknown = JSON.parse(new TextDecoder().decode(bytesOf(part)));
    return value && typeof value === "object" && !Array.isArray(value) ? (value as Record<string, unknown>) : null;
  } catch {
    return null;
  }
}

/** GitHub's signing keys, kept in memory: they change rarely, and a key not seen yet is fetched once more. */
let keys: { at: number; byId: Map<string, CryptoKey> } | null = null;

/** For tests: start without GitHub's keys. */
export function forgetWorkflowKeys(): void {
  keys = null;
}

async function loadKeys(): Promise<Map<string, CryptoKey>> {
  const response = await fetch(JWKS_URL, { headers: { accept: "application/json" } });
  if (!response.ok) throw new WorkflowAuthError("GitHubs Schlüssel sind gerade nicht erreichbar; der Lauf kann es erneut versuchen.", 503);
  const body = (await response.json().catch(() => null)) as { keys?: (JsonWebKey & { kid?: string })[] } | null;
  const byId = new Map<string, CryptoKey>();
  for (const jwk of body?.keys ?? []) {
    if (!jwk.kid || jwk.kty !== "RSA") continue;
    byId.set(jwk.kid, await crypto.subtle.importKey("jwk", { kty: "RSA", n: jwk.n ?? "", e: jwk.e ?? "", alg: "RS256", ext: true }, { name: "RSASSA-PKCS1-v1_5", hash: "SHA-256" }, false, ["verify"]));
  }
  return byId;
}

async function keyOf(kid: string): Promise<CryptoKey | null> {
  const now = Date.now();
  const known = keys && now - keys.at < KEYS_FRESH_MS ? keys.byId.get(kid) : undefined;
  if (known) return known;
  if (keys && now - keys.at < KEYS_RETRY_MS) return keys.byId.get(kid) ?? null;
  keys = { at: now, byId: await loadKeys() };
  return keys.byId.get(kid) ?? null;
}

const INVALID = "Das Token von GitHub ist ungültig oder abgelaufen.";

async function verified(token: string, audience: string): Promise<Claims> {
  const parts = token.split(".");
  if (parts.length !== 3 || parts.some((part) => !/^[A-Za-z0-9_-]+$/.test(part))) throw new WorkflowAuthError(INVALID);
  const [head = "", body = "", signature = ""] = parts;
  const header = jsonOf(head);
  if (!header || header.alg !== "RS256" || typeof header.kid !== "string") throw new WorkflowAuthError(INVALID);
  const key = await keyOf(header.kid);
  if (!key) throw new WorkflowAuthError(INVALID);
  const valid = await crypto.subtle.verify("RSASSA-PKCS1-v1_5", key, bytesOf(signature), new TextEncoder().encode(`${head}.${body}`));
  const claims = valid ? (jsonOf(body) as Claims | null) : null;
  if (!claims) throw new WorkflowAuthError(INVALID);
  const now = Math.floor(Date.now() / 1000);
  const audiences = Array.isArray(claims.aud) ? claims.aud : [claims.aud];
  if (claims.iss !== ISSUER || !audiences.includes(audience)) throw new WorkflowAuthError(INVALID);
  if (typeof claims.exp !== "number" || claims.exp <= now - LEEWAY) throw new WorkflowAuthError(INVALID);
  if (typeof claims.nbf === "number" && claims.nbf > now + LEEWAY) throw new WorkflowAuthError(INVALID);
  return claims;
}

const branchOf = (claims: Claims): string | null => {
  const ref = typeof claims.ref === "string" ? claims.ref : "";
  return ref.startsWith("refs/heads/") ? ref.slice("refs/heads/".length) : null;
};

/**
 * The stage a run deploys to, read from what GitHub signed; null when the run belongs to none. `declared` is the
 * project's own mapping (ADR 0079): where there is one, its names are the rule and the platform's endings are not.
 * Either way production comes from the default branch alone, and dev never from it.
 */
function stageOf(claims: Claims, defaultBranch: string, declared: GithubStages | null, own: boolean): Target | null {
  // A pull request gets the preview's variables whatever else it says; forks get no token from GitHub at all.
  // A project's own workflow gets none for it: a pull request can change that file.
  if (claims.event_name === "pull_request") return own ? null : "preview";
  if (claims.event_name !== "push" && claims.event_name !== "workflow_dispatch") return null;
  const branch = branchOf(claims);
  const environment = typeof claims.environment === "string" ? claims.environment : "";
  if (!environment) return null;
  const production = declared ? environment.toLowerCase() === declared.production?.environment.toLowerCase() : environment.endsWith("-production");
  const development = declared ? environment.toLowerCase() === declared.development?.environment.toLowerCase() : environment.endsWith("-dev");
  if (production) return branch === defaultBranch ? "production" : null;
  if (development) return branch === (declared?.development?.branch ?? WORK_BRANCH) && branch !== defaultBranch ? "development" : null;
  return null;
}

export interface WorkflowGrant {
  tenantId: string;
  projectId: string;
  stage: Target;
  actor: string;
}

/** What a run of the deploy workflow may read: one project, one stage. Throws with the reason it may not. */
export async function workflowGrant(env: Env, token: string, audience: string): Promise<WorkflowGrant> {
  if (!env.DEFAULT_REPO) throw new WorkflowAuthError("Die Plattform kennt ihr eigenes Repository nicht (DEFAULT_REPO).", 503);
  const claims = await verified(token, audience);
  const workflow = typeof claims.job_workflow_ref === "string" ? claims.job_workflow_ref.toLowerCase() : "";
  const expected = `${env.DEFAULT_REPO.toLowerCase()}${WORKFLOW}`;
  const platform = workflow.startsWith(expected) && /^\d+$/.test(workflow.slice(expected.length));
  const repository = typeof claims.repository === "string" ? claims.repository.toLowerCase() : "";
  const { results } = await env.DB.prepare(
    `/* tenant:platform */ SELECT repository.tenant_id AS tenantId, repository.project_id AS projectId, repository.default_branch AS defaultBranch
       FROM project_repositories repository JOIN projects project ON project.id = repository.project_id AND project.tenant_id = repository.tenant_id
      WHERE lower(repository.repo) = ? AND repository.status = 'active' AND project.status = 'active' LIMIT 2`,
  )
    .bind(repository)
    .all<{ tenantId: string; projectId: string; defaultBranch: string }>();
  // A repository two tenants claim is nobody's here: the claim names a repository, not a tenant.
  const [project] = results;
  const known = Boolean(repository) && results.length === 1 && project !== undefined;
  // The project's own mapping, from the profile in its primary repository (ADR 0079).
  const manifest = known ? await env.DB.prepare("SELECT environment FROM project_manifests WHERE tenant_id = ? AND project_id = ?").bind(project.tenantId, project.projectId).first<{ environment: string | null }>() : null;
  const declared = storedProfile(manifest?.environment ?? null).github ?? null;
  // A project that delivers itself names the one workflow file that may read. GitHub signs the file and the ref it
  // was taken from: it must be this repository's file at the very branch the run is on.
  const ref = typeof claims.ref === "string" ? claims.ref.toLowerCase() : "";
  const own = !platform && Boolean(declared?.workflow) && ref.startsWith("refs/heads/") && workflow === `${repository}/${declared?.workflow?.toLowerCase()}@${ref}`;
  if (!platform && !own) throw new WorkflowAuthError("Nur der Deploy-Ablauf der Plattform an einem freigegebenen Stand (env-v…) liest Variablen aus dem Tresor, oder der Workflow, den das Umgebungsprofil des Projekts nennt.", 403);
  if (!known || !project) throw new WorkflowAuthError("Dieses Repository gehört zu keinem aktiven Projekt der Plattform.", 403);
  const stage = stageOf(claims, project.defaultBranch, declared, own);
  if (!stage) {
    throw new WorkflowAuthError(
      declared
        ? "Dieser Lauf gehört zu keiner Stufe: Das Umgebungsprofil des Projekts nennt die GitHub-Umgebungen; Produktion liest nur der Standard-Branch, Dev nur sein Branch."
        : "Dieser Lauf gehört zu keiner Stufe: Produktion liest nur der Standard-Branch, Dev nur der Branch dev, Vorschau nur ein Pull Request.",
      403,
    );
  }
  const run = typeof claims.run_id === "string" || typeof claims.run_id === "number" ? `#${claims.run_id}` : "";
  return { tenantId: project.tenantId, projectId: project.projectId, stage, actor: `workflow:${repository}${run}`.slice(0, 120) };
}

function json(data: unknown, status = 200): Response {
  return new Response(JSON.stringify(data), { status, headers: { "content-type": "application/json; charset=utf-8", "cache-control": "no-store" } });
}

/**
 * GET /api/variables/workflow: the variables of the run's project and stage. `plain` names the ones that are
 * configuration, so the workflow masks the others in its log.
 */
export async function handleVariablesWorkflow(request: Request, env: Env): Promise<Response> {
  if (request.method !== "GET") return json({ error: "Nur GET." }, 405);
  const header = request.headers.get("authorization");
  const token = header?.startsWith("Bearer ") ? header.slice(7).trim() : "";
  if (!token) return json({ error: INVALID }, 401);
  try {
    const grant = await workflowGrant(env, token, new URL(request.url).origin);
    const delivered = await deliver(env, grant.tenantId, grant.projectId, grant.stage, grant.actor);
    return json({
      project: grant.projectId,
      stage: grant.stage,
      variables: Object.fromEntries(delivered.map((entry) => [entry.name, entry.value])),
      plain: delivered.filter((entry) => entry.plain).map((entry) => entry.name),
    });
  } catch (error) {
    if (error instanceof WorkflowAuthError || error instanceof VaultError) return json({ error: error.message }, error.status);
    throw error;
  }
}
