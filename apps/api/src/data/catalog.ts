/**
 * What the owner may look at in the agent database (ADR 0050). Every table of the schema is named here; nothing else
 * can be read, so no name from a request ever becomes SQL. A new migration with a new table fails the test until the
 * table has an entry.
 */
export interface DataTable {
  name: string;
  label: string;
  group: DataGroup;
  /** Newest first; a column of the table. */
  order: string;
  /** Rows belong to one tenant; tables without are the platform's own. */
  tenant: boolean;
}

export const DATA_GROUPS = ["Arbeit", "Gespräche", "Verbrauch", "Team", "Projekte", "Wissen", "Infrastruktur", "Zugänge"] as const;
export type DataGroup = (typeof DATA_GROUPS)[number];

const table = (group: DataGroup, name: string, label: string, order: string, tenant = true): DataTable => ({ group, name, label, order, tenant });

export const DATA_TABLES: readonly DataTable[] = [
  table("Arbeit", "tasks", "Aufgaben", "updated_at"),
  table("Arbeit", "task_transitions", "Statuswechsel", "at"),
  table("Arbeit", "task_reviews", "QA-Prüfungen", "created_at"),
  table("Arbeit", "task_outcomes", "Ergebnisse je Aufgabe", "recorded_at"),
  table("Arbeit", "task_dependencies", "Abhängigkeiten", "task_id"),
  table("Arbeit", "task_claims", "Prüfaussagen je Ticket", "created_at"),
  table("Arbeit", "sprints", "Sprints", "created_at"),
  table("Arbeit", "workflow_runs", "Lieferungen", "updated_at"),
  table("Arbeit", "step_scores", "Bewertungen der Ablaufschritte", "created_at"),
  table("Arbeit", "workflow_steps", "Schritte der Lieferungen", "started_at"),
  table("Arbeit", "workflow_waits", "Schritte, die auf einen Rechner warten", "created_at"),
  table("Arbeit", "approvals", "Freigaben", "created_at"),
  table("Arbeit", "planning_artifacts", "Planungsdokumente", "created_at"),
  table("Arbeit", "owner_questions", "Fragen an dich", "created_at"),
  table("Arbeit", "delegations", "Weitergegebene Arbeit", "created_at"),
  table("Gespräche", "threads", "Gespräche", "updated_at"),
  table("Gespräche", "thread_messages", "Nachrichten", "ts"),
  table("Gespräche", "thread_values", "Laufzeitwerte", "thread_key"),
  table("Gespräche", "events", "Ereignisse", "id"),
  table("Gespräche", "scheduled_jobs", "Geplante Läufe", "due_at"),
  table("Verbrauch", "model_calls", "Modellaufrufe", "id"),
  table("Verbrauch", "model_stats", "Gelerntes je Modell", "updated_at"),
  table("Verbrauch", "model_feedback", "QA-Urteile je Modell", "created_at"),
  table("Verbrauch", "usage_daily", "Tagessummen", "day"),
  table("Verbrauch", "coder_quota", "Kontingent der Abos", "updated_at"),
  table("Verbrauch", "coder_usage_hourly", "Abo-Verbrauch je Stunde", "hour"),
  table("Verbrauch", "plan_policy", "Regeln der Abos", "updated_at"),
  table("Verbrauch", "runs", "Läufe", "started_at"),
  table("Verbrauch", "tool_calls", "Werkzeugaufrufe", "id"),
  table("Verbrauch", "work_limits", "Limits", "updated_at"),
  table("Team", "agents", "Mitarbeiter", "created_at", false),
  table("Team", "agent_settings", "Einstellungen der Mitarbeiter", "updated_at"),
  table("Team", "agent_definitions", "Laufzeit-Definitionen", "created_at", false),
  table("Team", "departments", "Abteilungen", "sort_order", false),
  table("Team", "role_profiles", "Rollenprofile", "created_at", false),
  table("Team", "organization_audit", "Änderungen an der Organisation", "created_at", false),
  table("Projekte", "projects", "Projekte", "created_at"),
  table("Projekte", "project_repositories", "Repositories je Projekt", "created_at"),
  table("Projekte", "project_bindings", "Bindungen: Verbindung je Fähigkeit", "updated_at"),
  table("Projekte", "factory_runs", "Projektfabrik: Läufe mit Plan und Freigabe", "created_at"),
  table("Projekte", "project_resources", "Inventar: von der Fabrik angelegte Ressourcen", "created_at"),
  table("Projekte", "deployment_incidents", "Vorfälle: Dev läuft nicht", "opened_at"),
  table("Projekte", "project_policies", "Autonomie je Projekt", "updated_at"),
  table("Projekte", "project_autopilot", "Autopilot je Projekt", "updated_at"),
  table("Projekte", "flow_switches", "Schalter der Abläufe je Projekt", "updated_at"),
  table("Arbeit", "flow_starts", "Von selbst gestartete Abläufe", "created_at"),
  table("Zugänge", "owner_mandates", "Vollmacht des Assistenten", "updated_at"),
  table("Projekte", "autopilot_log", "Schritte des Autopiloten", "created_at"),
  table("Projekte", "project_key_aliases", "Frühere Projektkürzel", "created_at"),
  table("Projekte", "git_commits", "Git: Commits", "committed_at"),
  table("Projekte", "git_refs", "Git: Branches und Tags", "updated_at"),
  table("Projekte", "pull_requests", "Git: Pull Requests", "updated_at"),
  table("Projekte", "work_links", "Git: Bezüge zu Tickets", "created_at"),
  table("Projekte", "git_sync_state", "Git: Einlesen", "updated_at"),
  table("Projekte", "trace_rules", "Git: Regeln", "created_at"),
  table("Projekte", "project_apps", "Apps je Projekt", "updated_at"),
  table("Projekte", "project_manifests", "Manifest .github/platform.json", "read_at"),
  table("Projekte", "environments", "Umgebungen", "updated_at"),
  table("Projekte", "deployments", "Deployments", "created_at"),
  table("Team", "agent_policies", "Grenzen je Mitarbeiter", "updated_at"),
  table("Projekte", "policy_decisions", "Entscheidungen der Regeln", "id"),
  table("Projekte", "previews", "Previews", "updated_at"),
  table("Projekte", "portfolio_projects", "Portfolio-Projekte (ersetzt, ADR 0064)", "updated_at"),
  table("Projekte", "portfolio_project_repositories", "Portfolio: Repositories", "created_at"),
  table("Projekte", "portfolio_audit", "Portfolio: Änderungen", "created_at"),
  table("Wissen", "knowledge_sources", "Wissensquellen", "indexed_at"),
  table("Wissen", "knowledge_chunks", "Wissensabschnitte", "id"),
  table("Wissen", "working_memory", "Arbeitsgedächtnis", "updated_at"),
  table("Wissen", "working_memory_versions", "Arbeitsgedächtnis: Fassungen", "created_at"),
  table("Wissen", "graph_edges", "Wissensgraph: aufgezeichnete Kanten", "created_at"),
  table("Wissen", "memories", "Erinnerungen", "created_at"),
  table("Wissen", "skill_sources", "Skills: Quellen", "created_at"),
  table("Wissen", "skill_versions", "Skills: eingefrorene Stände", "created_at"),
  table("Wissen", "skill_installs", "Skills: installiert je Agent und Projekt", "updated_at"),
  table("Wissen", "skill_install_overrides", "Skills: Schalter je Schritt", "updated_at"),
  table("Infrastruktur", "tool_servers", "Werkzeug-Server", "created_at"),
  table("Arbeit", "eval_cases", "Regression: Aufgaben", "created_at"),
  table("Arbeit", "eval_rounds", "Regression: Runden", "created_at"),
  table("Arbeit", "eval_round_cases", "Regression: Tickets je Runde", "task_id"),
  table("Wissen", "retrieval_cases", "Abrufsammlung: Fragen", "created_at"),
  table("Wissen", "retrieval_rounds", "Abrufsammlung: Runden", "created_at"),
  table("Infrastruktur", "execution_nodes", "Gekoppelte Rechner", "created_at"),
  table("Infrastruktur", "node_enrollments", "Kopplungscodes", "created_at"),
  table("Infrastruktur", "node_enrollment_attempts", "Kopplungsversuche", "window_start", false),
  // Its tenant is empty until the owner decides, so it is read as a table of the platform.
  table("Infrastruktur", "node_link_requests", "Kopplungsanfragen", "created_at", false),
  table("Infrastruktur", "live_presence", "Live-Verbindungen", "updated_at", false),
  table("Zugänge", "mcp_tokens", "MCP-Geräte", "created_at"),
  table("Zugänge", "push_subscriptions", "Benachrichtigungen: Browser", "created_at"),
  table("Arbeit", "push_sent", "Benachrichtigungen: gemeldet", "sent_at"),
  table("Zugänge", "push_keys", "Benachrichtigungen: Schlüssel", "created_at", false),
  table("Infrastruktur", "tenants", "Mandanten", "created_at", false),
  table("Zugänge", "provider_credentials", "Modellschlüssel", "updated_at"),
  table("Zugänge", "variables", "Tresor: Variablen", "updated_at"),
  table("Zugänge", "variable_versions", "Tresor: Fassungen", "created_at"),
  table("Zugänge", "variable_groups", "Tresor: Gruppen", "updated_at"),
  table("Zugänge", "project_variable_groups", "Tresor: Gruppen je Projekt", "created_at"),
  table("Zugänge", "variable_audit", "Tresor: Protokoll", "id"),
  table("Zugänge", "variable_tokens", "Tresor: Lese-Tokens", "created_at"),
  table("Zugänge", "vault_backup_recipients", "Tresor: Schlüssel der Sicherung", "set_at"),
  table("Zugänge", "vault_backups", "Tresor: Sicherungen", "created_at"),
  table("Zugänge", "variable_sync_settings", "Tresor: Abgleich je Projekt", "updated_at"),
  table("Zugänge", "variable_sync_state", "Tresor: an Hoster übertragen", "synced_at"),
  table("Zugänge", "tenant_model_defaults", "Standardmodelle", "updated_at"),
  table("Zugänge", "tenant_routing", "Modellauswahl", "updated_at"),
  table("Zugänge", "github_app", "GitHub App", "created_at", false),
  table("Zugänge", "github_user_tokens", "GitHub-Anmeldung", "updated_at"),
  table("Zugänge", "tenant_installations", "GitHub-Installationen", "created_at"),
  table("Zugänge", "github_inbox", "GitHub-Eingang (Webhooks)", "received_at", false),
];

/** The words a column name is made of; `tokens_in` counts tokens and is no token. */
const PROTECTED_WORDS = new Set(["secret", "token", "hash", "cipher", "ciphertext", "iv", "password", "private"]);
const PROTECTED_COLUMNS = new Set(["code", "user_code", "device_code", "public_key", "active_session_id", "lease_owner"]);
/** Runtime state of a conversation may hold anything an agent kept. */
const PROTECTED_IN: Readonly<Record<string, readonly string[]>> = { thread_values: ["value"] };

/** Columns whose value never leaves the API, encrypted or not. */
export function isProtected(table: string, column: string): boolean {
  if (PROTECTED_COLUMNS.has(column) || PROTECTED_IN[table]?.includes(column)) return true;
  return column.split("_").some((word) => PROTECTED_WORDS.has(word));
}
