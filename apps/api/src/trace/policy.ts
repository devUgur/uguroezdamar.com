import type { Env } from "../env.ts";

/**
 * How far Git may move a project's tickets (ADR 0062, N5; plan 14.3, H3). Stored as JSON in projects.trace_policy;
 * what it leaves out or got wrong falls back to the defaults, so an old or broken value never stops the rules.
 *
 * checks says which CI decides a closing: `required` takes the required status checks of the integration branch's
 * protection and rulesets, and all suites with a run when the branch requires none; `all` always takes all suites, so a
 * red preview holds a closing back as well.
 */
export interface TracePolicy {
  closeOn: "merge-green" | "merge" | "off";
  startOn: "branch" | "off";
  requireRef: "warn" | "off" | "required";
  checks: "required" | "all";
}

export const DEFAULT_TRACE_POLICY: TracePolicy = { closeOn: "merge-green", startOn: "branch", requireRef: "warn", checks: "required" };

const OPTIONS = {
  closeOn: ["merge-green", "merge", "off"],
  startOn: ["branch", "off"],
  requireRef: ["warn", "off", "required"],
  checks: ["required", "all"],
} as const satisfies { [K in keyof TracePolicy]: readonly TracePolicy[K][] };

const FIELDS = Object.keys(OPTIONS) as (keyof TracePolicy)[];

/** A stored policy with the defaults for what it leaves out or got wrong. */
export function parseTracePolicy(raw: string | null | undefined): TracePolicy {
  let value: Record<string, unknown> = {};
  try {
    const parsed: unknown = raw ? JSON.parse(raw) : {};
    if (parsed && typeof parsed === "object") value = parsed as Record<string, unknown>;
  } catch {
    // A broken value is the default.
  }
  const policy = { ...DEFAULT_TRACE_POLICY };
  for (const field of FIELDS) {
    if ((OPTIONS[field] as readonly unknown[]).includes(value[field])) Object.assign(policy, { [field]: value[field] });
  }
  return policy;
}

/** Checks a policy change from a request; the full policy or what is wrong. */
export function checkTracePolicy(input: unknown, current: TracePolicy): TracePolicy | { error: string } {
  if (!input || typeof input !== "object") return { error: "Richtlinie als Objekt erwartet." };
  const change = input as Record<string, unknown>;
  const next = { ...current };
  for (const field of FIELDS) {
    if (change[field] === undefined) continue;
    if (!(OPTIONS[field] as readonly unknown[]).includes(change[field])) return { error: `${field}: ${OPTIONS[field].join(" | ")}` };
    Object.assign(next, { [field]: change[field] });
  }
  return next;
}

export interface RuleProject {
  tenantId: string;
  projectId: string;
  repo: string;
  /** dev for dev-first projects, else the default branch: a merge there finishes a ticket, one into main ships it. */
  integration: string;
  policy: TracePolicy;
}

export async function ruleProject(env: Env, tenantId: string, projectId: string): Promise<RuleProject | null> {
  const row = await env.DB.prepare("SELECT repo, default_branch, write_mode, trace_policy FROM projects WHERE tenant_id = ? AND id = ? AND status = 'active'")
    .bind(tenantId, projectId).first<{ repo: string | null; default_branch: string | null; write_mode: string | null; trace_policy: string | null }>();
  if (!row?.repo) return null;
  return {
    tenantId,
    projectId,
    repo: row.repo,
    integration: row.write_mode === "dev-first" ? "dev" : row.default_branch || "main",
    policy: parseTracePolicy(row.trace_policy),
  };
}
