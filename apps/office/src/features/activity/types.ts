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

/** A run as GET /api/usage/runs returns it; the last six fields are missing from an API before ADR 0056. */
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

export interface Activity {
  seats: ActivitySeat[];
  /** Runs since midnight (UTC), newest first. */
  today: ActivityRun[];
  /** The newest runs of the last week. */
  recent: ActivityRun[];
  /** Project names by id. */
  names: Record<string, string>;
  now: number;
  error: string | null;
}
