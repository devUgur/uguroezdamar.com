import { existsSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { isAbsolute, join, relative, resolve } from "node:path";
import { REPO_ROOT, run } from "../lib/exec.ts";
import {
  INFISICAL_DOMAIN,
  INFISICAL_PROFILE,
  infisicalConfig,
  listSecretNames,
  writeInfisicalConfig,
} from "../lib/infisical.ts";
import {
  MIN_INFISICAL_VERSION,
  MIN_NODE_MAJOR,
  compareIdentities,
  dockerRunning,
  firstEmail,
  githubOwner,
  hasTool,
  npmInstallGlobal,
  pairedNodeIds,
  parseInfisicalProfile,
  parseNeonEmail,
  refreshPath,
  startDocker,
  versionAtLeast,
  wingetEnsure,
  type Identity,
} from "../lib/machine-setup.ts";
import { neonLoggedIn } from "../lib/neon.ts";
import { confirm } from "../lib/prompt.ts";
import { STAGES, type Stage } from "../lib/stages.ts";
import { expectedAccountId } from "../lib/cloudflare-account.ts";
import { CoderVault } from "../coders/vault.ts";
import { doctor } from "./doctor.ts";
import { nodeCoder } from "./node-coder.ts";
import { joinNode } from "./node.ts";

const CLOUDFLARE_PROFILE = "uguroezdamar";
const log = (text: string) => console.log(text);
const section = (text: string) => console.log(`\n▸ ${text}`);

export interface SetupOptions {
  /** Choose the Infisical project again. */
  relink?: boolean;
  /** Only report what is present and what is missing; change nothing. */
  check?: boolean;
  /** Do not pair this machine as a node at the end. */
  skipNode?: boolean;
  stage?: Stage;
}

/** One thing a machine needs: how to see that it is there, and how to put it right. */
interface Step {
  name: string;
  ok: () => boolean | Promise<boolean>;
  /** Installs or configures; opens the browser itself where a sign-in is needed. Absent: only a hint. */
  fix?: () => boolean | Promise<boolean>;
  hint?: string;
  /** Later steps cannot work without this one. */
  blocking?: boolean;
  /** The running process cannot see the result (a new Node): stop and ask for a new terminal. */
  restartAfterFix?: boolean;
}

type Outcome = "ok" | "fixed" | "open";

async function handle(step: Step, check: boolean): Promise<Outcome> {
  if (await step.ok()) {
    log(`✓ ${step.name}`);
    return "ok";
  }
  if (check || !step.fix) {
    log(`✗ ${step.name}${step.hint ? `  → ${step.hint}` : ""}`);
    return "open";
  }
  log(`▸ ${step.name}: wird eingerichtet …`);
  const done = await step.fix();
  if (done && (step.restartAfterFix || (await step.ok()))) {
    log(`✓ ${step.name}`);
    return "fixed";
  }
  log(`✗ ${step.name}${step.hint ? `  → ${step.hint}` : ""}`);
  return "open";
}

// --- Werkzeuge -----------------------------------------------------------------------------------------------------

const nodeIsCurrent = () => Number(process.versions.node.split(".")[0]) >= MIN_NODE_MAJOR;
const infisicalIsCurrent = () => hasTool("infisical") && versionAtLeast(run("infisical", ["--version"], { capture: true }).stdout, MIN_INFISICAL_VERSION);
const ghSignedIn = () => hasTool("gh") && run("gh", ["auth", "status"], { capture: true }).code === 0;

function toolSteps(): Step[] {
  return [
    {
      name: `Node.js ${MIN_NODE_MAJOR}`,
      ok: nodeIsCurrent,
      fix: () => wingetEnsure("OpenJS.NodeJS.24"),
      hint: `Node ${MIN_NODE_MAJOR} installieren (winget install OpenJS.NodeJS.24) und ein neues Terminal öffnen.`,
      blocking: true,
      restartAfterFix: true,
    },
    {
      name: "Abhängigkeiten (pnpm install)",
      ok: () => existsSync(join(REPO_ROOT, "node_modules")),
      fix: () => run("pnpm", ["install"]).code === 0,
      hint: "pnpm install",
      blocking: true,
    },
    {
      name: `Infisical CLI ≥ ${MIN_INFISICAL_VERSION.join(".")}`,
      ok: infisicalIsCurrent,
      fix: () => wingetEnsure("infisical.infisical"),
      hint: "winget upgrade infisical.infisical",
      blocking: true,
    },
    { name: "Neon CLI", ok: () => hasTool("neon"), fix: () => npmInstallGlobal("neonctl"), hint: "npm install --global neonctl", blocking: true },
    { name: "Wrangler CLI", ok: () => hasTool("wrangler"), fix: () => npmInstallGlobal("wrangler"), hint: "npm install --global wrangler", blocking: true },
    {
      name: "Docker läuft (Aufträge laufen in Containern)",
      ok: dockerRunning,
      fix: async () => (hasTool("docker") || wingetEnsure("Docker.DockerDesktop")) && (await startDocker()),
      hint: "Docker Desktop installieren bzw. starten.",
    },
    {
      name: "GitHub CLI angemeldet",
      ok: ghSignedIn,
      fix: () => (hasTool("gh") || wingetEnsure("GitHub.cli")) && run("gh", ["auth", "login", "--web", "--git-protocol", "https"]).code === 0,
      hint: "gh auth login --web",
    },
  ];
}

// --- Infisical -------------------------------------------------------------------------------------------------------

function selectedWorkspaceId(path: string): string | null {
  try {
    return readFileSync(path, "utf8").match(/^\s+project-id:\s*([0-9a-f-]{36})\s*$/im)?.[1] ?? null;
  } catch {
    return null;
  }
}

function verifyProjectAccess(workspaceId: string, stage: Stage, cwd: string): boolean {
  const result = run(
    "infisical",
    ["export", "--env", STAGES[stage].infisical, "--projectId", workspaceId, "--domain", INFISICAL_DOMAIN, "--path", "/", "--format", "json", "--silent"],
    { cwd, capture: true, env: { INFISICAL_PROFILE } },
  );
  if (result.code === 0) return true;
  const detail = result.stderr.match(/^Message:\s*(.+)$/m)?.[1]?.trim();
  console.error(`Infisical-Zugriff auf ${stage} fehlgeschlagen${detail ? `: ${detail}` : "."}`);
  return false;
}

function removeTemporaryDirectory(path: string): void {
  const root = resolve(tmpdir());
  const target = resolve(path);
  const relativeTarget = relative(root, target);
  if (!relativeTarget || relativeTarget.startsWith("..") || isAbsolute(relativeTarget)) {
    throw new Error("Refusing to remove a path outside the temporary directory.");
  }
  rmSync(target, { recursive: true, force: true });
}

/** The row of our profile in `infisical profile list`, to tell a missing profile from an expired session. */
function infisicalProfileRow(): string | null {
  const list = run("infisical", ["profile", "list"], { capture: true });
  if (list.code !== 0) return null;
  return list.stdout.split("\n").find((line) => new RegExp(`(^|\\s)${INFISICAL_PROFILE}(\\s|$)`).test(line)) ?? null;
}

/** Signs in the dedicated profile (browser), binds it to this checkout and checks that it is the one in use. */
function ensureInfisicalProfile(): boolean {
  const row = infisicalProfileRow();
  if (!row) {
    log("  Im Browser mit dem Konto von uguroezdamar.com anmelden, nicht mit ViralSync.");
    if (run("infisical", ["login", `--save-as=${INFISICAL_PROFILE}`, `--domain=${INFISICAL_DOMAIN}`]).code !== 0) return false;
  } else if (/\bexpired\b/i.test(row) || listSecretNames("dev") === null) {
    log("  Die Infisical-Sitzung ist abgelaufen: Anmeldung im Browser erneuern.");
    if (run("infisical", ["login", "--profile", INFISICAL_PROFILE, `--domain=${INFISICAL_DOMAIN}`]).code !== 0) return false;
  }
  if (run("infisical", ["profile", "bind", INFISICAL_PROFILE, REPO_ROOT], { capture: true }).code !== 0) {
    console.error(`Profil '${INFISICAL_PROFILE}' ließ sich nicht an diesen Checkout binden.`);
    return false;
  }
  const current = run("infisical", ["profile", "current", "--plain"], { capture: true });
  if (current.code !== 0 || current.stdout.trim() !== INFISICAL_PROFILE) {
    console.error(`Infisical-Profil stimmt nicht: erwartet '${INFISICAL_PROFILE}', aktiv '${current.stdout.trim() || "unbekannt"}'.`);
    return false;
  }
  return true;
}

/** Links the checkout to the product's Infisical project; both stages are read before `.infisical.yaml` is written. */
function linkInfisicalProject(relink: boolean): boolean {
  if (infisicalConfig() && !relink) return true;
  log('  Organisation und das Projekt dieses Produkts wählen (Typ "Secrets Management").');
  const temporaryDirectory = mkdtempSync(join(tmpdir(), "uguroezdamar-infisical-link-"));
  try {
    if (run("infisical", ["init", `--domain=${INFISICAL_DOMAIN}`], { cwd: temporaryDirectory, env: { INFISICAL_PROFILE } }).code !== 0) {
      console.error("Verknüpfung abgebrochen; die bisherige Verknüpfung bleibt unverändert.");
      return false;
    }
    const workspaceId = selectedWorkspaceId(join(temporaryDirectory, ".infisical.yaml"));
    if (!workspaceId) {
      console.error("`infisical init` hat kein gültiges Projekt eingetragen; die bisherige Verknüpfung bleibt unverändert.");
      return false;
    }
    for (const stage of Object.keys(STAGES) as Stage[]) {
      if (!verifyProjectAccess(workspaceId, stage, temporaryDirectory)) return false;
    }
    writeInfisicalConfig(workspaceId);
    return true;
  } finally {
    removeTemporaryDirectory(temporaryDirectory);
  }
}

const infisicalWorks = () => listSecretNames("dev") !== null && listSecretNames("prod") !== null;

// --- Neon ------------------------------------------------------------------------------------------------------------

/** Newer neonctl versions sign in with `neon login`, older ones with `neon auth`. */
function neonSignIn(): boolean {
  if (run("neon", ["login"]).code === 0) return true;
  return run("neon", ["auth"]).code === 0;
}

// --- Cloudflare ------------------------------------------------------------------------------------------------------

type CloudflareState = "match" | "other" | "unknown" | "none";

/** Which account Wrangler uses inside this checkout, compared with the one in apps/api/wrangler.jsonc. */
function cloudflareState(): CloudflareState {
  const identity = run("wrangler", ["whoami"], { cwd: REPO_ROOT, capture: true });
  const output = `${identity.stdout}\n${identity.stderr}`;
  if (identity.code !== 0 || /not authenticated/i.test(output)) return "none";
  try {
    if (output.includes(expectedAccountId())) return "match";
  } catch {
    return "unknown";
  }
  return /\b[0-9a-f]{32}\b/.test(output) ? "other" : "unknown";
}

/** A read-only Wrangler profile, bound to this checkout and checked against the expected account. */
async function ensureCloudflareProfile(recreate: boolean): Promise<boolean> {
  // Wrangler's API-token override is a local CLI control, not an application secret.
  if (Reflect.get(process.env, "CLOUDFLARE_API_TOKEN")) {
    console.error("CLOUDFLARE_API_TOKEN ist gesetzt und überschreibt Wrangler-Profile. Die Variable entfernen und setup erneut starten.");
    return false;
  }
  const profiles = run("wrangler", ["auth", "list"], { cwd: REPO_ROOT, capture: true });
  if (profiles.code !== 0) {
    console.error("Wrangler-Profile ließen sich nicht lesen.");
    return false;
  }
  const exists = new RegExp(`(^|\\s)${CLOUDFLARE_PROFILE}(\\s|$)`, "m").test(profiles.stdout);
  if (exists && recreate) run("wrangler", ["auth", "delete", CLOUDFLARE_PROFILE], { cwd: REPO_ROOT, capture: true });
  const create = !exists || recreate;
  if (create) {
    log("  Im Browser mit dem Cloudflare-Konto anmelden, das uguroezdamar.com besitzt (nur Lesezugriff auf Konto und Zone).");
    const scopes = ["--scopes", "account:read", "--scopes", "user:read", "--scopes", "zone:read"];
    if (run("wrangler", ["auth", "create", CLOUDFLARE_PROFILE, ...scopes], { cwd: REPO_ROOT }).code !== 0) return false;
  }
  if (run("wrangler", ["auth", "activate", CLOUDFLARE_PROFILE, REPO_ROOT], { cwd: REPO_ROOT, capture: true }).code !== 0) {
    console.error(`Profil '${CLOUDFLARE_PROFILE}' ließ sich nicht an diesen Checkout binden.`);
    return false;
  }
  const state = cloudflareState();
  const undo = () => {
    run("wrangler", ["auth", "deactivate", REPO_ROOT], { cwd: REPO_ROOT, capture: true });
    if (create) run("wrangler", ["auth", "delete", CLOUDFLARE_PROFILE], { cwd: REPO_ROOT, capture: true });
  };
  if (state === "match") return true;
  if (state === "unknown" && (await confirm("  Das Konto ließ sich nicht automatisch prüfen. Gehört es zu uguroezdamar.com?"))) return true;
  undo();
  console.error("Das Cloudflare-Konto ist nicht das von uguroezdamar.com. Das Profil wurde wieder entfernt; mit dem richtigen Konto erneut anmelden.");
  return false;
}

// --- Konten abgleichen -----------------------------------------------------------------------------------------------

function readIdentities(): { reference: string | null; organization: string | null; others: Identity[] } {
  const infisical = parseInfisicalProfile(run("infisical", ["profile", "current"], { capture: true }).stdout);
  const neon = parseNeonEmail(run("neon", ["me", "--output", "json"], { capture: true }).stdout);
  const cloudflare = firstEmail(run("wrangler", ["whoami"], { cwd: REPO_ROOT, capture: true }).stdout);
  return {
    reference: infisical.email,
    organization: infisical.organization,
    others: [
      { service: "Neon", email: neon },
      { service: "Cloudflare", email: cloudflare },
    ],
  };
}

/** Do all logins belong to the same account? Reports the state; the owner decides when they differ. */
async function reconcileAccounts(check: boolean): Promise<boolean> {
  let state = readIdentities();
  const show = () => {
    log(`  Infisical    ${state.reference ?? "?"}${state.organization ? `  (Organisation ${state.organization})` : ""}`);
    for (const identity of state.others) log(`  ${identity.service.padEnd(12)} ${identity.email ?? "Mail nicht lesbar"}`);
  };
  let result = compareIdentities(state.reference, state.others);
  if (result.differing.length === 0) {
    show();
    for (const identity of result.unknown) log(`  ⚠ ${identity.service}: Mail nicht lesbar, Abgleich nicht möglich.`);
    log(result.unknown.length ? "⚠ Abgleich unvollständig: keine Abweichung bei den lesbaren Konten" : "✓ Konten stimmen überein");
    return true;
  }
  show();
  log(`✗ Abweichende Konten: ${result.differing.map((identity) => identity.service).join(", ")}`);
  if (check) return false;
  for (const identity of result.differing) {
    log(`▸ ${identity.service}: mit dem Konto von Infisical neu anmelden.`);
    if (identity.service === "Neon") neonSignIn();
    else await ensureCloudflareProfile(true);
  }
  state = readIdentities();
  result = compareIdentities(state.reference, state.others);
  if (result.differing.length === 0) {
    show();
    log("✓ Konten stimmen überein");
    return true;
  }
  show();
  return confirm("Die Konten weichen weiterhin ab. Trotzdem fortfahren?");
}

function githubNote(): void {
  const remote = run("git", ["remote", "get-url", "origin"], { cwd: REPO_ROOT, capture: true }).stdout.trim();
  const user = run("gh", ["api", "user", "--jq", ".login"], { capture: true });
  const owner = githubOwner(remote);
  if (user.code !== 0 || !owner) return;
  const login = user.stdout.trim();
  log(`  GitHub       ${login}${login.toLowerCase() === owner.toLowerCase() ? "" : `  (⚠ Repository gehört ${owner})`}`);
}

// --- Ablauf ----------------------------------------------------------------------------------------------------------

/**
 * Sets a machine up from whatever state it is in: checks every requirement, installs what is missing, signs in to
 * each service one after the other (the browser opens by itself), compares the accounts and, last, makes the
 * machine a workplace: pairs it, signs a coding CLI in with the owner's plan and connects it. Every step is skipped
 * when it is already done, so the command is safe to repeat.
 * `--check` only reports. Only the non-secret project configuration is written to `.infisical.yaml`.
 */
export async function setup(options: SetupOptions = {}): Promise<number> {
  const check = options.check ?? false;
  const stage = options.stage ?? "dev";
  if (!check && !process.stdin.isTTY) {
    console.error("`pnpm ugur setup` öffnet den Browser und stellt Fragen: in einem eigenen Terminal ausführen (oder `--check` für eine reine Prüfung).");
    return 1;
  }

  let open = 0;
  const run_ = async (step: Step): Promise<boolean> => {
    const outcome = await handle(step, check);
    if (outcome === "open") {
      open += 1;
      return !step.blocking;
    }
    if (outcome === "fixed" && step.restartAfterFix) {
      log(`\n${step.name} wurde installiert. Bitte ein neues Terminal öffnen und \`pnpm ugur setup\` erneut starten.`);
      return false;
    }
    return true;
  };

  section("Werkzeuge");
  for (const step of toolSteps()) {
    if (!(await run_(step))) return open ? 1 : 0;
  }
  refreshPath();

  section("Anmeldungen");
  const logins: Step[] = [
    {
      name: `Infisical: Profil '${INFISICAL_PROFILE}', Projekt und Zugriff auf dev und prod`,
      ok: () => !options.relink && infisicalWorks(),
      fix: () => ensureInfisicalProfile() && linkInfisicalProject(Boolean(options.relink)),
      hint: "pnpm ugur setup",
      blocking: true,
    },
    { name: "Neon angemeldet", ok: neonLoggedIn, fix: neonSignIn, hint: "neon login" },
    {
      name: "Cloudflare: Konto von uguroezdamar.com (nur Lesezugriff)",
      ok: () => ["match", "unknown"].includes(cloudflareState()),
      fix: () => ensureCloudflareProfile(false),
      hint: "pnpm ugur setup",
    },
  ];
  for (const step of logins) {
    if (!(await run_(step))) return 1;
  }

  section("Konten abgleichen");
  if (!(await reconcileAccounts(check))) open += 1;
  if (ghSignedIn()) githubNote();

  section("Prüfung");
  // Without the workplace part: the next section says and does that itself, and "not paired" right before the
  // pairing reads like a failure.
  const report = doctor(stage, { workplace: false });

  if (open && !check) {
    log("\nNicht alles ist eingerichtet. Die Meldungen oben nennen den nächsten Schritt; danach `pnpm ugur setup` erneut starten.");
    return 1;
  }

  if (report && !check) {
    log("\nEs fehlen noch Secrets oder Datenbankangaben (siehe ✗ oben). Nur beim ersten Einrichten des Produkts:\n  pnpm ugur db provision --apply\n  pnpm ugur secrets generate --apply\n  pnpm ugur db migrate");
  }

  section("Arbeitsplatz: Dieser Rechner setzt Tickets selbst um");
  const paired = pairedNodeIds(stage);
  const signedIn = () => paired.some((id) => new CoderVault(id, "").available().length > 0);
  if (check) {
    log(paired.length ? "✓ Gekoppelt" : "✗ Gekoppelt  → pnpm ugur node join --stage " + stage);
    log(signedIn() ? "✓ Coding-CLI mit deinem Abo angemeldet" : "✗ Coding-CLI mit deinem Abo angemeldet  → " + (paired.length ? "pnpm ugur node coder login --stage " + stage : "nach dem Koppeln"));
    log(open || report ? "\nZum Entwickeln fehlt noch etwas (siehe ✗ oben). Ohne --check richtet `pnpm ugur setup` es ein." : "\nZum Entwickeln ist alles da.");
    return open || report ? 1 : 0;
  }
  if (options.skipNode) {
    log("Übersprungen (--skip-node). Später: pnpm ugur node join --stage " + stage);
  } else if (paired.length === 0) {
    log("Drei Schritte: koppeln (der Browser öffnet sich, dort den Code bestätigen, dann eine Passphrase für den Geräteschlüssel festlegen), ein Coding-CLI mit deinem Abo anmelden, verbinden. Der Rechner bleibt verbunden, bis du mit Ctrl+C beendest.");
    return joinNode(stage, undefined);
  } else {
    log("✓ Gekoppelt");
    if (signedIn()) log("✓ Coding-CLI mit deinem Abo angemeldet");
    else if (paired.length === 1 && (await confirm("Noch kein Coding-CLI angemeldet: Ohne nimmt der Rechner kein Ticket. Jetzt anmelden?"))) await nodeCoder(stage, "login");
    else log("✗ Kein Coding-CLI angemeldet  → pnpm ugur node coder login --stage " + stage);
  }

  log(`
Fertig. Als Nächstes:
  pnpm ugur node start --stage ${stage}     diesen Rechner als Arbeitsplatz verbinden (läuft, bis du mit Ctrl+C beendest)
  pnpm dev:all                        Site (3100) und Portal (3101) mit dev-Secrets
  pnpm ugur db provision --apply      nur beim allerersten Einrichten des Produkts`);
  return 0;
}
