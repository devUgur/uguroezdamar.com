/**
 * The environment profile of a project (ADR 0074): where its secrets live, which accounts it is delivered to and who
 * delivers. It is the `environment` block of `.github/platform.json` in the project's primary repository; the other
 * repositories of the project name only the project. Names and references, never a value: an Infisical project id and
 * a Cloudflare account id are addresses, not credentials.
 *
 * Two ways to run a project:
 *  - `platform`: the platform's vault holds the variables, the platform's workflow delivers, dev and previews run in
 *    the platform's account. This is what a project without a profile gets.
 *  - `own`: the project brings its own secret store and accounts and delivers with its own tooling. The platform
 *    records the profile and observes; it never holds these credentials.
 */
export const PROJECT_KEY = /^[A-Z][A-Z0-9]{1,5}$/;
export const ENVIRONMENT_MODES = ["platform", "own"] as const;
export const SECRET_STORES = ["vault", "infisical"] as const;
export const ACCOUNT_PROVIDERS = ["cloudflare", "vercel"] as const;
/** Where the credentials of an account come from on a machine: a Wrangler profile bound to the checkout, or the secret store. */
export const CREDENTIAL_SOURCES = ["profile", "secrets"] as const;
/** `workflow`: the platform's reusable workflow. `project`: the project's own pipeline and commands. */
export const DEPLOYERS = ["workflow", "project"] as const;

export type EnvironmentMode = (typeof ENVIRONMENT_MODES)[number];
export type AccountProvider = (typeof ACCOUNT_PROVIDERS)[number];
export type CredentialSource = (typeof CREDENTIAL_SOURCES)[number];

export type SecretStore =
  | { store: "vault" }
  /** `stages` maps the platform's stages to the names of the store's environments. */
  | { store: "infisical"; project: string; domain: string; stages: { dev: string; production: string } };

export interface EnvironmentAccount {
  provider: AccountProvider;
  /** Cloudflare: the 32-digit account id. Vercel: the team's slug. */
  id: string;
  credentials: CredentialSource;
}

export interface EnvironmentProfile {
  mode: EnvironmentMode;
  secrets: SecretStore;
  accounts: Record<string, EnvironmentAccount>;
  deploy: (typeof DEPLOYERS)[number];
}

/** What a project without an `environment` block runs as. */
export const PLATFORM_PROFILE: EnvironmentProfile = { mode: "platform", secrets: { store: "vault" }, accounts: {}, deploy: "workflow" };

