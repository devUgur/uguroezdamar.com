/** Installed skills as the agents API serves them (apps/api/src/skills/, ADR 0068). */

export type Severity = "critical" | "warning" | "info";

export interface Finding {
  severity: Severity;
  rule: string;
  file: string;
  line: number;
  message: string;
  excerpt?: string;
}

export interface RemovedFile {
  path: string;
  reason: string;
}

export interface SkillSource {
  owner: string;
  repo: string;
  ref: string;
  path: string;
  commit: string;
  treeSha: string;
  license: string | null;
}

/** POST /api/skills/preview: one skill, cleaned and checked, or a choice when the repository has several. */
export type SkillPreview =
  | {
      kind: "skill";
      source: SkillSource;
      skill: { name: string; description: string };
      files: { path: string; bytes: number }[];
      removed: RemovedFile[];
      findings: Finding[];
      counts: Record<Severity, number>;
      blocked: boolean;
      contentHash: string;
      bytes: number;
    }
  | {
      kind: "choose";
      source: Pick<SkillSource, "owner" | "repo" | "ref" | "commit">;
      choices: { name: string; path: string }[];
    };

export interface InstalledSkill {
  id: string;
  agentId: string | null;
  projectId: string | null;
  enabled: boolean;
  steps: Record<string, boolean>;
  name: string;
  description: string;
  source: {
    owner: string;
    repo: string;
    path: string;
    ref: string;
    url: string;
    license: string | null;
  };
  version: {
    commit: string;
    treeSha: string;
    contentHash: string;
    files: number;
    bytes: number;
    findings: Finding[];
    removed: RemovedFile[];
    createdAt: number;
  };
  createdBy: string | null;
  createdAt: number;
}

export interface BuiltinSkill {
  id: string;
  description: string;
  roles: string[];
  steps: string[];
}

export interface SkillsOverview {
  installs: InstalledSkill[];
  steps: { id: string; label: string }[];
  builtin: BuiltinSkill[];
}

export interface Named {
  id: string;
  name: string;
}

export interface SkillsPageData {
  data: SkillsOverview | null;
  team: Named[];
  projects: Named[];
  /** The employee the page is filtered to; null shows every install. */
  agentId: string | null;
  /** The project the page shows (structure plan 3.5); null: every project. */
  scope: string | null;
  canManage: boolean;
  error: string | null;
}
