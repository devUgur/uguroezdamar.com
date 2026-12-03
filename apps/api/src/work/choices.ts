import type { Env } from "../env.ts";
import { NEXT_KINDS, type NextKind, type NextStep } from "./situation.ts";

/**
 * The choice under an answer (flow-plan.md, K4): two to five next steps, one of them recommended, and Ugur can always
 * write his own. An agent offers them with the tool `offer_choices` in the same turn as its answer, so it costs no
 * extra model round. When it read the situation and offered nothing, the platform takes the situation's next steps.
 * Stored with the `message` event, like the origin; the office shows the choice under the newest answer only.
 */
export const CHOICES_TOOL = "offer_choices";

export interface NextOption {
  label: string;
  /** One sentence: why this, or what happens then. */
  detail?: string;
  recommended?: true;
  /** What the office can do itself with one click; without it the label is sent as Ugur's message. */
  action?: NextAction;
}

/** What the target is, so that the office opens the right place: an initiative, a ticket, a project's goal or a sprint. */
export const TARGET_KINDS = ["initiative", "ticket", "goal", "sprint"] as const;
export type TargetKind = (typeof TARGET_KINDS)[number];

/**
 * What only the platform offers, in its notes about delegated work (orchestration plan O2), never an agent: open the
 * conversation of the role that works on it, run the waiting step again, stop it, hand a quick job to the team,
 * approve a plan.
 */
export const PLATFORM_KINDS = ["conversation", "retry", "cancel", "team", "approve_plan"] as const;
export type PlatformKind = (typeof PLATFORM_KINDS)[number];

export interface NextAction {
  kind: NextKind | PlatformKind;
  projectId: string;
  targetId?: string;
  /** Set by the platform, never by the agent: what targetId names. */
  on?: TargetKind;
}

export const MIN_OPTIONS = 2;
export const MAX_OPTIONS = 5;
const LABEL_CHARS = 120;
const DETAIL_CHARS = 200;
export const QUESTION_CHARS = 140;

/** Trimmed, without repeats, two to five, exactly one recommended (the first, unless another is marked). */
export function normalizeOptions(raw: readonly { label: string; detail?: string | undefined; recommended?: boolean | undefined; action?: NextOption["action"] | undefined }[]): NextOption[] {
  const seen = new Set<string>();
  const options: NextOption[] = [];
  for (const entry of raw) {
    const label = entry.label.replace(/\s+/g, " ").trim().slice(0, LABEL_CHARS);
    const key = label.toLowerCase();
    if (!label || seen.has(key)) continue;
    seen.add(key);
    const detail = entry.detail?.replace(/\s+/g, " ").trim().slice(0, DETAIL_CHARS);
    options.push({ label, ...(detail ? { detail } : {}), ...(entry.recommended ? { recommended: true as const } : {}), ...(entry.action ? { action: entry.action } : {}) });
    if (options.length === MAX_OPTIONS) break;
  }
  if (options.length < MIN_OPTIONS) return [];
  const marked = options.findIndex((option) => option.recommended);
  return options.map((option, index) => {
    const { recommended: _recommended, ...rest } = option;
    return index === (marked === -1 ? 0 : marked) ? { ...rest, recommended: true as const } : rest;
  });
}

/** The situation's next steps as a choice: its order is the platform's recommendation. */
export function optionsFromSituation(steps: readonly NextStep[]): NextOption[] {
  return normalizeOptions(
    steps.map((step) => ({
      label: step.label,
      detail: step.detail,
      action: { kind: step.kind, projectId: step.projectId, ...(step.targetId ? { targetId: step.targetId } : {}), ...(step.on ? { on: step.on } : {}) },
    })),
  );
}

/** What each kind acts on; kinds missing here act on the project alone. */
const TARGETS: Partial<Record<NextAction["kind"], readonly TargetKind[]>> = {
  answer_questions: ["initiative", "goal"],
  accept: ["initiative", "ticket", "goal"],
  unblock: ["ticket"],
  start_task: ["ticket"],
  start_sprint: ["sprint"],
};

/** What a ticket row is: a ticket, an initiative, or the initiative of a project's goal (onboarding). */
async function targetOf(env: Env, tenantId: string, projectId: string, targetId: string, sprint: boolean): Promise<TargetKind | null> {
  if (sprint) {
    const row = await env.DB.prepare("SELECT 1 FROM sprints WHERE tenant_id = ? AND id = ? AND project_id = ?").bind(tenantId, targetId, projectId).first();
    return row ? "sprint" : null;
  }
  const task = await env.DB.prepare("SELECT kind FROM tasks WHERE tenant_id = ? AND id = ? AND project_id = ?").bind(tenantId, targetId, projectId).first<{ kind: string }>();
  if (!task) return null;
  if (task.kind !== "initiative") return "ticket";
  const flow = await env.DB.prepare("SELECT kind FROM workflow_runs WHERE tenant_id = ? AND task_id = ? ORDER BY created_at DESC LIMIT 1").bind(tenantId, targetId).first<{ kind: string }>();
  return flow?.kind === "onboarding" ? "goal" : "initiative";
}

/**
 * An action an agent attached to an option, checked against this tenant's data and completed with what its target is.
 * An option with a wrong action would do the wrong thing with one click, so it is refused with the reason.
 */
export async function resolveAction(env: Env, tenantId: string, action: Omit<NextAction, "on">): Promise<{ action: NextAction } | { problem: string }> {
  const project = await env.DB.prepare("SELECT 1 FROM projects WHERE tenant_id = ? AND id = ? AND status = 'active'").bind(tenantId, action.projectId).first();
  if (!project) return { problem: `Projekt „${action.projectId}“ gibt es nicht.` };
  const allowed = TARGETS[action.kind];
  if (!allowed) return { action: { kind: action.kind, projectId: action.projectId } };
  if (!action.targetId) return { problem: `${action.kind} braucht target (die ID aus situation).` };
  const on = await targetOf(env, tenantId, action.projectId, action.targetId, action.kind === "start_sprint");
  if (!on) return { problem: `${action.targetId} gehört nicht zu „${action.projectId}“.` };
  if (!allowed.includes(on)) return { problem: `${action.kind} passt nicht zu ${action.targetId} (${on}).` };
  return { action: { ...action, targetId: action.targetId, on } };
}

/** A stored choice read back; anything that does not look like one is dropped. */
export function storedOptions(value: unknown): NextOption[] | undefined {
  if (!Array.isArray(value)) return undefined;
  const options = value.flatMap((entry): NextOption[] => {
    if (!entry || typeof entry !== "object") return [];
    const { label, detail, recommended, action } = entry as Record<string, unknown>;
    if (typeof label !== "string" || !label) return [];
    const target = action && typeof action === "object" ? (action as Record<string, unknown>) : null;
    const valid = target && (NEXT_KINDS.includes(target.kind as NextKind) || PLATFORM_KINDS.includes(target.kind as PlatformKind)) && typeof target.projectId === "string";
    const on = valid && TARGET_KINDS.includes(target.on as TargetKind) ? { on: target.on as TargetKind } : {};
    const read: NextAction | null = valid ? { kind: target.kind as NextAction["kind"], projectId: target.projectId as string, ...(typeof target.targetId === "string" ? { targetId: target.targetId } : {}), ...on } : null;
    return [
      {
        label,
        ...(typeof detail === "string" && detail ? { detail } : {}),
        ...(recommended === true ? { recommended: true as const } : {}),
        ...(read ? { action: read } : {}),
      },
    ];
  });
  return options.length ? options : undefined;
}
