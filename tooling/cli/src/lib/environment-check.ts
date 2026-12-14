import type { Manifest } from "../../../../apps/api/src/environments/manifest.ts";
import { type EnvironmentProfile, PLATFORM_PROFILE, type SecretStore } from "../../../../apps/api/src/environments/profile.ts";

/**
 * Whether this machine can work on a project as its environment profile says (ADR 0074). A project is one or more
 * repositories; each names its project in `.github/platform.json`, one of them carries the profile. The check is
 * pure: what it needs from the machine comes in as `Probe`, so it is tested without a login. It reports names and
 * counts, never a value.
 */
export interface RepoFacts {
  dir: string;
  /** `owner/name` from the remote, or null without one. */
  repo: string | null;
  /** null: the file is missing. */
  manifest: Manifest | { error: string } | null;
}

export interface StoreAnswer {
  /** Names of the variables that have a value. */
  keys: string[];
  /** Whether the store's CLOUDFLARE_ACCOUNT_ID equals an id; the value itself stays inside the probe. */
  cloudflareAccountIs(id: string): boolean;
}

export interface Probe {
  /** The platform's own Cloudflare account, where dev and previews of platform projects run. */
  platformAccount: string;
  /** Reads the store's environment; null when the machine has no access. */
  store(store: Extract<SecretStore, { store: "infisical" }>, environment: string, dir: string): StoreAnswer | null;
  /** Wrangler's own account listing in a checkout; null when Wrangler is missing or not signed in there. */
  wranglerAccounts(dir: string): string | null;
}

export type CheckStage = "dev" | "production";
/** ok true: holds. false: must be fixed. null: stated, not checked. */
export interface CheckLine {
  ok: boolean | null;
  text: string;
  hint?: string;
}
export interface ProjectReport {
  project: string;
  profile: EnvironmentProfile;
  lines: CheckLine[];
}

const label = (repo: RepoFacts) => repo.repo ?? repo.dir;
const short = (id: string) => `${id.slice(0, 8)}…`;
const isManifest = (manifest: RepoFacts["manifest"]): manifest is Manifest => manifest !== null && !("error" in manifest);

function storeLines(profile: EnvironmentProfile, stage: CheckStage, dir: string, key: string | null, probe: Probe): { lines: CheckLine[]; answer: StoreAnswer | null } {
  const secrets = profile.secrets;
  if (secrets.store === "vault") {
    return { lines: [{ ok: null, text: "Variablen: Tresor der Plattform", hint: key ? `pnpm ugur vars list ${key}` : undefined }], answer: null };
  }
  const environment = secrets.stages[stage];
  const answer = probe.store(secrets, environment, dir);
  if (!answer) {
    return { lines: [{ ok: false, text: `Variablen: Infisical ${secrets.domain}, Umgebung ${environment}: kein Zugriff`, hint: `infisical login --domain ${secrets.domain}` }], answer };
  }
  return { lines: [{ ok: answer.keys.length > 0, text: `Variablen: Infisical ${secrets.domain}, Umgebung ${environment}: ${answer.keys.length} mit Wert` }], answer };
}

function accountLines(profile: EnvironmentProfile, dir: string, answer: StoreAnswer | null, probe: Probe): CheckLine[] {
  return Object.entries(profile.accounts).map(([name, account]): CheckLine => {
    const what = `Konto ${name} (${account.provider}, ${account.provider === "cloudflare" ? short(account.id) : account.id})`;
    if (account.provider !== "cloudflare") return { ok: null, text: `${what}: nicht geprüft` };
    if (account.credentials === "secrets") {
      if (!answer) return { ok: false, text: `${what}: Zugang liegt im Tresor, der nicht lesbar ist` };
      const missing = ["CLOUDFLARE_ACCOUNT_ID", "CLOUDFLARE_API_TOKEN"].filter((key) => !answer.keys.includes(key));
      if (missing.length) return { ok: false, text: `${what}: im Tresor fehlt ${missing.join(", ")}` };
      return answer.cloudflareAccountIs(account.id)
        ? { ok: true, text: `${what}: Zugang im Tresor, Konto stimmt` }
        : { ok: false, text: `${what}: CLOUDFLARE_ACCOUNT_ID im Tresor nennt ein anderes Konto` };
    }
    const listing = probe.wranglerAccounts(dir);
    if (listing === null) return { ok: false, text: `${what}: Wrangler ist in ${dir} nicht angemeldet`, hint: "wrangler auth create <profil> && wrangler auth activate <profil> ." };
    return listing.includes(account.id) ? { ok: true, text: `${what}: Wrangler ist mit diesem Konto angemeldet` } : { ok: false, text: `${what}: Wrangler ist hier mit einem anderen Konto angemeldet` };
  });
}

