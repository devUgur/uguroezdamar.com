import "server-only";

import { agentsApi } from "@/src/adapters/agents-api";
import { currentOrganizationAccess } from "@/src/server/organization-access";

/** The platform's GitHub App as the API reports it (ADR 0046): where it came from, its installations, the user sign-in. */
export interface GithubAppStatus {
  source: "database" | "secrets" | "none";
  app: { appId?: number; slug: string; ownerLogin?: string } | null;
  installations: { id: number; account: string; selection: string; missing: string[]; reviewUrl: string }[];
  user: { login: string; renewableUntil: number | null } | null;
  error: string | null;
  legacyToken: boolean;
}

/** The app's status for the panel; an unreachable API is reported, not thrown. */
export async function getGithubApp(): Promise<{ status: GithubAppStatus | null; canManage: boolean; error: string | null }> {
  const access = await currentOrganizationAccess();
  try {
    return { status: await agentsApi<GithubAppStatus>("/api/github/app", access.actor), canManage: access.canManage, error: null };
  } catch (error) {
    return { status: null, canManage: access.canManage, error: error instanceof Error ? error.message : "Unbekannter Fehler" };
  }
}
