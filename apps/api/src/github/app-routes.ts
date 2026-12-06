import type { Caller } from "../auth.ts";
import type { Env } from "../env.ts";
import { appConfigured, appJwt, appRequest, GithubAccessError } from "./app.ts";
import { appSummary, saveApp, type ManifestConversion } from "./app-store.ts";
import { readState, safeReturnUrl, signState } from "./connect.ts";
import { APP_PERMISSIONS, appManifest, missingPermissions } from "./manifest.ts";
import { userSignIn } from "./user-auth.ts";

/**
 * Registering the platform's GitHub App in one click (ADR 0046). The portal posts the manifest to GitHub; GitHub
 * registers the app and sends the browser back with a one-time code; the code becomes the app's credentials, which
 * are stored sealed. The signed, single-use state ties the return to the owner who started it.
 */
const STATE_TTL_SECONDS = 600;

function json(data: unknown, status = 200): Response {
  return new Response(JSON.stringify(data), { status, headers: { "content-type": "application/json; charset=utf-8", "cache-control": "no-store" } });
}

function back(target: string, params: Record<string, string>): Response {
  const url = new URL(target);
  for (const [key, value] of Object.entries(params)) url.searchParams.set(key, value);
  return new Response(null, { status: 302, headers: { location: url.toString(), "cache-control": "no-store" } });
}

/**
 * One picture of the GitHub connection (ADR 0046): the app and where it came from, every installation with the rights
 * it lacks against the manifest, and the user sign-in. A missing right shows here, not as a 403 in a sprint.
 */
export async function githubAppStatus(env: Env, tenantId: string) {
  const source = env.GITHUB_APP_SOURCE === "database" ? "database" : env.AGENT_GH_APP_ID ? "secrets" : "none";
  const [app, user] = await Promise.all([appSummary(env), userSignIn(env, tenantId)]);
  let installations: { id: number; account: string; selection: string; missing: string[]; reviewUrl: string }[] = [];
  let error: string | null = null;
  if (appConfigured(env)) {
    try {
      const rows = await appRequest<{ id: number; account: { login: string } | null; repository_selection: string; permissions: Record<string, string>; html_url?: string }[]>(
        "/app/installations?per_page=100",
        {},
        await appJwt(env),
      );
      installations = rows
        .filter((row) => row.account)
        .map((row) => ({
          id: row.id,
          account: row.account?.login ?? "",
          selection: row.repository_selection,
          missing: missingPermissions(row.permissions),
          // GitHub shows the request for new rights on the installation's settings page.
          reviewUrl: row.html_url ?? `https://github.com/settings/installations/${row.id}`,
        }));
    } catch (failure) {
      error = failure instanceof Error ? failure.message : "GitHub nicht erreichbar.";
    }
  }
  return {
    source,
    app: app ?? (env.AGENT_GH_APP_SLUG ? { slug: env.AGENT_GH_APP_SLUG } : null),
    required: APP_PERMISSIONS,
    installations,
    user,
    error,
    // The personal token only counts while no app came from the manifest (ADR 0046, transition).
    legacyToken: source !== "database" && Boolean(env.AGENT_GITHUB_TOKEN),
  };
}

/** POST /api/github/app/manifest: the form the portal sends to GitHub. Owner only. */
export async function handleGithubAppRoutes(request: Request, env: Env, caller: Caller, path: string, origin: string): Promise<Response | null> {
  if (path === "/api/github/app" && request.method === "GET") return json(await githubAppStatus(env, caller.tenantId));
  if (path !== "/api/github/app/manifest" || request.method !== "POST") return null;
  if (!caller.scopes.includes("github:write")) return json({ error: "Nur der Owner legt die GitHub App an." }, 403);
  const input = (await request.json().catch(() => ({}))) as { returnTo?: unknown; organization?: unknown; replace?: unknown };
  const returnTo = typeof input.returnTo === "string" ? safeReturnUrl(input.returnTo) : null;
  if (!returnTo) return json({ error: "Ungültige Rücksprung-Adresse." }, 400);
  if ((await appSummary(env)) && input.replace !== true) return json({ error: "Es gibt schon eine GitHub App. Zum Ersetzen replace: true senden." }, 409);
  const organization = typeof input.organization === "string" && /^[A-Za-z0-9-]{1,39}$/.test(input.organization) ? input.organization : null;
  const state = await signState(env, { t: caller.tenantId, r: returnTo, n: crypto.randomUUID(), e: Math.floor(Date.now() / 1000) + STATE_TTL_SECONDS });
  const base = organization ? `https://github.com/organizations/${organization}/settings/apps/new` : "https://github.com/settings/apps/new";
  return json({
    action: `${base}?state=${encodeURIComponent(state)}`,
    manifest: JSON.stringify(appManifest({ apiOrigin: origin, portalOrigin: new URL(returnTo).origin, stage: env.API_ENV || "production" })),
  });
}

/** GET /api/github/app/created: GitHub's return after registering the app. Public; the state is the proof. */
export async function completeAppRegistration(env: Env, url: URL, fetcher: typeof fetch = fetch): Promise<Response> {
  const payload = await readState(env, url.searchParams.get("state") ?? "");
  if (!payload) return json({ error: "Der Link ist abgelaufen oder ungültig. Bitte im Portal erneut „GitHub App anlegen“ wählen." }, 400);
  const marker = `github:app-state:${payload.n}`;
  if (await env.CONFIG.get(marker)) return back(payload.r, { error: "GitHub App nicht angelegt: der Link war schon benutzt." });
  await env.CONFIG.put(marker, "1", { expirationTtl: 3600 });
  const code = url.searchParams.get("code") ?? "";
  if (!/^[A-Za-z0-9_-]{1,100}$/.test(code)) return back(payload.r, { error: "GitHub App nicht angelegt: GitHub hat keinen Code geliefert." });
  try {
    const response = await fetcher(`https://api.github.com/app-manifests/${code}/conversions`, {
      method: "POST",
      headers: { accept: "application/vnd.github+json", "user-agent": "uguroezdamar-api", "x-github-api-version": "2022-11-28" },
    });
    if (!response.ok) throw new GithubAccessError(`GitHub antwortet mit ${response.status} beim Umtausch des Codes.`, 502);
    await saveApp(env, (await response.json()) as ManifestConversion, payload.t);
  } catch (error) {
    console.error("github app registration failed", error instanceof Error ? error.message : error);
    return back(payload.r, { error: `GitHub App nicht angelegt: ${error instanceof Error ? error.message.slice(0, 160) : "unbekannter Fehler"}` });
  }
  return back(payload.r, { notice: "GitHub App angelegt. Jetzt „Mit GitHub verbinden“ wählen, um sie zu installieren." });
}
