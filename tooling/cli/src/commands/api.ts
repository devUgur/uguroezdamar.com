import { randomBytes } from "node:crypto";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { has, run } from "../lib/exec.ts";
import { listSecretNames, secretValues, setSecret as setInfisicalSecret } from "../lib/infisical.ts";
import { askHidden } from "../lib/prompt.ts";
import type { Stage } from "../lib/stages.ts";

/**
 * Secrets of the agent API (apps/api, ADR 0024). The API reads its secrets from GitHub Actions,
 * which the deploy uploads as Worker secrets; the portal reads API_URL and API_SERVICE_TOKEN from
 * Infisical. Each stage has its own service token, set on both sides by this command. The office
 * deploys under its own GitHub environment (ADR 0063, E3) and gets a copy of its stage's token.
 * Values are never printed: generated ones go straight to gh and Infisical, typed ones come from a
 * hidden prompt, copies go from Infisical to gh.
 */
const REPO = "devUgur/uguroezdamar.com";

const STAGE_TARGETS: Record<Stage, { environment: string; office: string; url: string }> = {
  dev: { environment: "api-dev", office: "office-dev", url: "https://api-dev.uguroezdamar.com" },
  prod: { environment: "api-production", office: "office-production", url: "https://api.uguroezdamar.com" },
};

interface RepoSecret {
  name: string;
  required: boolean;
  purpose: string;
  howTo?: string[];
  /** Kept in Infisical (prod) and copied to GitHub from there, never typed into this command. */
  fromInfisical?: boolean;
}

const REPO_SECRETS: RepoSecret[] = [
  {
    name: "CLOUDFLARE_API_TOKEN",
    required: true,
    purpose: "Deploy, D1-Migrationen, Custom Domain",
    howTo: ["dash.cloudflare.com/profile/api-tokens – Rechte siehe apps/api/README.md"],
  },
  { name: "CLOUDFLARE_ACCOUNT_ID", required: true, purpose: "Cloudflare-Konto des Deploys" },
  {
    name: "GEMINI_API_KEY",
    required: false,
    purpose: "Gemini als Modell; ohne Schlüssel antwortet Workers AI",
    howTo: ["https://aistudio.google.com/apikey → „Create API key“ → kopieren"],
  },
  {
    name: "MODAL_LLM_API_KEY",
    required: false,
    purpose: "Eigene Modelle auf Modal (apps/api/modal/llm.py); gleicher Wert wie Modal-Secret uguroezdamar-llm",
    howTo: ["Wird beim Einrichten von Modal erzeugt (apps/api/README.md, Abschnitt Modal); nicht von Hand eintippen."],
  },
  {
    name: "AGENT_GH_APP_ID",
    required: false,
    fromInfisical: true,
    purpose: "GitHub App der Agenten (ADR 0031): App ID",
    howTo: ["github.com/settings/apps → die App → „About“ → App ID (nur Ziffern)"],
  },
  {
    name: "AGENT_GH_APP_PRIVATE_KEY",
    required: false,
    fromInfisical: true,
    purpose: "GitHub App der Agenten: privater Schlüssel",
    howTo: ["Auf der App-Seite „Generate a private key“; die .pem-Datei wird heruntergeladen"],
  },
  {
    name: "AGENT_GH_WEBHOOK_SECRET",
    required: false,
    fromInfisical: true,
    purpose: "GitHub App der Agenten: Webhook-Signatur (wird von diesem Befehl erzeugt)",
  },
  {
    name: "PROVIDER_KEYS_SECRET",
    required: false,
    fromInfisical: true,
    purpose: "Verschlüsselt die im Portal hinterlegten Modellschlüssel (wird von diesem Befehl erzeugt, ADR 0033)",
  },
  {
    name: "PROVIDER_KEYS_SECRET_PREVIOUS",
    required: false,
    fromInfisical: true,
    purpose: "Nur während eines Schlüsselwechsels: der Schlüssel davor, zum Lesen (pnpm ugur api keys, ADR 0076)",
  },
  {
    name: "VOICE_TICKET_SECRET",
    required: false,
    fromInfisical: true,
    purpose: "Signiert die Tickets für Gespräche mit menschlicher Stimme (wird von diesem Befehl erzeugt; gleicher Wert im Modal-Secret uguroezdamar-voice, ADR 0060)",
  },
  {
    name: "AGENT_CF_PREVIEW_TOKEN",
    required: false,
    fromInfisical: true,
    purpose: "Preview-Uploads der Workstations (ADR 0036); bleibt im Worker, nie im Container",
    howTo: [
      "https://dash.cloudflare.com/profile/api-tokens → „Create Token“ → Custom token",
      "Permissions: Account · Workers Scripts · Edit; Account Resources: nur dieses Konto",
      "„Create Token“ → kopieren",
    ],
  },
  {
    name: "CF_ANALYTICS_TOKEN",
    required: false,
    fromInfisical: true,
    purpose: "Verbrauchsanzeige /api/usage/infra (nur lesend)",
    howTo: [
      "https://dash.cloudflare.com/profile/api-tokens → „Create Token“ → Custom token",
      "Permissions: Account · Account Analytics · Read; Account Resources: nur dieses Konto",
      "„Create Token“ → kopieren",
    ],
  },
  {
    name: "AGENT_GITHUB_TOKEN",
    required: false,
    purpose: "Repo lesen, Commits und Pull Requests des Agenten",
    howTo: [
      "https://github.com/settings/personal-access-tokens/new (Fine-grained token)",
      "Name: uguroezdamar-agents, Ablauf: 90 Tage",
      "Repository access: Only select repositories → devUgur/uguroezdamar.com",
      "Permissions: Contents Read and write, Pull requests Read and write, Checks Read-only (Metadata ist automatisch Read-only)",
      "„Generate token“ → kopieren",
    ],
  },
];

