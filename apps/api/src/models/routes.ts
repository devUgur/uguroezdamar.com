import { AGENTS } from "../agents/registry.ts";
import type { Caller } from "../auth.ts";
import type { Env } from "../env.ts";
import { DEFAULT_MODEL_CONFIG } from "./config.ts";
import {
  clearModelDefault,
  CredentialError,
  deleteCredential,
  keyStoreConfigured,
  listCredentials,
  saveCredential,
  setFreeTier,
  setModelDefault,
  type CredentialInput,
} from "./credentials.ts";
import { coderCatalog, isCoderDefault, setCoderModel } from "../nodes/coder-models.ts";
import { resetModelStats } from "./health.ts";
import { loadRoutingPolicy, saveRoutingPolicy, validatePolicy, type PolicyInput } from "./policy.ts";
import { ModelRouter } from "./router.ts";
import { verifyProvider } from "./verify.ts";

/** Changing keys or model choices needs this scope; the portal grants it only to the owner (ADR 0033). */
export const PROVIDERS_WRITE = "providers:write";
const PROVIDER_ID = "([a-z0-9-]{1,40})";
const ALIAS = "([a-z0-9-]{1,40})";

function json(data: unknown, status = 200): Response {
  return new Response(JSON.stringify(data), { status, headers: { "content-type": "application/json; charset=utf-8", "cache-control": "no-store" } });
}

async function body<T>(request: Request): Promise<Partial<T>> {
  try {
    return (await request.json()) as Partial<T>;
  } catch {
    return {};
  }
}

const CODER_REFUSALS = {
  unknown_coder: "Unbekanntes Coding-CLI.",
  unknown_tier: "Unbekannte Klasse.",
  no_choice: "Dieses CLI nutzt sein Standardmodell; hier gibt es nichts zu wählen.",
  unknown_model: "Dieses Modell bietet das CLI nicht an.",
} as const;

