/**
 * `.github/platform.json`: what a project wants delivered (ADR 0063, E1). Apps with their kind and target, and per
 * stage a URL or a domain. Only names and references, never a value: `account` names an account of the platform's
 * catalogue, not a token. The same rules exist twice, as the check below and as the JSON Schema the API serves at
 * /schemas/platform.json for editors; a test keeps the two together.
 */
import { checkEnvironment, ENVIRONMENT_SCHEMA, type EnvironmentProfile, PROJECT_KEY } from "./profile.ts";

export const MANIFEST_PATH = ".github/platform.json";
export const MANIFEST_SCHEMA_URL = "https://api.uguroezdamar.com/schemas/platform.json";

export const APP_KINDS = ["web", "api", "static", "worker", "mobile", "cli", "library"] as const;
export const APP_TARGETS = ["cloudflare-workers", "cloudflare-pages", "vercel", "expo", "github-release", "npm", "container"] as const;
export type AppKind = (typeof APP_KINDS)[number];
export type AppTarget = (typeof APP_TARGETS)[number];

export interface ManifestApp {
  id: string;
  path: string | null;
  kind: AppKind;
  target: AppTarget;
  productionUrl: string | null;
  devUrl: string | null;
  account: string | null;
  vercelProject: string | null;
  preview: boolean;
  health: string | null;
}