function names(args: string[]): Set<string> | null {
  const result = run("gh", ["secret", "list", "--repo", REPO, ...args, "--json", "name", "--jq", ".[].name"], { capture: true });
  if (result.code !== 0) return null;
  return new Set(result.stdout.split(/\r?\n/).filter(Boolean));
}

function setGhSecret(name: string, value: string, environment?: string): boolean {
  const args = ["secret", "set", name, "--repo", REPO, ...(environment ? ["--env", environment] : [])];
  return run("gh", args, { capture: true, input: value }).code === 0;
}

/** The voice service on Modal (apps/api/modal/voice.py) reads its key from this secret; always the owner's own workspace. */
const MODAL_VOICE = { workspace: "ugur44ist", secret: "uguroezdamar-voice" };

function modal(args: string[]): { code: number; stdout: string } {
  return run("modal", args, { capture: true, env: { MODAL_PROFILE: MODAL_VOICE.workspace, PYTHONUTF8: "1" } });
}

function modalHasSecret(name: string): boolean | null {
  const listed = modal(["secret", "list", "--json"]);
  if (listed.code !== 0) return null;
  try {
    return (JSON.parse(listed.stdout) as { name?: string }[]).some((entry) => entry.name === name);
  } catch {
    return null;
  }
}

/** The values go through a file only this user can read, never through the command line, and the file is removed. */
function createModalSecret(name: string, values: Record<string, string>): boolean {
  const folder = mkdtempSync(join(tmpdir(), "ugur-modal-"));
  const file = join(folder, "secret.json");
  try {
    writeFileSync(file, JSON.stringify(values), { mode: 0o600 });
    return modal(["secret", "create", name, "--from-json", file]).code === 0;
  } finally {
    rmSync(folder, { recursive: true, force: true });
  }
}

function ensureEnvironment(environment: string): boolean {
  return run("gh", ["api", "--method", "PUT", `repos/${REPO}/environments/${environment}`, "--silent"], { capture: true }).code === 0;
}

