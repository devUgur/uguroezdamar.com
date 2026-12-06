/** The vault (ADR 0065) as the office shows it: names, stages and origins. A value arrives only on an explicit reveal. */

export const TARGETS = ["development", "preview", "production"] as const;
/** A stage a program runs on. */
export type Target = (typeof TARGETS)[number];
export const VAULT_STAGES = ["all", ...TARGETS] as const;
/** Where a value applies: on one stage, or on all of them unless a stage has its own. */
export type VaultStage = (typeof VAULT_STAGES)[number];

export const STAGE_LABELS: Record<VaultStage, string> = { all: "Alle Stufen", development: "Development", preview: "Preview", production: "Production" };

export const VARIABLE_NAME = /^[A-Z_][A-Z0-9_]{0,127}$/;

export function isVaultStage(value: string | undefined): value is VaultStage {
  return (VAULT_STAGES as readonly string[]).includes(value ?? "");
}

export function isTarget(value: string | undefined): value is Target {
  return (TARGETS as readonly string[]).includes(value ?? "");
}

/** A project or a shared group. */
export interface VariableOwner {
  kind: "project" | "group";
  id: string;
}

export type VariableKind = "secret" | "plain";

export interface VariableEntry {
  name: string;
  stage: VaultStage;
  kind: VariableKind;
  test: boolean;
  version: number;
  note: string | null;
  updatedBy: string | null;
  updatedAt: number;
  /** Only a plain one carries its value. */
  value?: string;
}

export interface VariableOrigin {
  from: "project" | "group";
  stage: VaultStage;
  groupId?: string;
  groupName?: string;
}

export interface MatrixCell {
  origin: VariableOrigin;
  kind: VariableKind;
  test: boolean;
}

export interface MatrixRow {
  name: string;
  /** null: the name has no value on that stage. */
  stages: Record<Target, MatrixCell | null>;
}

export interface AttachedGroup {
  id: string;
  name: string;
  note: string | null;
  variables: number;
}

export interface ProjectVariablesView {
  own: VariableEntry[];
  groups: AttachedGroup[];
  matrix: MatrixRow[];
  limits: { variables: number; valueBytes: number };
}

export interface VariableVersion {
  version: number;
  kind: VariableKind;
  test: boolean;
  createdBy: string | null;
  createdAt: number;
  current: boolean;
  /** null: that version no longer decrypts. */
  sameAsCurrent: boolean | null;
}

export interface ReadToken {
  id: string;
  name: string;
  stage: Target;
  createdAt: number;
  expiresAt: number;
  lastUsedAt: number | null;
  createdBy: string | null;
}

export interface VaultAuditEntry {
  id: number;
  action: string;
  name: string | null;
  stage: string | null;
  actor: string;
  detail: string | null;
  at: number;
}

export interface VariableGroup {
  id: string;
  name: string;
  note: string | null;
  variables: number;
  projects: { id: string; name: string }[];
}

export interface StageDiffRow {
  name: string;
  a: VariableOrigin | null;
  b: VariableOrigin | null;
  /** null: one of the stages has no value. */
  same: boolean | null;
}

export interface StageDiff {
  a: Target;
  b: Target;
  rows: StageDiffRow[];
}

/** One name opened in the page: its entries with the versions kept for each. */
export interface SelectedVariable {
  name: string;
  entries: (VariableEntry & { versions: VariableVersion[] })[];
}

/** Where a value comes from, in a word or two. */
export function originLabel(origin: VariableOrigin, target: Target): string {
  if (origin.from === "group") return `Gruppe ${origin.groupName ?? "?"}`;
  return origin.stage === target ? "eigen" : "von Alle";
}

/** The office's address of the API routes of an owner's variables. */
export function ownerPath(owner: VariableOwner): string {
  return owner.kind === "project" ? `/api/projects/${owner.id}/variables` : `/api/variable-groups/${owner.id}/variables`;
}

/** What one cell of the table Name × Stufe says. */
export type CellView = { state: "own"; entry: VariableEntry } | { state: "inherited"; label: string } | { state: "missing" } | { state: "none" };

export interface NameRow {
  name: string;
  kind: VariableKind;
  test: boolean;
  cells: Record<VaultStage, CellView>;
}

/**
 * The table Name × Stufe. A cell is the owner's own value on that stage, or says where the stage gets its value
 * from (all stages, a group), or that it has none. `matrix` is what a project resolves to; a group has none.
 */
export function nameRows(own: VariableEntry[], matrix?: MatrixRow[]): NameRow[] {
  const names = [...new Set([...own.map((entry) => entry.name), ...(matrix ?? []).map((row) => row.name)])].sort((a, b) => a.localeCompare(b));
  return names.map((name) => {
    const mine = own.filter((entry) => entry.name === name);
    const resolved = matrix?.find((row) => row.name === name);
    const at = (stage: VaultStage) => mine.find((entry) => entry.stage === stage);
    const cell = (target: Target): CellView => {
      const entry = at(target);
      if (entry) return { state: "own", entry };
      const origin = resolved?.stages[target]?.origin;
      if (origin) return { state: "inherited", label: originLabel(origin, target) };
      return !matrix && at("all") ? { state: "inherited", label: "von Alle" } : { state: "missing" };
    };
    const all = at("all");
    const first = mine[0] ?? TARGETS.map((target) => resolved?.stages[target]).find(Boolean);
    return {
      name,
      kind: first?.kind ?? "secret",
      test: mine.some((entry) => entry.test) || TARGETS.some((target) => resolved?.stages[target]?.test),
      cells: { all: all ? { state: "own", entry: all } : { state: "none" }, development: cell("development"), preview: cell("preview"), production: cell("production") },
    };
  });
}
