/**
 * Connections and bindings as the agent API says them (apps/api/src/plugins; structure plan S6, ADR 0071). A plugin is
 * a kind of attachment, a connection one that is set up at the account, a binding what a project uses for a capability.
 * The API decides all of it; the office shows it and never holds a value of an access.
 */
export type ConnectionState = "ok" | "unknown" | "warning" | "error";

export interface Connection {
  /** "<plugin>:<key>" */
  id: string;
  plugin: string;
  key: string;
  label: string;
  /** The account's own, or provided by the host of the platform. */
  owner: "account" | "platform";
  capabilities: string[];
  state: ConnectionState;
  reason: string | null;
  /** Seconds; null when its state was never read at the source. */
  checkedAt: number | null;
  detail: string | null;
  /** Only this project may use it; null: every project of the account. */
  projectId: string | null;
  /** Where it is set up in the office. */
  manage: string;
}

export type BindingHow = "bound" | "derived" | "default" | "none";

export interface ConnectionUse {
  id: string;
  name: string;
  capability: string;
  how: BindingHow;
}

export interface ListedConnection extends Connection {
  projects: ConnectionUse[];
}

export interface PluginInfo {
  id: string;
  label: string;
  text: string;
  contract: number;
  capabilities: string[];
  fields: { name: string; label: string; secret: boolean }[];
  /** The action classes its capabilities can fall into beyond the platform. */
  rights: string[];
  cost: { kind: "ledger" | "plan" | "none"; text: string };
  manage: string;
  canCheck: boolean;
}

export type CapabilityUse = "default" | "derived" | "choice";

export interface CapabilityInfo {
  id: string;
  label: string;
  text: string;
  use: CapabilityUse;
  from?: string;
  actionClass: string | null;
  /** The plugins that offer it; empty: none is built yet. */
  plugins: string[];
}

export interface FailedPlugin {
  plugin: string;
  label: string;
  reason: string;
}

/** GET /api/connections */
export interface ConnectionsView {
  plugins: PluginInfo[];
  capabilities: CapabilityInfo[];
  connections: ListedConnection[];
  failed: FailedPlugin[];
}

export interface BindingProblem {
  code: "no_binding" | "connection";
  capability: string;
  text: string;
  /** Nothing in the project goes on without it. */
  blocksAll: boolean;
}

/** One capability of a project (GET /api/projects/:id/bindings). */
export interface BindingRow {
  capability: string;
  label: string;
  text: string;
  use: CapabilityUse;
  from: string | null;
  required: boolean;
  how: BindingHow;
  bound: string | null;
  connections: Connection[];
  candidates: Connection[];
  problem: BindingProblem | null;
}

export const STATE: Record<ConnectionState, { label: string; tone: "good" | "quiet" | "bad" }> = {
  ok: { label: "bereit", tone: "good" },
  unknown: { label: "ungeprüft", tone: "quiet" },
  warning: { label: "gerade nicht nutzbar", tone: "quiet" },
  error: { label: "gestört", tone: "bad" },
};

/** The classes of the policy catalog a capability can fall into (apps/api/src/policy/catalog.ts), in a word. */
export const RIGHT_LABEL: Record<string, string> = {
  publish: "veröffentlicht nach außen",
  secrets: "ändert Secrets",
  spend: "kostet je Auftrag",
  infra: "legt Ressourcen an",
};

/** "<plugin>:<key>"; the key is built by the API from names of the owner's own things, so only its length is held here. */
export const isConnectionId = (value: string): boolean => /^[a-z]{2,20}:[^\r\n]{0,200}$/.test(value);

export const isCapabilityId = (value: string): boolean => /^[a-z.]{3,40}$/.test(value);

/** How many connections are in which state: the line above the page. */
export function tally(connections: readonly Connection[]): Record<ConnectionState, number> {
  const out: Record<ConnectionState, number> = { ok: 0, unknown: 0, warning: 0, error: 0 };
  for (const connection of connections) out[connection.state] += 1;
  return out;
}

/** The connections of each plugin, in the order of the plugins; a plugin without one stays, so the page says so. */
export function byPlugin(view: ConnectionsView): { plugin: PluginInfo; connections: ListedConnection[] }[] {
  return view.plugins.map((plugin) => ({ plugin, connections: view.connections.filter((connection) => connection.plugin === plugin.id) }));
}

/** The projects that use a connection, each once, with the capabilities it uses it for. */
export function usersOf(connection: ListedConnection): { id: string; name: string; capabilities: string[]; bound: boolean }[] {
  const out = new Map<string, { id: string; name: string; capabilities: string[]; bound: boolean }>();
  for (const use of connection.projects) {
    const entry = out.get(use.id) ?? { id: use.id, name: use.name, capabilities: [], bound: false };
    if (!entry.capabilities.includes(use.capability)) entry.capabilities.push(use.capability);
    entry.bound ||= use.how === "bound";
    out.set(use.id, entry);
  }
  return [...out.values()];
}

/** Where a row came from, in the owner's words. */
export function howText(row: Pick<BindingRow, "how" | "use" | "from">): string {
  if (row.how === "bound") return "Von dir gewählt";
  if (row.how === "default") return "Jede passende Verbindung des Kontos";
  if (row.how === "derived") return row.use === "choice" ? "Beobachtet aus dem, was das Projekt zeigt; nicht gewählt" : `Folgt aus: ${row.from ?? "einer Einstellung des Projekts"}`;
  return row.use === "choice" ? "Nichts gewählt" : row.use === "derived" ? `Folgt aus: ${row.from ?? "einer Einstellung des Projekts"}` : "Keine Verbindung des Kontos bietet es";
}

/** The part of a project's file where the setting behind a derived capability is changed. */
export const SETTING_TAB: Record<string, { tab: string; label: string }> = {
  "code.execute": { tab: "settings", label: "Einstellungen des Projekts" },
  "git.repository": { tab: "apps", label: "Apps und Umgebungen" },
};

/** The rows worth a line of their own: needed, in use, wrong, or with something to choose. The rest is named in one sentence. */
export function shownRows(rows: readonly BindingRow[]): { shown: BindingRow[]; rest: BindingRow[] } {
  const shown = rows.filter((row) => row.required || row.connections.length > 0 || row.candidates.length > 0 || row.problem);
  return { shown, rest: rows.filter((row) => !shown.includes(row)) };
}
