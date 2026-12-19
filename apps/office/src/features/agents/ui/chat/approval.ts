import type { Approval } from "../../types";

/** What the agents call their actions, in Ugur's words. */
export const ACTION_LABEL: Record<string, string> = {
  repo_commit_files: "Commit",
  repo_open_pull_request: "Pull Request",
  preview_deploy: "Preview veröffentlichen",
  project_register: "Repository freigeben",
  repo_create: "Repository anlegen",
};

/** The API adds the rule that asked as the last warning (apps/api, policy/engine.ts): "Regel: …". */
const RULE = "Regel: ";

/** Why this needs Ugur: the rule that asked, without its prefix; null for an older record. */
export function ruleOf(approval: Pick<Approval, "warnings">): string | null {
  const rule = approval.warnings.find((warning) => warning.startsWith(RULE));
  return rule ? rule.slice(RULE.length) : null;
}

/** The warnings that are warnings: the rule is no danger, it is the reason. */
export function dangersOf(approval: Pick<Approval, "warnings">): string[] {
  return approval.warnings.filter((warning) => !warning.startsWith(RULE));
}

/** The branch the action writes to or opens from, as the preview shows it. */
export function branchOf(approval: Pick<Approval, "preview">): string | null {
  return approval.preview?.branch ?? null;
}
