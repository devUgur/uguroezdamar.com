import type { Readiness, SeatAccount } from "@/src/lib/seat";

/** A workplace as the activity page needs it (GET /api/seats). */
export interface ActivitySeat {
  id: string;
  kind: "node" | "cloud";
  name: string;
  status: "online" | "offline";
  readiness?: Readiness;
  occupant: { name: string };
  capabilities: { containers: boolean; coders: string[]; accounts?: SeatAccount[] } | null;
  jobs: { taskId: string; title: string; projectId: string | null; threadId: string; phase: string | null; status?: "running" | "waiting_approval"; startedAt: number }[];
  /** The conversation the machine's CLI answers right now. */
  answering?: string | null;
}

/** A run as GET /api/usage/runs returns it; the last six fields are missing from an API before ADR 0057. */
export interface ActivityRun {
  id: string;
  agentId: string;
  agent: string;
  projectId: string | null;
  threadId: string | null;
  taskId: string | null;
  kind: string;
  status: string;
  startedAt: number;
  endedAt: number | null;
  steps: number;
  modelCalls: number;
  toolCalls: number;
  tokensIn: number;
  tokensOut: number;
  costUsd: number;
  outcome: string | null;
  seatId?: string | null;
  coder?: string | null;
  account?: string | null;
  accountMode?: "subscription" | "api" | null;
  title?: string | null;
  model?: string | null;
}

/** What one account did in a period: a plan or an API key on the machines, or the cloud's keys as one line. */
export interface AccountUse {
  key: string;
  /** Null for the cloud. */
  coder: string | null;
  mode: "subscription" | "api" | "cloud";
  label: string;
  /** Names of the workplaces that worked under it. */
  seats: string[];
  runs: number;
  running: number;
  failed: number;
  tokensIn: number;
  tokensOut: number;
  costUsd: number;
  activeMs: number;
}

/** One window of a plan account (GET /api/usage/quota, ADR 0059 Z1). Units are dollars at the API list price. */
export interface PlanWindow {
  units: number;
  /** Learned from the plan's earlier "limit"; null until the first. */
  ceiling: number | null;
  /** The plan's own share when measured, else the estimate against the learned ceiling. */
  usedPercent: number | null;
  /** usedPercent is what the plan reported (ADR 0061, R1); missing from an API before it. */
  measured?: boolean;
  startedAt: number | null;
  resetsAt: number | null;
  /** The reset time came from the CLI, not from the platform's own first run. */
  resetKnown: boolean;
}

/** The plan's latest report about its limit (ADR 0061, R1). */
export interface PlanReport {
  status: "allowed" | "warning" | "rejected";
  usedPercent: number | null;
  resetsAt: number | null;
  at: number;
}

/** A plan account with its five-hour window and week, as far as the platform's own runs show it. */
export interface PlanQuota {
  coder: string;
  account: string;
  session: PlanWindow;
  week: PlanWindow;
  hits: number;
  lastHitAt: number | null;
  lastHitWindow: "session" | "week" | null;
  pausedUntil: number | null;
  /** Which classes of work the plan takes now (ADR 0059, Z2); missing from an API before it. */
  gates?: PlanGate[];
  /** Null while no report holds; missing from an API before ADR 0061, R1. */
  limit?: PlanReport | null;
}

export interface PlanGate {
  klass: "P0" | "P1" | "P2" | "P3";
  label: string;
  ok: boolean;
  until: number | null;
  text: string | null;
}

/** The owner's rules for the plans (GET /api/usage/quota/policy). */
export interface PlanPolicy {
  reservePercent: number;
  windowStartHour: number;
  windowHours: number;
  timeZone: string;
  version: number;
}

export interface Activity {
  seats: ActivitySeat[];
  /** The plans' windows; empty before the first run on a plan. */
  quota: PlanQuota[];
  /** Null from an API before ADR 0059, Z2. */
  policy: PlanPolicy | null;
  /** Runs since midnight (UTC), newest first. */
  today: ActivityRun[];
  /** The newest runs of the last week. */
  recent: ActivityRun[];
  /** Project names by id. */
  names: Record<string, string>;
  now: number;
  error: string | null;
}
