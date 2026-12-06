/**
 * What one run of the platform's deploy workflow does (ADR 0063, E4): the stage from the event, and the apps of
 * `.github/platform.json` it touches. Pure, so the rules are tested without GitHub; `main.mjs` does the reading.
 *
 * - push to the production branch → production, push to the dev branch → dev, other branches → nothing;
 * - pull request opened, reopened or pushed → preview `pr-<n>`, closed → teardown of that preview;
 *   pull requests from forks get nothing: they would run without the project's secrets, or with them for strangers.
 */

/** Targets this workflow deploys. Vercel and others report their own deployments and are only observed. */
export const DEPLOYED_TARGETS = ["cloudflare-workers"];

const ID = /^[a-z][a-z0-9-]{0,29}$/;
const PATH = /^(?!\/)(?!.*(^|\/)\.\.(\/|$))[A-Za-z0-9._/-]{1,200}$/;
const HEALTH = /^\/[A-Za-z0-9._~/-]{0,200}$/;

/**
 * @typedef {{ id: string, path: string, health: string | null, url: string | null }} PlannedApp
 * @typedef {{ stage: "production" | "dev" | "preview" | "teardown" | "none", pr: number | null, reason: string, apps: PlannedApp[] }} Plan
 */

/** @returns {{ stage: Plan["stage"], pr: number | null, reason: string }} */
export function stageOf({ eventName, event, refName, productionBranch, devBranch }) {
  if (eventName === "push" || eventName === "workflow_dispatch") {
    if (refName === productionBranch) return { stage: "production", pr: null, reason: `${eventName} auf ${refName}` };
    if (refName === devBranch) return { stage: "dev", pr: null, reason: `${eventName} auf ${refName}` };
    return { stage: "none", pr: null, reason: `${refName} ist weder ${productionBranch} noch ${devBranch}` };
  }
  if (eventName === "pull_request") {
    const pull = event?.pull_request;
    const pr = Number(pull?.number) || null;
    if (!pr) return { stage: "none", pr: null, reason: "Pull Request ohne Nummer" };
    if (pull?.head?.repo?.full_name !== pull?.base?.repo?.full_name) return { stage: "none", pr, reason: "Pull Request aus einem Fork" };
    if (event.action === "closed") return { stage: "teardown", pr, reason: `PR #${pr} geschlossen` };
    if (["opened", "reopened", "synchronize"].includes(event.action)) return { stage: "preview", pr, reason: `PR #${pr} ${event.action}` };
    return { stage: "none", pr, reason: `PR-Ereignis ${event.action} löst nichts aus` };
  }
  return { stage: "none", pr: null, reason: `Ereignis ${eventName} löst nichts aus` };
}

/** The deployable apps of the manifest, or why it cannot be used. */
export function appsOf(text) {
  let manifest;
  try {
    manifest = JSON.parse(text);
  } catch {
    return { error: ".github/platform.json ist kein gültiges JSON" };
  }
  if (!Array.isArray(manifest?.apps)) return { error: ".github/platform.json braucht apps" };
  const apps = [];
  // Every app's directory, the observed ones too: a change there concerns that app only, not the others.
  const paths = manifest.apps.flatMap((app) => (typeof app?.path === "string" && PATH.test(app.path) ? [app.path.replace(/\/+$/, "")] : []));
  for (const [index, app] of manifest.apps.entries()) {
    if (!DEPLOYED_TARGETS.includes(app?.target)) continue;
    if (typeof app.id !== "string" || !ID.test(app.id)) return { error: `apps[${index}].id ist ungültig` };
    if (app.path !== undefined && (typeof app.path !== "string" || !PATH.test(app.path))) return { error: `apps[${index}].path ist ungültig` };
    if (app.health !== undefined && (typeof app.health !== "string" || !HEALTH.test(app.health))) return { error: `apps[${index}].health ist ungültig` };
    apps.push({
      id: app.id,
      path: (app.path ?? ".").replace(/\/+$/, "") || ".",
      health: app.health ?? null,
      preview: app.preview === true,
      production: httpsOrNull(app.production?.url ?? (app.production?.domain ? `https://${app.production.domain}` : null)),
      dev: httpsOrNull(app.dev?.url),
    });
  }
  return { apps, paths };
}

function httpsOrNull(value) {
  if (typeof value !== "string") return null;
  try {
    const url = new URL(value);
    return url.protocol === "https:" && !url.username && !url.password ? url.toString().replace(/\/$/, "") : null;
  } catch {
    return null;
  }
}

const under = (file, path) => path === "." || file === path || file.startsWith(`${path}/`);

/**
 * Whether a change concerns an app: a file under its path, or a file under no app's path at all (the root, shared
 * packages, the lockfile). Unknown changes (null) concern every app.
 */
export function touches(app, changed, allPaths) {
  if (changed === null) return true;
  return changed.some((file) => under(file, app.path) || !allPaths.some((path) => path !== "." && under(file, path)));
}

/** @returns {Plan} */
export function plan({ eventName, event, refName, productionBranch = "main", devBranch = "dev", manifest, changed }) {
  const { stage, pr, reason } = stageOf({ eventName, event, refName, productionBranch, devBranch });
  if (stage === "none") return { stage, pr, reason, apps: [] };
  if (manifest === null) return { stage: "none", pr, reason: ".github/platform.json fehlt", apps: [] };
  const parsed = appsOf(manifest);
  if ("error" in parsed) throw new Error(parsed.error);
  const paths = [...parsed.paths, ...parsed.apps.map((app) => app.path)];
  const chosen = parsed.apps.filter((app) => {
    if (stage === "preview" || stage === "teardown") {
      if (!app.preview) return false;
      return stage === "teardown" || touches(app, changed, paths);
    }
    return touches(app, changed, paths);
  });
  const apps = chosen.map((app) => ({ id: app.id, path: app.path, health: app.health, url: stage === "production" ? app.production : stage === "dev" ? app.dev : null }));
  return { stage: apps.length ? stage : "none", pr, reason: apps.length ? reason : `${reason}; keine App betroffen`, apps };
}
