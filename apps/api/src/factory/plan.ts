import type { Env } from "../env.ts";
import { GithubAccessError } from "../github/app.ts";
import { allowedOwnersFor } from "../github/tenants.ts";
import { digest } from "../nodes/routes.ts";
import { isMode, type Mode, MODE_LABEL } from "../policy/mode.ts";
import { isProfileId, type ProfileId, PROFILES } from "../profiles/catalog.ts";
import { OWNER_TENANT } from "../tenancy.ts";
import { effectiveLimits } from "../work/limits.ts";
import { BLUEPRINTS, type BlueprintId, blueprintsFor, DEV_BRANCH, devWorker, isBlueprintId, WORKFLOW_TAG } from "./blueprints.ts";
import { FactoryError, findRepository, githubAccount, workflowPublished } from "./providers.ts";
import type { Provider, ResourceKind } from "./store.ts";
import { groupNames, listGroups } from "./vault.ts";

/**
 * The plan of a new project (project factory plan, "Plan, Freigabe, Ausführung"; ADR 0072): from Ugur's answers to
 * the list of what will exist, what it costs and what is missing for it, before anything is created. He approves the
 * plan as a whole, once; the approval is of its hash, so a plan that changed is a new question.
 */
export interface ProjectSpec {
  /** Ugur's sentence: what is to come into being. It becomes the wish the team writes the goal from. */
  wish: string;
  name: string;
  /** Name of the repository, and the start of the Worker's name. */
  slug: string;
  profile: ProfileId;
  blueprint: BlueprintId;
  private: boolean;
  /** The mode the project starts in (structure plan SD3: from the factory "Selbstständig", unless he says otherwise). */
  mode: Mode;
  /** Shared variable groups of the vault to attach, by id. */
  groups: string[];
}

export const STEP_LABEL = {
  repository: "Repository anlegen",
  access: "Zugang des Teams prüfen",
  project: "Projekt in der Plattform anlegen",
  variables: "Variablen aus dem Tresor anhängen",
  scaffold: "Startdateien, Manifest und Ablauf committen",
  goal: "Ziel beginnen",
  mode: "Betriebsart setzen",
  dev: "Auf die Dev-Adresse warten",
} as const;
export type ProvisionStep = keyof typeof STEP_LABEL;

export interface PlanResource {
  kind: ResourceKind;
  provider: Provider;
  name: string;
  text: string;
}

export interface PlanProblem {
  text: string;
  /** Without this the run would fail: the plan cannot be approved until it is solved. */
  blocks: boolean;
}

export interface ProvisionPlan {
  account: string;
  repo: string;
  /** Where the deploy workflow fetches the project's variables. */
  vault: string;
  blueprint: { id: BlueprintId; label: string; environment: boolean };
  mode: { id: Mode; label: string };
  groups: { id: string; name: string }[];
  resources: PlanResource[];
  steps: { id: ProvisionStep; label: string }[];
  costs: string[];
  problems: PlanProblem[];
}

export const DEFAULT_MODE: Mode = "autonomous";
const WISH_MIN = 10;
const WISH_MAX = 2000;
const SLUG = /^[a-z][a-z0-9-]{0,38}[a-z0-9]$/;
const RESERVED_SLUGS = ["new"];

/** A repository name from a project's name: lower case, German letters written out, at most forty characters. */
export function slugOf(name: string): string {
  const plain = name.toLowerCase().replace(/ä/g, "ae").replace(/ö/g, "oe").replace(/ü/g, "ue").replace(/ß/g, "ss").normalize("NFKD").replace(/[^a-z0-9]+/g, "-");
  return plain.replace(/^[^a-z]+/, "").slice(0, 40).replace(/-+$/, "");
}

/** What the form asks, in order; `when` names the answer a question depends on. The Office renders exactly this. */
export const QUESTIONS = [
  { id: "wish", kind: "text", label: "Was soll entstehen?", hint: "Ein Satz genügt. Das Team schreibt daraus das Ziel und fragt nach, was fehlt." },
  { id: "name", kind: "text", label: "Wie heißt das Projekt?", hint: "Daraus wird der Name des Repositorys." },
  { id: "profile", kind: "choice", label: "Was für ein Projekt ist es?", hint: "Bestimmt, was das Team zuerst fragt und baut." },
  { id: "blueprint", kind: "choice", label: "Womit beginnt es?", hint: "Was die Fabrik anlegt, bevor das Team anfängt.", when: "profile" },
  { id: "private", kind: "yes_no", label: "Privates Repository?", hint: "Öffentlich wird nur, was du hier ausdrücklich so wählst." },
  { id: "groups", kind: "choice", label: "Welche Variablen bekommt es?", hint: "Gruppen aus dem Tresor; die Dev-Umgebung liest daraus ihren Zugang zum Hosting.", when: "blueprint" },
  { id: "mode", kind: "choice", label: "In welcher Betriebsart startet es?", hint: "„Selbstständig“: Das Team arbeitet bis zum Merge nach Dev ohne Klick. Produktion bleibt bei dir." },
] as const;