/** Model catalog, provider keys (never their values) and the tenant's model choices. */
export async function handleModels(request: Request, env: Env, caller: Caller, path: string): Promise<Response | null> {
  const method = request.method;

  if (path === "/api/models" && method === "GET") {
    const [router, coders] = await Promise.all([ModelRouter.load(env, caller.tenantId), coderCatalog(env, caller.tenantId)]);
    const catalog = router.catalog();
    return json({
      ...catalog,
      // A coding CLI's choice is a default of its own kind; the roles' list leaves it out.
      defaults: catalog.defaults.filter((entry) => !isCoderDefault(entry)),
      coders,
      agentAliases: Object.fromEntries(Object.values(AGENTS).map((agent) => [agent.id, agent.modelAlias])),
      keyStore: keyStoreConfigured(env),
    });
  }

  if (path === "/api/models/health" && method === "GET") {
    const router = await ModelRouter.load(env, caller.tenantId);
    return json({ routing: router.policy, health: router.health(), preview: router.preview() });
  }

  if (path === "/api/providers/accounts" && method === "GET") {
    const router = await ModelRouter.load(env, caller.tenantId);
    return json(await router.accounts());
  }

  if (path === "/api/providers/credentials" && method === "GET") {
    return json({ keyStore: keyStoreConfigured(env), credentials: await listCredentials(env, caller.tenantId) });
  }

  const keyMatch = path.match(new RegExp(`^/api/providers/${PROVIDER_ID}/key$`));
  const verifyMatch = path.match(new RegExp(`^/api/providers/${PROVIDER_ID}/verify$`));
  const freeTierMatch = path.match(new RegExp(`^/api/providers/${PROVIDER_ID}/free-tier$`));
  const defaultMatch = path.match(new RegExp(`^/api/models/defaults/${ALIAS}$`));
  const coderMatch = path.match(/^\/api\/models\/coders\/([a-z]{1,20})\/([a-z]{1,20})$/);
  const routingMatch = path === "/api/models/routing";
  const healthReset = path === "/api/models/health/reset";
  if (!keyMatch && !verifyMatch && !freeTierMatch && !defaultMatch && !coderMatch && !routingMatch && !healthReset) return null;
  if (routingMatch && method === "GET") return json(await loadRoutingPolicy(env, caller.tenantId));
  if (!caller.scopes.includes(PROVIDERS_WRITE)) return json({ error: "Nur der Owner darf Modellschlüssel und Modellwahl ändern." }, 403);

  try {
    if (keyMatch && method === "PUT") {
      const providerId = keyMatch[1] ?? "";
      const stored = await saveCredential(env, caller.tenantId, caller.actor, providerId, (await body<CredentialInput>(request)) as CredentialInput);
      // A new key starts with a clean record: what the old one ran into (refusals, rate limits) says nothing about it.
      await resetModelStats(env, caller.tenantId, providerId).catch(() => undefined);
      // Test right away: a wrong key shows up in the portal, not in the middle of an agent run.
      const verification = await verifyProvider(env, caller.tenantId, providerId);
      return json({ credential: { ...stored, ...verification } }, 200);
    }
    if (keyMatch && method === "DELETE") {
      return (await deleteCredential(env, caller.tenantId, keyMatch[1] ?? "")) ? json({ ok: true }) : json({ error: "Kein Schlüssel hinterlegt." }, 404);
    }
    if (verifyMatch && method === "POST") {
      return json(await verifyProvider(env, caller.tenantId, verifyMatch[1] ?? ""));
    }
    if (freeTierMatch && method === "PUT") {
      const input = await body<{ freeTier: boolean | null }>(request);
      const value = input.freeTier === true ? true : input.freeTier === false ? false : null;
      return (await setFreeTier(env, caller.tenantId, freeTierMatch[1] ?? "", value)) ? json({ ok: true, freeTier: value }) : json({ error: "Kein Schlüssel hinterlegt." }, 404);
    }
    if (routingMatch && method === "PUT") {
      const next = validatePolicy(await loadRoutingPolicy(env, caller.tenantId), (await body<PolicyInput>(request)) as PolicyInput);
      if (typeof next === "string") return json({ error: next }, 400);
      await saveRoutingPolicy(env, caller.tenantId, caller.actor, next);
      return json(await loadRoutingPolicy(env, caller.tenantId));
    }
    if (healthReset && method === "POST") {
      await resetModelStats(env, caller.tenantId);
      return json({ ok: true });
    }
    if (defaultMatch && method === "PUT") {
      const alias = defaultMatch[1] ?? "";
      if (!DEFAULT_MODEL_CONFIG.aliases[alias]) return json({ error: "Unbekannte Rolle." }, 400);
      const input = await body<{ provider: string; model: string }>(request);
      const router = await ModelRouter.load(env, caller.tenantId);
      const choice = { provider: String(input.provider ?? ""), model: String(input.model ?? "") };
      if (!router.offers(choice)) return json({ error: "Dieses Modell bietet der Anbieter nicht an." }, 400);
      await setModelDefault(env, caller.tenantId, caller.actor, { alias, ...choice });
      return json({ ok: true });
    }
    if (coderMatch && (method === "PUT" || method === "DELETE")) {
      const model = method === "PUT" ? String((await body<{ model: string }>(request)).model ?? "") : null;
      const refused = await setCoderModel(env, caller.tenantId, caller.actor, { coder: coderMatch[1], tier: coderMatch[2], model });
      if (refused) return json({ error: CODER_REFUSALS[refused] }, 400);
      return json({ ok: true });
    }
    if (defaultMatch && method === "DELETE") {
      await clearModelDefault(env, caller.tenantId, defaultMatch[1] ?? "");
      return json({ ok: true });
    }
  } catch (error) {
    if (error instanceof CredentialError) return json({ error: error.message }, error.status);
    throw error;
  }
  return json({ error: "Methode nicht erlaubt" }, 405);
}
