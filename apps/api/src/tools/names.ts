/**
 * The names of all tools, without their code (ADR 0056, A2). Agents name their tools with these, so a typo is a type
 * error; the tools themselves live in tools/*.ts, and tests/api-tool-contract.test.ts keeps both lists equal.
 * No imports here: agents and tools both depend on this file, never on each other through it.
 */
export const TOOL_NAMES = [
  "repo_list_files",
  "repo_read_file",
  "repo_search_code",
  "repo_commit_files",
  "repo_open_pull_request",
  "repo_list_pull_requests",
  "repo_read_pull_request",
  "repo_check_status",
  "repo_diff",
  "ci_logs",
  "projects_list",
  "github_repositories_list",
  "project_register",
  "repo_create",
  "memory_save",
  "knowledge_search",
  "memory_update",
  "graph_neighbors",
  "skill_read",
  "sandbox_run",
  "preview_deploy",
  "code_verify",
  "tasks_list",
  "task_create",
  "task_refine",
  "ask_owner",
  "sprint_propose",
  "project_profile",
  "plan_submit",
  "initiative_start",
  "plan_revise",
  "team_status",
  "situation",
  "offer_choices",
  "delegate",
  "work_amend",
  "project_manage",
  "ticket_control",
  "team_settings",
  "approvals_decide",
] as const;

export type ToolName = (typeof TOOL_NAMES)[number];
