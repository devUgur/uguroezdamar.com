import type { Env } from "../env.ts";
import { VaultError } from "../variables/crypto.ts";
import { listGroups, setProjectGroups } from "../variables/groups.ts";
import { deliver, listOwn, projectVariables } from "../variables/store.ts";
import { listTokens, revokeToken } from "../variables/tokens.ts";

/**
 * The factory's one door to the vault (ADR 0072; ADR 0065, point 5: no model and no agent reads a value). The factory
 * is the platform's own machinery, started by the owner's approval of a plan, and no agent has a tool for it. Through
 * this file it sees names, groups and grants. Exactly one function here reads values: `hostingAccess`, for the
 * teardown that deletes a Worker at the provider; the values go to the provider's API and nowhere else. A test keeps
 * this file the only importer of the vault besides the HTTP entry (tests/api-variables-guard.test.ts).
 */
export { listGroups, setProjectGroups, VaultError };

/** The access to the hosting a project of the factory needs on its dev stage. */
export const HOSTING = ["CLOUDFLARE_API_TOKEN", "CLOUDFLARE_ACCOUNT_ID"] as const;

/** The names a group holds, with the stages they apply on; never a value. */
export async function groupNames(env: Env, tenantId: string, groupId: string): Promise<{ name: string; stage: string }[]> {
  return (await listOwn(env, tenantId, { kind: "group", id: groupId }, { plain: false })).map((entry) => ({ name: entry.name, stage: entry.stage }));
}

/** The names a project has on its dev stage, its own and those of its groups. */
export async function developmentNames(env: Env, tenantId: string, projectId: string): Promise<Set<string>> {
  const { matrix } = await projectVariables(env, tenantId, projectId, { plain: false });
  return new Set(matrix.filter((row) => row.stages.development).map((row) => row.name));
}

/** A project that is taken down reads nothing any more: its groups are detached, its read tokens revoked. */
export async function releaseProject(env: Env, tenantId: string, actor: string, projectId: string): Promise<void> {
  await setProjectGroups(env, tenantId, actor, projectId, []);
  for (const token of await listTokens(env, tenantId, projectId)) await revokeToken(env, tenantId, actor, projectId, token.id);
}

/**
 * The project's own access to its hosting, for deleting what the factory's inventory lists there. The delivery is
 * logged in the vault like any other, under the name given; null when the vault holds no complete access.
 */
export async function hostingAccess(env: Env, tenantId: string, projectId: string, actor: string): Promise<{ token: string; accountId: string } | null> {
  const delivered = await deliver(env, tenantId, projectId, "development", actor);
  const token = delivered.find((entry) => entry.name === HOSTING[0])?.value;
  const accountId = delivered.find((entry) => entry.name === HOSTING[1])?.value;
  return token && accountId ? { token, accountId } : null;
}