/** Dev and previews of a platform project run in the platform's account: every checkout that delivers a Worker must point there. */
function platformAccountLines(repos: RepoFacts[], probe: Probe): CheckLine[] {
  return repos
    .filter((repo) => isManifest(repo.manifest) && repo.manifest.apps.some((app) => app.target === "cloudflare-workers"))
    .map((repo): CheckLine => {
      const listing = probe.wranglerAccounts(repo.dir);
      if (listing === null) return { ok: false, text: `${label(repo)}: Wrangler ist nicht angemeldet`, hint: "wrangler auth activate uguroezdamar ." };
      return listing.includes(probe.platformAccount)
        ? { ok: true, text: `${label(repo)}: Wrangler zeigt auf das Konto der Plattform (${short(probe.platformAccount)})` }
        : { ok: false, text: `${label(repo)}: Wrangler zeigt auf ein anderes Konto als das der Plattform`, hint: "wrangler auth activate uguroezdamar ." };
    });
}

/** One report per project, in the order the repositories were given. */
export function checkProjects(repos: RepoFacts[], probe: Probe, stage: CheckStage = "dev"): ProjectReport[] {
  const groups = new Map<string, RepoFacts[]>();
  for (const repo of repos) {
    // A repository that names no project stands for itself: one project, one repository.
    const key = isManifest(repo.manifest) && repo.manifest.project ? repo.manifest.project : `(${label(repo)})`;
    groups.set(key, [...(groups.get(key) ?? []), repo]);
  }
  return [...groups].map(([project, members]) => {
    const lines: CheckLine[] = [];
    const named = !project.startsWith("(");
    for (const repo of members) {
      if (repo.manifest === null) lines.push({ ok: false, text: `${label(repo)}: .github/platform.json fehlt` });
      else if ("error" in repo.manifest) lines.push({ ok: false, text: `${label(repo)}: .github/platform.json ist ungültig: ${repo.manifest.error}` });
      else lines.push({ ok: true, text: `${label(repo)}: Manifest gültig, ${repo.manifest.apps.length} ${repo.manifest.apps.length === 1 ? "App" : "Apps"} (${repo.manifest.apps.map((app) => app.id).join(", ")})` });
      if (!repo.repo) lines.push({ ok: null, text: `${repo.dir}: kein GitHub-Remote gefunden` });
    }
    if (!named) lines.push({ ok: null, text: "Nennt kein Projekt: gilt als Projekt mit einem Repository", hint: 'in .github/platform.json: "project": "<KÜRZEL>"' });
    const declaring = members.filter((repo) => isManifest(repo.manifest) && repo.manifest.environment);
    if (declaring.length > 1) lines.push({ ok: false, text: `Das Umgebungsprofil steht in ${declaring.length} Repositories (${declaring.map(label).join(", ")}); es gehört nur ins primäre` });
    const owner = declaring[0];
    const profile = (owner && isManifest(owner.manifest) && owner.manifest.environment) || PLATFORM_PROFILE;
    lines.push({ ok: null, text: owner ? `Umgebungsprofil aus ${label(owner)}: ${profile.mode}, Auslieferung durch ${profile.deploy === "workflow" ? "den Workflow der Plattform" : "das Projekt selbst"}` : "Kein Umgebungsprofil: läuft nach Art der Plattform (Tresor, Workflow, Dev-Konto der Plattform)" });
    if (profile.github) lines.push({ ok: null, text: githubLine(profile.github) });
    const dir = (owner ?? members[0])?.dir ?? ".";
    const store = storeLines(profile, stage, dir, named ? project : null, probe);
    lines.push(...store.lines, ...accountLines(profile, dir, store.answer, probe));
    if (profile.mode === "platform") lines.push(...platformAccountLines(members, probe));
    return { project, profile, lines };
  });
}

export const reportFailed = (reports: ProjectReport[]): boolean => reports.some((report) => report.lines.some((line) => line.ok === false));

/** Which GitHub environment reads which stage of the vault, as the profile declares it (ADR 0079). */
export function githubLine(github: NonNullable<EnvironmentProfile["github"]>): string {
  const parts = [
    github.development ? `Umgebung ${github.development.environment} auf Branch ${github.development.branch} liest development` : null,
    github.production ? `Umgebung ${github.production.environment} auf dem Standard-Branch liest production` : null,
  ].filter(Boolean);
  return `Tresor über GitHub: ${parts.join("; ")}${github.workflow ? `; lesen darf ${github.workflow}` : "; lesen darf der Workflow der Plattform"}`;
}
