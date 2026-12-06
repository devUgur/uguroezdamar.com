/** Shapes of the agent API's usage routes (apps/api/src/usage, work/limits.ts, models/accounts.ts). */
export interface UsageTotals {
  costUsd: number;
  /** What the same calls would have cost without the prompt cache. */
  uncachedUsd: number;
  tokensIn: number;
  tokensOut: number;
  cacheReadTokens: number;
  calls: number;
  errors: number;
  avgLatencyMs: number | null;
}

export interface UsageGroup extends UsageTotals {
  key: string | null;
  label: string | null;
  costPerDay: number[];
  parts: { key: string; label: string; costUsd: number; calls: number; tokensIn: number; tokensOut: number }[];
}

export interface UsageDay extends UsageTotals {
  day: string;
}

export interface AgentBudget {
  agentId: string;
  agent: string;
  budgetUsd: number;
  /** "own": set for this employee; "role": the default it was created with. */
  source: "own" | "role";
  spentUsd: number;
  ratio: number;
  warning: boolean;
}

export interface RuntimeLimit {
  key: string;
  label: string;
  value: number;
  unit: string;
  effect: string;
}

/** GET /api/limits: the owner's limits, the defaults of the code and today's state. Null means "default". */
export interface WorkLimits {
  defaults: { tenant: { dailyUsd: number; ticketUsd: number; maxParallel: number }; project: { dailyUsd: number | null; ticketUsd: number | null; maxParallel: number } };
  tenant: { dailyUsd: number | null; ticketUsd: number | null; maxParallel: number | null; version: number };
  projects: { projectId: string; dailyUsd: number | null; ticketUsd: number | null; maxParallel: number | null; version: number }[];
  today: { spentUsd: number; runningTickets: number; byProject: Record<string, number> };
  agents: AgentBudget[];
  runtime: RuntimeLimit[];
}

/** GET /api/providers/accounts: what providers say about the account behind the key. */
export interface ProviderAccount {
  providerId: string;
  account: { usable: boolean; currency: string; balance: number | null; spent: { today: number | null; month: number | null } | null; limit: number | null } | null;
  error: string | null;
}

export interface UsageSummary {
  filter: { from: number; to: number };
  days: string[];
  totals: UsageTotals;
  runs: { runs: number; running: number };
  byDay: UsageDay[];
  byAgent: UsageGroup[];
  byModel: UsageGroup[];
  byProject: UsageGroup[];
  byProvider: UsageGroup[];
  budgets: AgentBudget[];
}

export interface ModelCallRow {
  id: number;
  ts: number;
  runId: string | null;
  agentId: string | null;
  agent: string | null;
  projectId: string | null;
  step: number | null;
  alias: string | null;
  provider: string;
  model: string;
  status: "ok" | "error";
  tokensIn: number;
  tokensOut: number;
  cacheReadTokens: number;
  cacheWriteTokens: number;
  inputUsdPerM: number;
  outputUsdPerM: number;
  cacheReadUsdPerM: number | null;
  priceSource: string;
  priceTier: string | null;
  costUsd: number;
  uncachedUsd: number;
  latencyMs: number | null;
  firstTokenMs: number | null;
  keySource: string | null;
  strictPolicy: number;
  error: string | null;
  attempts?: string[];
}

export interface RunRow {
  id: string;
  agentId: string;
  agent: string;
  projectId: string | null;
  threadId: string | null;
  taskId: string | null;
  kind: "chat" | "task" | "review";
  status: "running" | "done" | "failed" | "stopped" | "step_limit";
  startedAt: number;
  endedAt: number | null;
  steps: number;
  modelCalls: number;
  toolCalls: number;
  tokensIn: number;
  tokensOut: number;
  costUsd: number;
  outcome: string | null;
}

export interface ToolCallRow {
  id: number;
  ts: number;
  step: number | null;
  tool: string;
  argsPreview: string | null;
  ok: number;
  approvalId: string | null;
  durationMs: number | null;
  resultPreview: string | null;
}

export interface RunTrace {
  run: RunRow;
  modelCalls: ModelCallRow[];
  toolCalls: ToolCallRow[];
}

export interface FilterOption {
  id: string;
  label: string;
}

/** Filter as it travels in the page's query string. */
export interface UsageQuery {
  from?: string;
  to?: string;
  project?: string;
  agent?: string;
  provider?: string;
  model?: string;
}

/** The owner's rules for the plans on the machines (GET /api/usage/quota/policy, ADR 0059 Z2). Version 0: the defaults. */
export interface PlanRules {
  reservePercent: number;
  windowStartHour: number;
  windowHours: number;
  timeZone: string;
  version: number;
}
