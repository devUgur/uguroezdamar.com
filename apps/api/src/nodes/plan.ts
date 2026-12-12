import type { Env } from "../env.ts";
import { emit } from "../events.ts";
import { isProfileId, isStage, isVersioning } from "../profiles/catalog.ts";
import { projectProfile, setProjectProfile } from "../projects/policy.ts";
import { filePlan } from "../work/file-plan.ts";
import { PLAN_DRAFT, type PlanDraft, planProblems } from "../workflow/plan-draft.ts";

/**
 * Planning on a machine (ADR 0058, B3): the planning step goes to the coding CLI of a paired machine, on the owner's
 * subscription and its strongest model, as a question that changes nothing. The CLI reads the checkout and ends its
 * answer with the whole plan as one JSON block; the platform checks it as plan_submit would and files it. A machine
 * cannot call tools, so whatever it cannot answer goes back to the cloud planner, which can ask Ugur.
 */
export const PLAN_SECONDS = 20 * 60;
/** Planning is the hard thinking: the tier the owner's strongest model stands for (Claude Code: Opus). */
export const PLAN_TIER = "large" as const;
/** A node returns at most this much of its answer (24.000 characters, cut from the front); the block has to fit. */
export const PLAN_ANSWER_CHARS = 20_000;

const PLAN_BLOCK = /```plan\s*\n([\s\S]*?)```/;

/**
 * What the CLI is told on top of the planning step's own prompt: the plan as a block instead of plan_submit, in the
 * shape of PLAN_DRAFT, written out by hand because a JSON Schema of it would cost three times as many characters.
 */
export function machinePlanRules(machine: string): string {
  return [
    `Du planst auf dem Rechner „${machine}“ in einem frischen Checkout des Projekts. Lies Repository, AGENTS.md, PRODUCT.md (das Ziel, falls vorhanden) und gültige ADRs, bevor du planst. Ändere keine Dateien; was du änderst, wird verworfen.`,
    "Du hast hier keine Werkzeuge der Plattform: kein plan_submit, kein ask_owner, kein project_profile, kein tasks_list. Stattdessen:",
    "- Schreibe zuerst die Zusammenfassung für Ugur (höchstens 3.000 Zeichen, mit „Übergabe:“ am Ende).",
    "- Schließe mit genau einem Block ```plan und einer Zeile kompaktem JSON ohne Einrückung, danach nichts mehr. Antwort samt Block höchstens 20.000 Zeichen: Beschreibungen knapp, aber vollständig.",
    'Form: {"profile"?:{"profile":"web-app|mobile-app|game|library|service|website","stage":"idea|mvp|v1|maintenance","versioning":"semver|continuous"},"epics":[{"key","title","goal","tickets":[{"key","title","kind":"story|task","description","acceptanceCriteria":["…"],"claims":[{"when","then","evidence":"test|command|response|code","with"}],"points":0.5-5,"priority"?:"low|normal|high|urgent","dependsOn"?:["key"],"areas":["pfad/"],"serves"?:"Meilenstein und Kriterium","enabler"?:true}]}],"sprints":[{"name","goal","tickets":["key"]}]}',
    "Jedes Ticket nennt in serves, auf welchen Meilenstein und welches Abnahmekriterium aus PRODUCT.md oder dem Wunsch es einzahlt. Arbeit am Repository selbst (nur CI, Konfiguration, Aufräumen oder Doku dazu) trägt enabler: true: höchstens eine je Sprint und ein Viertel des Plans, kein Sprint nur daraus. Das Prüfskript legt die Plattform selbst an; plane dafür kein Ticket.",
    "claims: je Ticket 1 bis 7 Prüfaussagen, die das Team am Ende selbst belegt: when (Situation), then (was gilt), evidence und with (welcher Test, Befehl, welche Adresse oder Datei).",
    "Schlüssel höchstens 24 Zeichen und eindeutig. Jedes Ticket liegt in genau einem Sprint, höchstens 20 je Sprint; eine Abhängigkeit liegt im selben oder einem früheren Sprint. „profile“ nur, wenn das Projekt noch keins hat.",
    "Fehlt etwas, ohne das kein sinnvoller Plan möglich ist, schreibe keinen Block, sondern deine Fragen an Ugur mit je einem Vorschlag: Dann plant die Cloud weiter und stellt sie.",
  ].join("\n");
}

