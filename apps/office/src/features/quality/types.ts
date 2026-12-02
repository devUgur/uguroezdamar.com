/** How well the agents work, measured on real work (apps/api/src/evaluation/scorecard.ts). */
export interface ScoreGroup {
  agentId: string;
  model: string;
  place: "cloud" | "machine";
  steps: number;
  accepted: number;
  rework: number;
  owner: number;
  failed: number;
  open: number;
  firstPass: number | null;
  costUsd: number;
  costPerAccepted: number | null;
  meanMinutes: number | null;
}

export interface Miss {
  stepId: string;
  threadId: string;
  taskId: string | null;
  title: string | null;
  projectId: string | null;
  agentId: string;
  model: string;
  outcome: "rework" | "owner" | "failed";
  attempt: number;
  reason: string;
  at: number;
}

/** The regression collection (apps/api/src/evaluation/regression.ts). */
export interface EvalCase {
  id: string;
  projectId: string;
  title: string;
  description: string;
  acceptance: string;
  baseSha: string;
  sourceTaskId: string | null;
  note: string | null;
  active: boolean;
  createdAt: number;
}

export interface CaseResult {
  caseId: string;
  title: string;
  taskId: string;
  outcome: "accepted" | "rework" | "owner" | "failed" | "open";
  passed: boolean;
  attempts: number;
  model: string | null;
  place: "cloud" | "machine" | null;
  costUsd: number;
  minutes: number | null;
  threadId: string | null;
}

export interface Round {
  id: string;
  projectId: string;
  label: string;
  status: "running" | "closed";
  createdAt: number;
  closedAt: number | null;
  results: CaseResult[];
  firstPass: number | null;
  finalPass: number | null;
  costUsd: number;
}

export interface Regression {
  cases: EvalCase[];
  rounds: Round[];
  limit: number;
}

export interface Quality {
  days: number;
  implementations: ScoreGroup[];
  reviews: { model: string; steps: number; pass: number; changes: number; human: number; none: number }[];
  misses: Miss[];
  scores: { agentId: string; scorer: string; mean: number; steps: number }[];
}
