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

export interface Quality {
  days: number;
  implementations: ScoreGroup[];
  reviews: { model: string; steps: number; pass: number; changes: number; human: number; none: number }[];
  misses: Miss[];
  scores: { agentId: string; scorer: string; mean: number; steps: number }[];
}
