export const TASK_TYPES = ["research", "analysis", "architecture", "implementation", "debugging", "testing", "review", "documentation", "infrastructure"] as const;
export type TaskType = typeof TASK_TYPES[number];
export const COMPLEXITIES = ["simple", "standard", "complex", "critical"] as const;
export type Complexity = typeof COMPLEXITIES[number];
export const RISKS = ["low", "medium", "high", "critical"] as const;
export type Risk = typeof RISKS[number];
export const UNCERTAINTIES = ["low", "medium", "high"] as const;
export type Uncertainty = typeof UNCERTAINTIES[number];
export const MODEL_TIERS = ["T0", "T1", "T2", "T3", "T4"] as const;

/** The class one above, for a ticket that came back from QA or ended a round without a result (E11); T4 stays T4. */
export function tierAbove(tier: string | null | undefined): string {
  const index = MODEL_TIERS.indexOf((tier ?? "T2") as (typeof MODEL_TIERS)[number]);
  return MODEL_TIERS[Math.min((index < 0 ? 2 : index) + 1, MODEL_TIERS.length - 1)]!;
}
export type ModelTier = typeof MODEL_TIERS[number];
export const REASONING_LEVELS = ["low", "medium", "high"] as const;
export type ReasoningLevel = typeof REASONING_LEVELS[number];
export const EXECUTION_MODES = ["local", "cloud", "hybrid"] as const;
export type ExecutionMode = typeof EXECUTION_MODES[number];
export const REVIEW_LEVELS = ["none", "standard", "independent"] as const;
export type ReviewLevel = typeof REVIEW_LEVELS[number];

export interface TaskIntelligence {
  taskType: TaskType;
  complexity: Complexity;
  risk: Risk;
  uncertainty: Uncertainty;
  requiredSkills: string[];
  capabilities: string[];
  contextScope: string[];
  modelTier: ModelTier;
  reasoning: ReasoningLevel;
  executionMode: ExecutionMode;
  reviewLevel: ReviewLevel;
  maxInputTokens: number | null;
  maxOutputTokens: number | null;
  maxCostUsd: number | null;
  confidence: number;
  classificationVersion: number;
  manualOverride: boolean;
  effectiveAlias: string;
  escalated: boolean;
  escalatedAt: number | null;
}

const tierAlias: Record<ModelTier, string> = {
  T0: "worker-cheap",
  T1: "worker-cheap",
  T2: "coder",
  T3: "chef-smart",
  T4: "chef-smart",
};

const has = (text: string, words: string[]) => words.some((word) => text.includes(word));

export function classifyTask(input: { title?: unknown; description?: unknown; acceptanceCriteria?: unknown; role?: unknown }): TaskIntelligence {
  const text = [input.title, input.description, input.acceptanceCriteria]
    .filter((value): value is string => typeof value === "string")
    .join("\n")
    .toLowerCase();
  const mechanical = has(text, ["formatier", "rename", "typo", "statusabfrage", "copy"]);
  const simple = has(text, ["zusammenfass", "dokument", "readme", "texte", "recherche", "validier"]);
  const complex = has(text, ["debug", "migration", "implementier", "backend", "datenbank", "integration"]);
  const critical = has(text, ["sicherheits", "security", "architektur", "multi-tenant", "produktion", "critical", "datenschutz"]);

  const taskType: TaskType =
    has(text, ["debug", "fehler"]) ? "debugging"
      : has(text, ["test", "qa"]) ? "testing"
        : has(text, ["review", "prüfung"]) ? "review"
          : has(text, ["architektur", "architecture"]) ? "architecture"
            : has(text, ["recherche", "untersuch"]) ? "research"
              : has(text, ["readme", "dokument"]) ? "documentation"
                : has(text, ["infra", "deployment", "hosting", "cloud"]) ? "infrastructure"
                  : "implementation";

  const complexity: Complexity = critical ? "critical" : complex ? "complex" : mechanical ? "simple" : simple ? "standard" : "standard";
  const risk: Risk = critical ? "critical" : complex ? "medium" : "low";
  const uncertainty: Uncertainty = critical || complex ? "high" : simple ? "low" : "medium";
  const requiredSkills = [
    taskType === "debugging" ? "debugging" : null,
    taskType === "architecture" ? "architecture" : null,
    taskType === "infrastructure" ? "devops" : null,
    has(text, ["datenbank", "migration", "sql"]) ? "database" : null,
    has(text, ["api", "backend", "server"]) ? "backend" : null,
    has(text, ["frontend", "ui", "react", "seite"]) ? "frontend" : null,
  ].filter((value): value is string => Boolean(value));
  const capabilities = [
    has(text, ["tool", "werkzeug"]) ? "tool-calling" : null,
    complex || critical ? "strong-reasoning" : "general",
  ].filter((value): value is string => Boolean(value));
  const contextScope = [has(text, ["repository", "code", "datei"]) ? "repository" : null, has(text, ["projekt"]) ? "project" : null]
    .filter((value): value is string => Boolean(value));

  const modelTier: ModelTier = critical ? "T4" : complex ? "T3" : mechanical ? "T0" : simple ? "T1" : "T2";
  const reasoning: ReasoningLevel = modelTier === "T4" || modelTier === "T3" ? "high" : modelTier === "T2" ? "medium" : "low";
  const executionMode: ExecutionMode = has(text, ["local", "lokal", "offline"]) ? "local" : "cloud";
  const reviewLevel: ReviewLevel = critical ? "independent" : mechanical ? "none" : "standard";
  return {
    taskType,
    complexity,
    risk,
    uncertainty,
    requiredSkills,
    capabilities,
    contextScope,
    modelTier,
    reasoning,
    executionMode,
    reviewLevel,
    // No limits per ticket are derived any more: nothing read them. What a ticket may cost is the owner's limit
    // (work/limits.ts, ticketUsd), which the runtime enforces before every stage.
    maxInputTokens: null,
    maxOutputTokens: null,
    maxCostUsd: null,
    confidence: mechanical ? 0.82 : critical ? 0.72 : 0.68,
    classificationVersion: 1,
    manualOverride: false,
    effectiveAlias: tierAlias[modelTier],
    escalated: false,
    escalatedAt: null,
  };
}

export function effectiveAliasForTier(tier: ModelTier): string {
  return tierAlias[tier];
}
