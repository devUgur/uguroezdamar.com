import type { Env } from "../env.ts";
import type { ActionClass } from "../policy/catalog.ts";
import type { CapabilityId } from "./capabilities.ts";

/**
 * The plugin contract (ADR 0071, point 2; platform masterplan, P2). A plugin is the kind of something attached to the
 * account, as code: what it offers, what must be given to set it up, how its state is read, where its costs go. A
 * connection is one set-up instance of it. The five stores that existed before this contract keep their tables and
 * their pages; each has a plugin that reads its rows as connections (plugins/*.ts).
 *
 * A connection never carries a value of an access: no key, no token, no hint of one. Names and states only.
 */
export const PLUGIN_CONTRACT = 1;

/** ok: works. unknown: never checked, counts as usable. warning: not usable right now, nothing is broken. error: broken, with the reason. */
export type ConnectionState = "ok" | "unknown" | "warning" | "error";

export interface Connection {
  /** "<plugin>:<key>", stable as long as the row behind it exists. */
  id: string;
  plugin: string;
  /** The part behind the plugin's name; a plugin matches its own connections by it. */
  key: string;
  label: string;
  /** Whose it is: the account's own, or provided by the host of the platform. */
  owner: "account" | "platform";
  capabilities: CapabilityId[];
  state: ConnectionState;
  /** Why it is not ok, in the owner's words. */
  reason: string | null;
  /** When its state was last read at the source; seconds, null when never. */
  checkedAt: number | null;
  /** One short line: the account, the machine, the plan. */
  detail: string | null;
  /** Only this project may use it (a machine bound to one project); null: every project of the account. */
  projectId: string | null;
  /** Where it is set up and changed in the office. */
  manage: string;
}

/** What a plugin needs to know about a project to say which of its connections the project uses. */
export interface ProjectFacts {
  id: string;
  name: string;
  /** "owner/name" of every active repository, the primary one first. */
  repos: string[];
  /** Where tickets are implemented (ADR 0055). */
  placement: "local-first" | "local-only" | "cloud-only";
  /** The coding CLI the project chose; null: any. */
  coder: string | null;
  /** Where its apps are delivered to, from the manifest or observed. */
  hosts: { target: string; account: string | null }[];
}

export interface PluginField {
  name: string;
  label: string;
  /** A value of an access: entered once, stored encrypted, never shown again. */
  secret: boolean;
}

/** How a plugin's costs reach the owner: the usage ledger per call, a plan with its own quota, or nothing to count. */
export type PluginCost = { kind: "ledger"; text: string } | { kind: "plan"; text: string } | { kind: "none"; text: string };

export interface Plugin {
  id: string;
  label: string;
  /** The version of this contract the plugin was written against. */
  contract: typeof PLUGIN_CONTRACT;
  text: string;
  capabilities: readonly CapabilityId[];
  /** What setting one up asks for. The values are entered on the page `manage` names, never through this contract. */
  fields: readonly PluginField[];
  /** The action classes its capabilities can fall into beyond the platform; empty: none. */
  rights: readonly ActionClass[];
  cost: PluginCost;
  /** Where its connections are set up in the office. */
  manage: string;
  /** Its connections with their state, read from its own store. Cheap: no call to a provider. */
  connections(env: Env, tenantId: string): Promise<Connection[]>;
  /** Asks the provider now and writes the answer to the plugin's store; absent where the state is already live. */
  check?(env: Env, tenantId: string, connection: Connection): Promise<void>;
  /** Which of its connections a project uses for a capability by its own settings; absent: all of them (default). */
  uses?(project: ProjectFacts, capability: CapabilityId, connections: readonly Connection[]): Connection[];
}

/** A connection that can take work now: checked and fine, or never checked. */
export const usable = (connection: Connection): boolean => connection.state === "ok" || connection.state === "unknown";