export async function apiSecrets(apply: boolean, rotate: boolean): Promise<number> {
  if (!has("gh")) {
    console.error("GitHub CLI fehlt: https://cli.github.com, danach `gh auth login`.");
    return 1;
  }
  const repo = names([]);
  if (!repo) {
    console.error(`Kann die Secrets von ${REPO} nicht lesen. \`gh auth status\` prüfen.`);
    return 1;
  }

  console.log(`Agenten-API: Secrets (nur Namen)\n\nGitHub-Repository ${REPO}:`);
  for (const secret of REPO_SECRETS) {
    const mark = repo.has(secret.name) ? "✓ gesetzt " : secret.required ? "✗ fehlt   " : "– optional";
    console.log(`  ${mark}  ${secret.name.padEnd(22)} ${secret.purpose}`);
  }

  const stages = Object.keys(STAGE_TARGETS) as Stage[];
  const state = stages.map((stage) => {
    const target = STAGE_TARGETS[stage];
    const github = names(["--env", target.environment]);
    const office = names(["--env", target.office]);
    const infisical = listSecretNames(stage);
    return {
      stage,
      target,
      githubToken: github?.has("API_SERVICE_TOKEN") ?? false,
      officeToken: office?.has("API_SERVICE_TOKEN") ?? false,
      infisicalToken: infisical?.filled.includes("API_SERVICE_TOKEN") ?? false,
      infisicalUrl: infisical?.filled.includes("API_URL") ?? false,
      infisicalReadable: infisical !== null,
    };
  });
  console.log("\nService-Token und Adresse je Stage (GitHub-Environment ↔ Infisical):");
  for (const entry of state) {
    const mark = (ok: boolean) => (ok ? "✓" : "✗");
    console.log(
      `  ${entry.stage.padEnd(4)} ${entry.target.environment.padEnd(17)} API_SERVICE_TOKEN GitHub ${mark(entry.githubToken)} Infisical ${mark(entry.infisicalToken)}   API_URL ${mark(entry.infisicalUrl)} ${entry.target.url}`,
    );
    console.log(`       ${entry.target.office.padEnd(17)} API_SERVICE_TOKEN GitHub ${mark(entry.officeToken)} (Kopie für das Office-Deploy)`);
  }

  if (!apply) {
    console.log("\nTrockenlauf. Mit --apply fehlende Werte erzeugen bzw. abfragen und setzen; --rotate erneuert beide Service-Tokens.");
    return 0;
  }

  let changedDev = false;
  for (const entry of state) {
    if (!entry.infisicalReadable) {
      console.error(`\nInfisical (${entry.stage}) nicht lesbar – \`pnpm ugur setup\`. Übersprungen.`);
      continue;
    }
    if (!entry.infisicalUrl && setInfisicalSecret(entry.stage, "API_URL", entry.target.url).ok) {
      console.log(`\nAPI_URL in Infisical ${entry.stage} gesetzt (${entry.target.url}).`);
    }
    if (entry.githubToken && entry.infisicalToken && !rotate) {
      // The office's copy follows the stage's token in Infisical, which the portal reads as well.
      if (entry.officeToken) continue;
      const stored = secretValues(entry.stage, ["API_SERVICE_TOKEN"])?.API_SERVICE_TOKEN;
      if (!stored || !ensureEnvironment(entry.target.office) || !setGhSecret("API_SERVICE_TOKEN", stored, entry.target.office)) {
        console.error(`API_SERVICE_TOKEN konnte nicht nach ${entry.target.office} kopiert werden.`);
        return 1;
      }
      console.log(`\nAPI_SERVICE_TOKEN aus Infisical ${entry.stage} nach GitHub-Environment ${entry.target.office} kopiert.`);
      continue;
    }
    // All places must hold the same value, so a token missing on either side is replaced everywhere, the office's copy included.
    const token = randomBytes(32).toString("base64url");
    for (const environment of [entry.target.environment, entry.target.office]) {
      if (!ensureEnvironment(environment) || !setGhSecret("API_SERVICE_TOKEN", token, environment)) {
        console.error(`API_SERVICE_TOKEN für ${environment} konnte nicht in GitHub gesetzt werden.`);
        return 1;
      }
    }
    if (!setInfisicalSecret(entry.stage, "API_SERVICE_TOKEN", token).ok) {
      console.error(`API_SERVICE_TOKEN konnte nicht in Infisical ${entry.stage} gesetzt werden; GitHub hat bereits den neuen Wert. Erneut mit --rotate ausführen.`);
      return 1;
    }
    console.log(`\nAPI_SERVICE_TOKEN neu für ${entry.stage} (GitHub-Environments ${entry.target.environment} und ${entry.target.office}, Infisical ${entry.stage}).`);
    if (entry.stage === "dev") changedDev = true;
  }

  // The GitHub App: Infisical (prod) is the source of truth, GitHub Actions gets a copy for the deploy.
  const appNames = ["AGENT_GH_APP_ID", "AGENT_GH_APP_PRIVATE_KEY"];
  const appValues = secretValues("prod", appNames);
  if (appValues) {
    for (const name of appNames) {
      if (repo.has(name) && !rotate) continue;
      if (!setGhSecret(name, appValues[name] ?? "")) {
        console.error(`${name} konnte nicht von Infisical nach GitHub kopiert werden.`);
        return 1;
      }
      changedDev = true;
      console.log(`\n${name}: aus Infisical (prod) nach GitHub kopiert.`);
    }
  } else if (appNames.some((name) => !repo.has(name))) {
    console.log("\nGitHub App (ADR 0031): AGENT_GH_APP_ID und AGENT_GH_APP_PRIVATE_KEY fehlen in Infisical (prod).");
    console.log("  · Im Infisical-Web (Projekt, Environment prod) beide als Secret anlegen: die App ID (Ziffern) und den kompletten Inhalt der .pem-Datei (mehrzeilig einfügen).");
    console.log("  · Danach diesen Befehl erneut ausführen; er kopiert die Werte nach GitHub. Die .pem-Datei danach löschen.");
  }

  // The webhook secret is made here: Infisical (prod) keeps it, GitHub Actions gets a copy, and the same value goes
  // into the app's webhook settings on GitHub. It is never regenerated by --rotate, which would silently break deliveries.
  const hook = "AGENT_GH_WEBHOOK_SECRET";
  const storedHook = secretValues("prod", [hook]);
  if (!storedHook) {
    const created = randomBytes(32).toString("hex");
    if (!setInfisicalSecret("prod", hook, created).ok || !setGhSecret(hook, created)) {
      console.error(`${hook} konnte nicht erzeugt und gesetzt werden.`);
      return 1;
    }
    changedDev = true;
    console.log(`\n${hook} neu erzeugt (Infisical prod und GitHub).`);
    console.log("  · Denselben Wert in der GitHub App eintragen: github.com/settings/apps → die App → Webhook → Secret (aus Infisical prod kopieren).");
  } else if (!repo.has(hook)) {
    if (!setGhSecret(hook, storedHook[hook] ?? "")) {
      console.error(`${hook} konnte nicht von Infisical nach GitHub kopiert werden.`);
      return 1;
    }
    changedDev = true;
    console.log(`\n${hook}: aus Infisical (prod) nach GitHub kopiert.`);
  }

  // The key that encrypts model keys entered in the portal (ADR 0033): made once, kept in Infisical (prod), copied to
  // GitHub. Like the webhook secret it is never regenerated here: a new value alone would make every stored key unreadable. `pnpm ugur api keys` replaces it (ADR 0076).
  const keysSecret = "PROVIDER_KEYS_SECRET";
  const storedKeysSecret = secretValues("prod", [keysSecret]);
  if (!storedKeysSecret) {
    const created = randomBytes(32).toString("hex");
    if (!setInfisicalSecret("prod", keysSecret, created).ok || !setGhSecret(keysSecret, created)) {
      console.error(`${keysSecret} konnte nicht erzeugt und gesetzt werden.`);
      return 1;
    }
    changedDev = true;
    console.log(`
${keysSecret} neu erzeugt (Infisical prod und GitHub). Im Portal lassen sich jetzt Modellschlüssel hinterlegen.`);
  } else if (!repo.has(keysSecret)) {
    if (!setGhSecret(keysSecret, storedKeysSecret[keysSecret] ?? "")) {
      console.error(`${keysSecret} konnte nicht von Infisical nach GitHub kopiert werden.`);
      return 1;
    }
    changedDev = true;
    console.log(`
${keysSecret}: aus Infisical (prod) nach GitHub kopiert.`);
  }

  // The key that signs voice tickets (ADR 0060): made once, kept in Infisical (prod), copied to GitHub for the API
  // Worker and to the Modal secret the voice service checks tickets with. A new value would only cut off
  // conversations that are being started; --rotate still leaves it alone, so the three places never disagree.
  const voiceSecret = "VOICE_TICKET_SECRET";
  let voiceValue = secretValues("prod", [voiceSecret])?.[voiceSecret];
  if (!voiceValue) {
    const created = randomBytes(32).toString("hex");
    if (!setInfisicalSecret("prod", voiceSecret, created).ok) {
      console.error(`${voiceSecret} konnte nicht in Infisical (prod) gesetzt werden.`);
      return 1;
    }
    voiceValue = created;
    console.log(`
${voiceSecret} neu erzeugt (Infisical prod).`);
  }
  if (!repo.has(voiceSecret)) {
    if (!setGhSecret(voiceSecret, voiceValue)) {
      console.error(`${voiceSecret} konnte nicht von Infisical nach GitHub kopiert werden.`);
      return 1;
    }
    changedDev = true;
    console.log(`
${voiceSecret}: aus Infisical (prod) nach GitHub kopiert.`);
  }
  const onModal = modalHasSecret(MODAL_VOICE.secret);
  if (onModal === null) {
    console.log(`
Modal nicht erreichbar (CLI fehlt oder Profil ${MODAL_VOICE.workspace} nicht angemeldet): Das Secret ${MODAL_VOICE.secret} wurde nicht geprüft.`);
  } else if (!onModal) {
    if (!createModalSecret(MODAL_VOICE.secret, { [voiceSecret]: voiceValue })) {
      console.error(`Modal-Secret ${MODAL_VOICE.secret} konnte nicht angelegt werden.`);
      return 1;
    }
    console.log(`
Modal-Secret ${MODAL_VOICE.secret} angelegt (Workspace ${MODAL_VOICE.workspace}).`);
  }

  for (const secret of REPO_SECRETS.filter((entry) => !entry.required && !entry.fromInfisical && !repo.has(entry.name))) {
    console.log(`\n${secret.name} – ${secret.purpose}`);
    for (const line of secret.howTo ?? []) console.log(`  · ${line}`);
    const value = await askHidden("Wert einfügen (leer = überspringen): ");
    if (value === null) {
      console.log("Kein interaktives Terminal; übersprungen.");
      continue;
    }
    if (!value) continue;
    if (!setGhSecret(secret.name, value)) {
      console.error(`${secret.name} konnte nicht gesetzt werden.`);
      return 1;
    }
    changedDev = true;
    console.log(`${secret.name} gesetzt.`);
  }

  const missingRequired = REPO_SECRETS.filter((entry) => entry.required && !repo.has(entry.name));
  for (const secret of missingRequired) console.error(`\n${secret.name} fehlt noch: ${secret.howTo?.join(" ") ?? "im Repository anlegen"}`);

  console.log("\nDas Portal liest API_URL und API_SERVICE_TOKEN aus Infisical. Für Vercel danach: pnpm ugur hosting env --stage dev --apply (Preview) bzw. --stage prod.");
  if (changedDev && !missingRequired.length) {
    // Worker secrets only change on a deploy; dev deploys without approval, production only via main.
    const started = run("gh", ["workflow", "run", "api-deploy.yml", "--repo", REPO, "--ref", "dev"], { capture: true });
    console.log(
      started.code === 0
        ? "Dev-Deploy der API gestartet (api-dev.uguroezdamar.com, 2–3 Minuten). Produktion übernimmt die Werte beim nächsten Merge auf main."
        : "Dev-Deploy nicht gestartet; in GitHub Actions „API deploy“ auf dev manuell starten.",
    );
  }
  return missingRequired.length ? 1 : 0;
}
