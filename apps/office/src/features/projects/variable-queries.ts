import "server-only";

import { agentsApi, agentsApiOrigin, isAgentsApiId } from "@/src/adapters/agents-api";
import { requireSession } from "@/src/adapters/session";
import { reason } from "@/src/adapters/viewer";
import { PROJECT_ID } from "@/src/lib/action";
import {
  isTarget,
  ownerPath,
  VARIABLE_NAME,
  type ProjectVariablesView,
  type ReadToken,
  type SelectedVariable,
  type StageDiff,
  type VariableEntry,
  type VariableGroup,
  type VariableOwner,
  type VariableVersion,
  type VaultAuditEntry,
} from "./variable-types";

/** The vault is the owner's alone, names included (ADR 0065, point 5): every call asserts this scope. */
const SCOPES = ["variables:write"] as const;

/** One name with the versions of each of its entries, or null when the owner holds none under it. */
async function selectedOf(owner: VariableOwner, own: VariableEntry[], name: string | undefined, email: string): Promise<SelectedVariable | null> {
  if (!name || !VARIABLE_NAME.test(name)) return null;
  const entries = own.filter((entry) => entry.name === name);
  if (!entries.length) return null;
  return {
    name,
    entries: await Promise.all(
      entries.map(async (entry) => ({
        ...entry,
        versions: await agentsApi<{ versions: VariableVersion[] }>(`${ownerPath(owner)}/${name}/versions?stage=${entry.stage}`, email, { scopes: SCOPES, quiet: true }).then((answer) => answer.versions, () => []),
      })),
    ),
  };
}

export interface ProjectVariablesData {
  canManage: boolean;
  /** null with an error: the API could not say (an API from before the vault, or the key store is missing). */
  view: ProjectVariablesView | null;
  error: string | null;
  tokens: ReadToken[];
  audit: VaultAuditEntry[];
  /** Every group of the firm, for attaching one. */
  groups: VariableGroup[];
  selected: SelectedVariable | null;
  diff: StageDiff | null;
  /** Where a CI job reads the variables with a read token; null when the API's public address is unknown. */
  exportUrl: string | null;
  /** When the page was built, in seconds: what "expired" is measured against. */
  now: number;
}

/** The part Variablen of a project's file. Loaded for the owner only; nobody else learns a name. */
export async function getProjectVariables(projectId: string, query: { name?: string; a?: string; b?: string }): Promise<ProjectVariablesData> {
  const { email, canManage } = await requireSession("/settings/projects");
  const api = agentsApiOrigin();
  const empty: ProjectVariablesData = { canManage, view: null, error: null, tokens: [], audit: [], groups: [], selected: null, diff: null, exportUrl: api ? `${api}/api/variables/export` : null, now: Math.floor(Date.now() / 1000) };
  if (!canManage || !PROJECT_ID.test(projectId)) return empty;
  const owner: VariableOwner = { kind: "project", id: projectId };
  const base = ownerPath(owner);
  try {
    const view = await agentsApi<ProjectVariablesView>(base, email, { scopes: SCOPES });
    const wantsDiff = isTarget(query.a) && isTarget(query.b) && query.a !== query.b;
    const [tokens, audit, groups, selected, diff] = await Promise.all([
      agentsApi<{ tokens: ReadToken[] }>(`/api/projects/${projectId}/variable-tokens`, email, { scopes: SCOPES }).then((answer) => answer.tokens, () => []),
      agentsApi<{ entries: VaultAuditEntry[] }>(`${base}/audit?limit=30`, email, { scopes: SCOPES }).then((answer) => answer.entries, () => []),
      agentsApi<{ groups: VariableGroup[] }>("/api/variable-groups", email, { scopes: SCOPES }).then((answer) => answer.groups, () => []),
      selectedOf(owner, view.own, query.name, email),
      wantsDiff ? agentsApi<StageDiff>(`${base}/diff?a=${query.a}&b=${query.b}`, email, { scopes: SCOPES }).catch(() => null) : null,
    ]);
    return { ...empty, view, tokens, audit, groups, selected, diff };
  } catch (error) {
    return { ...empty, error: reason(error) };
  }
}

export interface VariableGroupsData {
  canManage: boolean;
  groups: VariableGroup[];
  error: string | null;
  /** The group opened in the page, with what it holds. */
  open: { group: VariableGroup; own: VariableEntry[]; selected: SelectedVariable | null; audit: VaultAuditEntry[] } | null;
}

/** /settings/variables: the shared groups of the firm, and one of them opened. */
export async function getVariableGroups(query: { group?: string; name?: string }): Promise<VariableGroupsData> {
  const { email, canManage } = await requireSession("/settings/variables");
  const empty: VariableGroupsData = { canManage, groups: [], error: null, open: null };
  if (!canManage) return empty;
  try {
    const { groups } = await agentsApi<{ groups: VariableGroup[] }>("/api/variable-groups", email, { scopes: SCOPES });
    const group = query.group && isAgentsApiId(query.group) ? groups.find((entry) => entry.id === query.group) : undefined;
    if (!group) return { ...empty, groups };
    const owner: VariableOwner = { kind: "group", id: group.id };
    const { own } = await agentsApi<{ own: VariableEntry[] }>(ownerPath(owner), email, { scopes: SCOPES });
    const [selected, audit] = await Promise.all([
      selectedOf(owner, own, query.name, email),
      agentsApi<{ entries: VaultAuditEntry[] }>(`${ownerPath(owner)}/audit?limit=20`, email, { scopes: SCOPES }).then((answer) => answer.entries, () => []),
    ]);
    return { ...empty, groups, open: { group, own, selected, audit } };
  } catch (error) {
    return { ...empty, error: reason(error) };
  }
}