const ACCOUNT_NAME = /^[a-z][a-z0-9-]{0,29}$/;
const CLOUDFLARE_ID = /^[0-9a-f]{32}$/;
const VERCEL_TEAM = /^[a-z0-9][a-z0-9-]{0,47}$/;
const STORE_PROJECT = /^[A-Za-z0-9-]{8,64}$/;
const STORE_STAGE = /^[a-z][a-z0-9-]{0,29}$/;
const STORE_DOMAIN = /^https:\/\/([a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,63}$/;
const MAX_ACCOUNTS = 10;

type Json = Record<string, unknown>;
const isObject = (value: unknown): value is Json => typeof value === "object" && value !== null && !Array.isArray(value);
const oneOf = (list: readonly string[]) => list.join(" | ");
const unknownKeys = (value: Json, known: readonly string[], at: string, errors: string[]) => {
  for (const key of Object.keys(value)) if (!known.includes(key)) errors.push(`${at}.${key}: unbekanntes Feld`);
};

function checkSecrets(raw: unknown, at: string, errors: string[]): SecretStore | null {
  if (!isObject(raw)) {
    errors.push(`${at}: ein Objekt mit store erwartet`);
    return null;
  }
  if (raw.store === "vault") {
    unknownKeys(raw, ["store"], at, errors);
    return { store: "vault" };
  }
  if (raw.store !== "infisical") {
    errors.push(`${at}.store: ${oneOf(SECRET_STORES)}`);
    return null;
  }
  unknownKeys(raw, ["store", "project", "domain", "stages"], at, errors);
  const project = typeof raw.project === "string" && STORE_PROJECT.test(raw.project) ? raw.project : null;
  if (!project) errors.push(`${at}.project: die Projekt-ID in Infisical, kein Token`);
  const domain = typeof raw.domain === "string" && STORE_DOMAIN.test(raw.domain) ? raw.domain : null;
  if (!domain) errors.push(`${at}.domain: eine https-Adresse ohne Pfad, z. B. https://eu.infisical.com`);
  const stages = { dev: "dev", production: "prod" };
  if (raw.stages !== undefined) {
    if (!isObject(raw.stages)) errors.push(`${at}.stages: ein Objekt mit dev und production`);
    else {
      unknownKeys(raw.stages, ["dev", "production"], `${at}.stages`, errors);
      for (const stage of ["dev", "production"] as const) {
        const name = raw.stages[stage];
        if (name === undefined) continue;
        if (typeof name === "string" && STORE_STAGE.test(name)) stages[stage] = name;
        else errors.push(`${at}.stages.${stage}: der Name der Umgebung im Tresor`);
      }
    }
  }
  return project && domain ? { store: "infisical", project, domain, stages } : null;
}

function checkAccounts(raw: unknown, at: string, errors: string[]): Record<string, EnvironmentAccount> {
  const accounts: Record<string, EnvironmentAccount> = {};
  if (!isObject(raw)) {
    errors.push(`${at}: ein Objekt Name → Konto erwartet`);
    return accounts;
  }
  const names = Object.keys(raw);
  if (names.length > MAX_ACCOUNTS) errors.push(`${at}: höchstens ${MAX_ACCOUNTS}`);
  for (const name of names.slice(0, MAX_ACCOUNTS)) {
    const here = `${at}.${name}`;
    const account = raw[name];
    if (!ACCOUNT_NAME.test(name)) errors.push(`${here}: ein Name wie viralsync (a-z, 0-9, -)`);
    if (!isObject(account)) {
      errors.push(`${here}: ein Objekt mit provider und id erwartet`);
      continue;
    }
    unknownKeys(account, ["provider", "id", "credentials"], here, errors);
    const provider = ACCOUNT_PROVIDERS.find((value) => value === account.provider);
    if (!provider) errors.push(`${here}.provider: ${oneOf(ACCOUNT_PROVIDERS)}`);
    const pattern = provider === "vercel" ? VERCEL_TEAM : CLOUDFLARE_ID;
    const id = typeof account.id === "string" && pattern.test(account.id) ? account.id : null;
    if (provider && !id) errors.push(`${here}.id: ${provider === "vercel" ? "der Slug des Vercel-Teams" : "die Konto-ID von Cloudflare (32 Zeichen, 0-9 a-f), kein Token"}`);
    const credentials = account.credentials === undefined ? "profile" : CREDENTIAL_SOURCES.find((value) => value === account.credentials);
    if (!credentials) errors.push(`${here}.credentials: ${oneOf(CREDENTIAL_SOURCES)}`);
    if (ACCOUNT_NAME.test(name) && provider && id && credentials) accounts[name] = { provider, id, credentials };
  }
  return accounts;
}

/** The `environment` block, or null with every reason in `errors`. */
export function checkEnvironment(raw: unknown, at: string, errors: string[]): EnvironmentProfile | null {
  if (!isObject(raw)) {
    errors.push(`${at}: ein Objekt erwartet`);
    return null;
  }
  const before = errors.length;
  unknownKeys(raw, ["mode", "secrets", "accounts", "deploy"], at, errors);
  const mode = ENVIRONMENT_MODES.find((value) => value === raw.mode);
  if (!mode) errors.push(`${at}.mode: ${oneOf(ENVIRONMENT_MODES)}`);
  const secrets = raw.secrets === undefined ? PLATFORM_PROFILE.secrets : checkSecrets(raw.secrets, `${at}.secrets`, errors);
  const accounts = raw.accounts === undefined ? {} : checkAccounts(raw.accounts, `${at}.accounts`, errors);
  const deploy = raw.deploy === undefined ? (mode === "own" ? "project" : "workflow") : DEPLOYERS.find((value) => value === raw.deploy);
  if (!deploy) errors.push(`${at}.deploy: ${oneOf(DEPLOYERS)}`);
  // The platform's vault is the platform's way; a project that brings its own store says so with mode own.
  if (mode === "platform" && secrets && secrets.store !== "vault") errors.push(`${at}.secrets.store: mit mode platform nur vault; ein eigener Tresor verlangt mode own`);
  if (mode === "own" && raw.secrets === undefined) errors.push(`${at}.secrets: mit mode own erforderlich`);
  if (Object.values(accounts).some((account) => account.credentials === "secrets") && secrets?.store === "vault" && mode === "own") {
    errors.push(`${at}.accounts: credentials secrets verlangt einen eigenen Tresor in secrets`);
  }
  return errors.length === before && mode && secrets && deploy ? { mode, secrets, accounts, deploy } : null;
}

/** A stored profile read back through the same check; the platform's way where there is none or it no longer holds. */
export function storedProfile(text: string | null): EnvironmentProfile {
  if (!text) return PLATFORM_PROFILE;
  try {
    return checkEnvironment(JSON.parse(text), "environment", []) ?? PLATFORM_PROFILE;
  } catch {
    return PLATFORM_PROFILE;
  }
}

/** The same rules for editors; `manifest.ts` places it under `properties.environment`. */
export const ENVIRONMENT_SCHEMA = {
  type: "object",
  additionalProperties: false,
  required: ["mode"],
  description: "Umgebungsprofil des Projekts (ADR 0074); nur im primären Repository",
  properties: {
    mode: { enum: [...ENVIRONMENT_MODES], description: "platform: Tresor, Workflow und Dev-Konto der Plattform. own: eigener Tresor, eigene Konten, eigene Auslieferung" },
    secrets: {
      oneOf: [
        { type: "object", additionalProperties: false, required: ["store"], properties: { store: { const: "vault" } } },
        {
          type: "object",
          additionalProperties: false,
          required: ["store", "project", "domain"],
          properties: {
            store: { const: "infisical" },
            project: { type: "string", pattern: STORE_PROJECT.source, description: "Projekt-ID in Infisical, kein Token" },
            domain: { type: "string", pattern: STORE_DOMAIN.source },
            stages: {
              type: "object",
              additionalProperties: false,
              properties: { dev: { type: "string", pattern: STORE_STAGE.source }, production: { type: "string", pattern: STORE_STAGE.source } },
            },
          },
        },
      ],
    },
    accounts: {
      type: "object",
      maxProperties: MAX_ACCOUNTS,
      propertyNames: { pattern: ACCOUNT_NAME.source },
      additionalProperties: {
        type: "object",
        additionalProperties: false,
        required: ["provider", "id"],
        properties: {
          provider: { enum: [...ACCOUNT_PROVIDERS] },
          id: { type: "string", description: "Cloudflare: Konto-ID. Vercel: Slug des Teams. Nie ein Token" },
          credentials: { enum: [...CREDENTIAL_SOURCES], description: "profile: Wrangler-Profil am Checkout. secrets: aus dem Tresor des Projekts" },
        },
      },
    },
    deploy: { enum: [...DEPLOYERS] },
  },
} as const;