export interface MachinePlan {
  /** The answer without the block: the summary Ugur reads and the step keeps as its artifact. */
  text: string;
  plan: PlanDraft | null;
  profile: { profile: string; stage?: string; versioning?: string } | null;
  /** Why the block could not be used; empty when there is a plan. */
  problems: string[];
}

/** The plan a CLI ended its answer with, checked like plan_submit's input. */
export function planIn(answer: string): MachinePlan {
  const match = PLAN_BLOCK.exec(answer);
  if (!match) return { text: answer.trim(), plan: null, profile: null, problems: ["Kein Plan-Block in der Antwort."] };
  const text = `${answer.slice(0, match.index)}${answer.slice(match.index + match[0].length)}`.trim();
  let raw: unknown;
  try {
    raw = JSON.parse(match[1] ?? "");
  } catch {
    return { text, plan: null, profile: null, problems: ["Der Plan-Block ist kein gültiges JSON (abgeschnitten oder fehlerhaft)."] };
  }
  const parsed = PLAN_DRAFT.safeParse(raw);
  if (!parsed.success) {
    return { text, plan: null, profile: null, problems: parsed.error.issues.slice(0, 8).map((issue) => `${issue.path.join(".") || "Plan"}: ${issue.message}`) };
  }
  const problems = planProblems(parsed.data);
  return { text, plan: problems.length ? null : parsed.data, profile: profileIn(raw), problems };
}

function profileIn(raw: unknown): MachinePlan["profile"] {
  const value = (raw as { profile?: Record<string, unknown> } | null)?.profile;
  if (!value || !isProfileId(value.profile)) return null;
  return {
    profile: value.profile,
    ...(isStage(value.stage) ? { stage: value.stage } : {}),
    ...(isVersioning(value.versioning) ? { versioning: value.versioning } : {}),
  };
}

/**
 * Whether a planning step may go to a machine: only a fresh draft. After a revision Ugur may have started tickets of the
 * initiative, and only the cloud planner can list them (tasks_list) so nothing is filed twice.
 */
export async function planDraftEmpty(env: Env, tenantId: string, initiativeId: string): Promise<boolean> {
  const row = await env.DB.prepare(
    "SELECT COUNT(*) AS n FROM tasks t LEFT JOIN tasks p ON p.id = t.parent_id WHERE t.tenant_id = ? AND (t.parent_id = ? OR p.parent_id = ?)",
  ).bind(tenantId, initiativeId, initiativeId).first<{ n: number }>();
  return !row?.n;
}

/**
 * Files the plan of a machine's answer below its initiative, as plan_submit would, and sets the profile it named when
 * the project has none. Returns the step's answer, or the reason the cloud plans instead.
 */
export async function fileMachinePlan(
  env: Env,
  run: { tenantId: string; agentId: string; projectId: string; initiativeId: string },
  answer: string,
): Promise<{ text: string } | { reason: string }> {
  const found = planIn(answer);
  if (!found.plan) return { reason: `Der Rechner hat keinen verwendbaren Plan geliefert: ${found.problems.slice(0, 4).join("; ")}` };
  try {
    const filed = await filePlan(env, { actor: `agent:${run.agentId}`, tenantId: run.tenantId, scopes: [] }, { projectId: run.projectId, initiativeId: run.initiativeId, plan: found.plan });
    if (found.profile && !(await projectProfile(env, run.tenantId, run.projectId)).profile) {
      await setProjectProfile(env, run.tenantId, run.projectId, found.profile);
      await emit(env, { tenantId: run.tenantId, projectId: run.projectId, agentId: run.agentId, type: "project_profile_changed", data: { ...found.profile, by: run.agentId } });
    }
    const sprints = filed.sprints.map((sprint) => `${sprint.name} (${sprint.tickets})`).join(", ");
    return { text: `${found.text}\n\nAuf dem Rechner geplant und angelegt: ${filed.epics} Epics, ${filed.tickets} Tickets; Sprints: ${sprints}.` };
  } catch (error) {
    return { reason: `Der Plan vom Rechner ließ sich nicht anlegen: ${error instanceof Error ? error.message : String(error)}` };
  }
}
