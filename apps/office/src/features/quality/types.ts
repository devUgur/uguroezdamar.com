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
  /** Tool calls and files read over all runs of the ticket; null on a machine. Missing from an older API. */
  toolCalls?: number | null;
  filesRead?: number | null;
  /** Missing from an API before E16. */
  tokens?: number;
  skillReads?: string[];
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
  meanToolCalls?: number | null;
  meanFilesRead?: number | null;
  /** The skill check (E16); missing from an API before it. */
  withoutSkills?: string[];
  changedSkills?: string[];
  meanTokens?: number | null;
}

/** What a skill is worth: the same cases in a round with it and in one without it (apps/api/src/evaluation/regression.ts, E16). */
export interface SkillCheck {
  skill: string;
  projectId: string;
  withRound: { id: string; label: string };
  withoutRound: { id: string; label: string };
  cases: number;
  firstPass: { with: number; without: number };
  finalPass: { with: number; without: number };
  meanTokens: { with: number; without: number };
  reads: number;
  stale: boolean;
  sameModels: boolean;
}

export interface Regression {
  cases: EvalCase[];
  rounds: Round[];
  limit: number;
  /** Missing from an API before E16. */
  skills?: { id: string; onDemand: boolean }[];
  skillChecks?: SkillCheck[];
}

/** The retrieval collection (apps/api/src/evaluation/retrieval.ts, knowledge plan W1). */
export interface RetrievalCase {
  id: string;
  projectId: string;
  question: string;
  expected: { source: string; indexed: boolean }[];
  status: "proposed" | "confirmed" | "rejected";
  origin: "owner" | "run";
  sourceRunId: string | null;
  createdAt: number;
}

export interface RetrievalScore {
  caseId: string;
  question: string;
  recall: number;
  rank: number | null;
  found: string[];
  missed: string[];
  ms: number;
  vectors: boolean;
  /** With the reranker on: recall and rank of the fused order before it. */
  fusedRecall?: number;
  fusedRank?: number | null;
}

/** Switches of the search per project (knowledge plan W2). */
export interface SearchFeatures {
  rerank: boolean;
  context: boolean;
}

export interface RetrievalRound {
  id: string;
  projectId: string;
  label: string;
  cases: number;
  recallAt8: number | null;
  mrr: number | null;
  meanMs: number | null;
  withVectors: number;
  /** Empty for rounds from before the switches. */
  features: Partial<SearchFeatures>;
  recallFused: number | null;
  mrrFused: number | null;
  results: RetrievalScore[];
  createdAt: number;
}

export interface Retrieval {
  cases: RetrievalCase[];
  rounds: RetrievalRound[];
  /** By project; missing from an API before W2. */
  features?: Record<string, SearchFeatures>;
  limit: number;
  topK: number;
}

/** Rework per ticket (apps/api/src/evaluation/rework.ts, hardening plan H5c). */
export interface Rework {
  tickets: number;
  reworked: number;
  rounds: number;
  meanRounds: number | null;
  list: { taskId: string; title: string; projectId: string | null; status: string; rounds: number; claims: { key: string; failures: number; state: string }[]; at: number }[];
}

export interface Quality {
  days: number;
  /** Missing from an API before H5c. */
  rework?: Rework;
  implementations: ScoreGroup[];
  reviews: { model: string; steps: number; pass: number; changes: number; human: number; none: number }[];
  misses: Miss[];
  scores: { agentId: string; scorer: string; mean: number; steps: number }[];
}