/** Checks the answers; every fault at once, in Ugur's words. */
export function checkSpec(input: Record<string, unknown>): { spec: ProjectSpec } | { errors: string[] } {
  const errors: string[] = [];
  const wish = typeof input.wish === "string" ? input.wish.trim() : "";
  if (wish.length < WISH_MIN || wish.length > WISH_MAX) errors.push(`Der Satz zum Projekt: ${WISH_MIN} bis ${WISH_MAX} Zeichen.`);
  const name = typeof input.name === "string" ? input.name.trim().replace(/\s+/g, " ") : "";
  if (name.length < 2 || name.length > 60 || /[\p{C}<>"'`\\]/u.test(name)) errors.push("Der Name: 2 bis 60 Zeichen, ohne < > \" ' ` \\ und Steuerzeichen.");
  const slug = typeof input.slug === "string" && input.slug.trim() ? input.slug.trim() : slugOf(name);
  if (!SLUG.test(slug)) errors.push("Der Name des Repositorys: 2 bis 40 Zeichen, klein, Buchstabe am Anfang, nur a-z, 0-9 und Bindestrich.");
  // The project's id is its repository's name, and the Office keeps these paths under /settings/projects for itself.
  else if (RESERVED_SLUGS.includes(slug)) errors.push(`„${slug}“ ist als Name vergeben; wähle einen anderen.`);
  const profile = isProfileId(input.profile) ? input.profile : null;
  if (!profile) errors.push("Die Art des Projekts fehlt oder ist unbekannt.");
  const blueprint = isBlueprintId(input.blueprint) ? input.blueprint : null;
  if (!blueprint) errors.push("Der Bauplan fehlt oder ist unbekannt.");
  else if (profile && !blueprintsFor(profile).some((entry) => entry.id === blueprint)) errors.push(`Der Bauplan „${BLUEPRINTS[blueprint].label}“ passt nicht zu dieser Art von Projekt.`);
  const mode = input.mode === undefined ? DEFAULT_MODE : isMode(input.mode) ? input.mode : null;
  if (!mode) errors.push("Unbekannte Betriebsart.");
  const groups = input.groups === undefined ? [] : Array.isArray(input.groups) && input.groups.every((entry) => typeof entry === "string" && /^[0-9a-f-]{36}$/.test(entry)) ? [...new Set(input.groups as string[])] : null;
  if (!groups) errors.push("Die Variablengruppen sind keine Liste von Gruppen.");
  if (input.private !== undefined && typeof input.private !== "boolean") errors.push("Privat: ja oder nein.");
  if (errors.length || !profile || !blueprint || !mode || !groups) return { errors };
  return { spec: { wish, name, slug, profile, blueprint, private: input.private !== false, mode, groups } };
}

const usd = (value: number) => `${value.toLocaleString("de-DE", { maximumFractionDigits: 2 })} USD`;

/** What the first dev deployment reads from the vault, by name: present when a chosen group holds it for dev. */
async function missingVariables(env: Env, tenantId: string, groups: string[], needs: readonly string[]): Promise<string[]> {
  const held = new Set<string>();
  for (const id of groups) {
    for (const entry of await groupNames(env, tenantId, id)) {
      if (entry.stage === "all" || entry.stage === "development") held.add(entry.name);
    }
  }
  return needs.filter((name) => !held.has(name));
}

/**
 * The plan for these answers, with everything that stands against it. Asks GitHub whose account the repository lands
 * in and whether the name is free; reads names from the vault, never a value.
 */
export async function planProject(env: Env, tenantId: string, spec: ProjectSpec, vault: string): Promise<ProvisionPlan> {
  const blueprint = BLUEPRINTS[spec.blueprint];
  const problems: PlanProblem[] = [];
  if (tenantId !== OWNER_TENANT) problems.push({ text: "Neue Repositories legt die Plattform nur im Konto des Owners an.", blocks: true });

  let account = "";
  try {
    account = await githubAccount(env, tenantId);
  } catch (error) {
    if (!(error instanceof FactoryError) && !(error instanceof GithubAccessError)) throw error;
    problems.push({ text: `GitHub: ${error.message}`, blocks: true });
  }
  const repo = account ? `${account}/${spec.slug}` : spec.slug;
  if (account) {
    if (!(await allowedOwnersFor(env, tenantId)).includes(account.toLowerCase())) problems.push({ text: `Das Konto ${account} ist für die Plattform nicht freigegeben (GITHUB_OWNERS oder eine verbundene GitHub App).`, blocks: true });
    try {
      if (await findRepository(env, tenantId, repo)) problems.push({ text: `Ein Repository ${repo} gibt es schon. Wähle einen anderen Namen, oder verbinde das vorhandene unter Projekte.`, blocks: true });
    } catch (error) {
      if (!(error instanceof FactoryError)) throw error;
      problems.push({ text: error.message, blocks: true });
    }
  }
  const taken = await env.DB.prepare("SELECT name FROM projects WHERE tenant_id = ? AND status = 'active' AND lower(name) = lower(?)").bind(tenantId, spec.name).first<{ name: string }>();
  if (taken) problems.push({ text: `Ein Projekt „${taken.name}“ gibt es schon; zwei gleiche Namen lassen sich im Office nicht unterscheiden.`, blocks: true });

  const known = await listGroups(env, tenantId);
  const groups = spec.groups.flatMap((id) => known.filter((group) => group.id === id).map((group) => ({ id: group.id, name: group.name })));
  if (groups.length !== spec.groups.length) problems.push({ text: "Eine gewählte Variablengruppe gibt es nicht mehr.", blocks: true });
  if (blueprint.environment) {
    if (!env.DEFAULT_REPO) problems.push({ text: "Das Repository der Plattform ist nicht konfiguriert (DEFAULT_REPO); daraus ruft das Projekt seinen Ablauf.", blocks: true });
    else if (account) {
      try {
        if (!(await workflowPublished(env, tenantId, env.DEFAULT_REPO, WORKFLOW_TAG))) {
          problems.push({ text: `Der Ablauf der Plattform ist unter dem Tag ${WORKFLOW_TAG} noch nicht veröffentlicht (${env.DEFAULT_REPO}). Ohne ihn startet im neuen Repository kein Deployment.`, blocks: true });
        }
      } catch (error) {
        if (!(error instanceof FactoryError)) throw error;
        problems.push({ text: error.message, blocks: true });
      }
    }
    const missing = await missingVariables(env, tenantId, groups.map((group) => group.id), blueprint.needs);
    if (missing.length) {
      problems.push({
        text: `Für die Dev-Umgebung fehlt im Tresor: ${missing.join(", ")} (Stufe „Entwicklung“ oder „Alle“). Lege sie in eine Variablengruppe und wähle die Gruppe hier, sonst scheitert das erste Deployment.`,
        blocks: true,
      });
    }
  }

  const resources: PlanResource[] = [
    { kind: "repository", provider: "github", name: repo, text: `${spec.private ? "Privates" : "Öffentliches"} Repository mit README${blueprint.environment ? `; die Startdateien kommen auf den Branch ${DEV_BRANCH}` : ""}.` },
    { kind: "project", provider: "platform", name: spec.name, text: `Projekt der Art „${PROFILES[spec.profile].label}“ mit eigenem Ticket-Kürzel, Ziel und Team.` },
  ];
  if (groups.length) resources.push({ kind: "variables", provider: "platform", name: "Variablengruppen", text: `Angehängt: ${groups.map((group) => group.name).join(", ")}. Die Werte bleiben im Tresor; der Ablauf des Projekts holt sie zur Laufzeit.` });
  if (blueprint.environment) resources.push({ kind: "worker", provider: "cloudflare", name: devWorker(spec.slug), text: "Worker der Dev-Umgebung auf workers.dev, angelegt vom ersten Lauf des Ablaufs; Vorschauen je Pull Request laufen unter ihm." });

  const order: ProvisionStep[] = ["repository", "access", "project", "variables", "scaffold", "goal", "mode", "dev"];
  const steps = order
    .filter((id) => (id === "variables" ? groups.length > 0 : id === "scaffold" || id === "dev" ? blueprint.environment : true))
    .map((id) => ({ id, label: STEP_LABEL[id] }));

  const limits = await effectiveLimits(env, tenantId, null);
  const costs = [
    `GitHub: ein ${spec.private ? "privates" : "öffentliches"} Repository${account ? ` im Konto ${account}` : ""}, ohne Kauf.`,
    ...(blueprint.environment
      ? [
          "Cloudflare: ein Worker im Konto der Plattform auf workers.dev. Keine Domain, kein Kauf; er zählt gegen die Grenzen des Plans dieses Kontos.",
          `GitHub Actions: Jeder Push auf ${DEV_BRANCH} und jeder Pull Request startet einen Lauf von wenigen Minuten${spec.private ? "; bei einem privaten Repository zählt er gegen die Minuten des Kontos" : ""}.`,
        ]
      : []),
    `Arbeit des Teams: Sie beginnt mit dem Ziel und bleibt unter deinen Limits, höchstens ${usd(limits.tenantDailyUsd)} am Tag über alle Projekte und ${usd(limits.ticketUsd)} je Ticket.`,
    "Produktion ist nicht Teil dieses Plans: Sie entsteht erst mit einem Pull Request nach main, den du freigibst.",
  ];
  return {
    account,
    repo,
    vault,
    blueprint: { id: blueprint.id, label: blueprint.label, environment: blueprint.environment },
    mode: { id: spec.mode, label: MODE_LABEL[spec.mode] },
    groups,
    resources,
    steps,
    costs,
    problems,
  };
}

/**
 * What the approval is of: the answers and what they create, where. Problems and costs are not part of it, since a
 * problem that was solved changes nothing about what Ugur agreed to.
 */
export function planHash(spec: unknown, plan: { repo?: string; resources: { kind: string; provider: string; name: string }[] }): Promise<string> {
  return digest(JSON.stringify({ spec, repo: plan.repo ?? null, resources: plan.resources.map((entry) => [entry.kind, entry.provider, entry.name]), workflow: WORKFLOW_TAG }));
}