const MAX_APPS = 20;
const MAX_BYTES = 64 * 1024;
const ID = /^[a-z][a-z0-9-]{0,29}$/;
const HOST = /^(?=.{1,253}$)([a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,63}$/;
const PATH = /^(?!\/)(?!.*(^|\/)\.\.(\/|$))[A-Za-z0-9._/-]{1,200}$/;
const HEALTH = /^\/[A-Za-z0-9._~/-]{0,200}$/;
const VERCEL = /^[a-z0-9][a-z0-9._-]{0,99}$/;

type Json = Record<string, unknown>;
const isObject = (value: unknown): value is Json => typeof value === "object" && value !== null && !Array.isArray(value);
const oneOf = (list: readonly string[]) => list.join(" | ");

/** An https URL without credentials, as stored and linked; null when it is none. */
function httpsUrl(value: unknown): string | null {
  if (typeof value !== "string" || value.length > 300) return null;
  try {
    const url = new URL(value);
    if (url.protocol !== "https:" || url.username || url.password || !HOST.test(url.hostname)) return null;
    return url.toString().replace(/\/$/, "");
  } catch {
    return null;
  }
}

function checkApp(raw: unknown, at: string, errors: string[]): ManifestApp | null {
  if (!isObject(raw)) {
    errors.push(`${at}: ein Objekt erwartet`);
    return null;
  }
  const known = ["id", "path", "kind", "target", "production", "dev", "preview", "health", "vercel"];
  for (const key of Object.keys(raw)) if (!known.includes(key)) errors.push(`${at}.${key}: unbekanntes Feld`);
  const id = typeof raw.id === "string" && ID.test(raw.id) ? raw.id : null;
  if (!id) errors.push(`${at}.id: klein, mit Buchstabe am Anfang, höchstens 30 Zeichen (a-z, 0-9, -)`);
  const kind = APP_KINDS.find((value) => value === raw.kind);
  if (!kind) errors.push(`${at}.kind: ${oneOf(APP_KINDS)}`);
  const target = APP_TARGETS.find((value) => value === raw.target);
  if (!target) errors.push(`${at}.target: ${oneOf(APP_TARGETS)}`);
  if (raw.path !== undefined && (typeof raw.path !== "string" || !PATH.test(raw.path))) errors.push(`${at}.path: ein relativer Pfad im Repository`);
  if (raw.health !== undefined && (typeof raw.health !== "string" || !HEALTH.test(raw.health))) errors.push(`${at}.health: ein Pfad, der mit / beginnt`);
  if (raw.preview !== undefined && typeof raw.preview !== "boolean") errors.push(`${at}.preview: true oder false`);
  if (raw.vercel !== undefined && (typeof raw.vercel !== "string" || !VERCEL.test(raw.vercel))) errors.push(`${at}.vercel: der Name des Vercel-Projekts`);
  if (raw.vercel !== undefined && target && target !== "vercel") errors.push(`${at}.vercel: nur mit target vercel`);

  let productionUrl: string | null = null;
  let account: string | null = null;
  if (raw.production !== undefined) {
    const production = raw.production;
    if (!isObject(production)) errors.push(`${at}.production: ein Objekt erwartet`);
    else {
      for (const key of Object.keys(production)) if (!["url", "domain", "account"].includes(key)) errors.push(`${at}.production.${key}: unbekanntes Feld`);
      if (production.url !== undefined && production.domain !== undefined) errors.push(`${at}.production: url oder domain, nicht beides`);
      if (production.url !== undefined) {
        productionUrl = httpsUrl(production.url);
        if (!productionUrl) errors.push(`${at}.production.url: eine https-Adresse`);
      }
      if (production.domain !== undefined) {
        productionUrl = typeof production.domain === "string" && HOST.test(production.domain) ? `https://${production.domain}` : null;
        if (!productionUrl) errors.push(`${at}.production.domain: ein Hostname wie example.com`);
      }
      if (production.account !== undefined) {
        account = typeof production.account === "string" && ID.test(production.account) ? production.account : null;
        if (!account) errors.push(`${at}.production.account: der Name eines Kontos der Plattform, kein Token`);
      }
    }
  }
  let devUrl: string | null = null;
  if (raw.dev !== undefined) {
    const dev = raw.dev;
    if (!isObject(dev)) errors.push(`${at}.dev: ein Objekt erwartet`);
    else {
      for (const key of Object.keys(dev)) if (key !== "url") errors.push(`${at}.dev.${key}: unbekanntes Feld`);
      if (dev.url !== undefined) {
        devUrl = httpsUrl(dev.url);
        if (!devUrl) errors.push(`${at}.dev.url: eine https-Adresse`);
      }
    }
  }
  if (!id || !kind || !target) return null;
  return {
    id,
    path: typeof raw.path === "string" ? raw.path : null,
    kind,
    target,
    productionUrl,
    devUrl,
    account,
    vercelProject: typeof raw.vercel === "string" ? raw.vercel : null,
    preview: raw.preview === true,
    health: typeof raw.health === "string" ? raw.health : null,
  };
}

export interface Manifest {
  apps: ManifestApp[];
  /** The key of the project this repository belongs to; null in a repository that does not say. */
  project: string | null;
  /** The project's environment profile; null where the repository does not declare one (ADR 0074). */
  environment: EnvironmentProfile | null;
}

/** The manifest, or every reason it is not valid (at most ten). */
export function parseManifest(text: string): Manifest | { error: string } {
  if (new TextEncoder().encode(text).length > MAX_BYTES) return { error: `Größer als ${MAX_BYTES / 1024} KB.` };
  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch (error) {
    return { error: `Kein gültiges JSON: ${error instanceof Error ? error.message : String(error)}`.slice(0, 300) };
  }
  if (!isObject(parsed)) return { error: "Ein Objekt mit apps erwartet." };
  const errors: string[] = [];
  for (const key of Object.keys(parsed)) if (!["$schema", "project", "environment", "apps"].includes(key)) errors.push(`${key}: unbekanntes Feld`);
  const project = typeof parsed.project === "string" && PROJECT_KEY.test(parsed.project) ? parsed.project : null;
  if (parsed.project !== undefined && !project) errors.push("project: das Kürzel des Projekts, 2 bis 6 Zeichen (A-Z, 0-9)");
  const environment = parsed.environment === undefined ? null : checkEnvironment(parsed.environment, "environment", errors);
  if (!Array.isArray(parsed.apps) || !parsed.apps.length) errors.push("apps: mindestens eine App");
  else if (parsed.apps.length > MAX_APPS) errors.push(`apps: höchstens ${MAX_APPS}`);
  const raw: unknown[] = Array.isArray(parsed.apps) ? parsed.apps.slice(0, MAX_APPS) : [];
  const apps = raw.map((app, index) => checkApp(app, `apps[${index}]`, errors));
  // Doubles by what was written, also where the rest of an app is wrong.
  const ids = raw.flatMap((app) => (isObject(app) && typeof app.id === "string" ? [app.id] : []));
  for (const id of new Set(ids.filter((value, index) => ids.indexOf(value) !== index))) errors.push(`apps: id ${id} doppelt`);
  const vercel = apps.flatMap((app) => (app?.vercelProject ? [app.vercelProject] : []));
  for (const name of new Set(vercel.filter((value, index) => vercel.indexOf(value) !== index))) errors.push(`apps: Vercel-Projekt ${name} doppelt`);
  // An account an app names must be one the profile knows, once the profile lists any.
  const accounts = environment ? Object.keys(environment.accounts) : [];
  if (accounts.length) {
    apps.forEach((app, index) => {
      if (app?.account && !accounts.includes(app.account)) errors.push(`apps[${index}].production.account: ${app.account} steht nicht in environment.accounts`);
    });
  }
  if (errors.length) return { error: errors.slice(0, 10).join("; ") };
  return { apps: apps.filter((app): app is ManifestApp => app !== null), project, environment };
}

/** The same rules for editors (JSON Schema 2020-12), served at /schemas/platform.json. */
export const PLATFORM_SCHEMA = {
  $schema: "https://json-schema.org/draft/2020-12/schema",
  $id: MANIFEST_SCHEMA_URL,
  title: "Apps und Umgebungen eines Projekts (ADR 0063)",
  type: "object",
  additionalProperties: false,
  required: ["apps"],
  properties: {
    $schema: { type: "string" },
    project: { type: "string", pattern: PROJECT_KEY.source, description: "Kürzel des Projekts; mehrere Repositories eines Projekts nennen dasselbe" },
    environment: ENVIRONMENT_SCHEMA,
    apps: {
      type: "array",
      minItems: 1,
      maxItems: MAX_APPS,
      items: {
        type: "object",
        additionalProperties: false,
        required: ["id", "kind", "target"],
        properties: {
          id: { type: "string", pattern: ID.source, description: "Name der App im Projekt, z. B. web oder api" },
          path: { type: "string", pattern: PATH.source, description: "Verzeichnis der App im Repository" },
          kind: { enum: [...APP_KINDS] },
          target: { enum: [...APP_TARGETS] },
          production: {
            type: "object",
            additionalProperties: false,
            properties: {
              url: { type: "string", format: "uri", pattern: "^https://" },
              domain: { type: "string", pattern: HOST.source },
              account: { type: "string", pattern: ID.source, description: "Konto aus dem Katalog der Plattform, nie ein Token" },
            },
            not: { required: ["url", "domain"] },
          },
          dev: {
            type: "object",
            additionalProperties: false,
            properties: {
              url: { type: "string", format: "uri", pattern: "^https://", description: "Ohne Angabe die Adresse, die das Deployment meldet (workers.dev)" },
            },
          },
          preview: { type: "boolean", description: "Vorschau je Pull Request" },
          health: { type: "string", pattern: HEALTH.source, description: "Pfad für den Smoke-Test" },
          vercel: { type: "string", pattern: VERCEL.source, description: "Name des Vercel-Projekts (nur target vercel)" },
        },
      },
    },
  },
} as const;
