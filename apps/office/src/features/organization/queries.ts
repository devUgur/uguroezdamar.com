import "server-only";

import { agentsApi } from "@/src/adapters/agents-api";
import { requireSession } from "@/src/adapters/session";
import { reason } from "@/src/adapters/viewer";
import type { AuditEntry, Organization } from "./types";

export async function getOrganization(): Promise<{ organization: Organization | null; audit: AuditEntry[]; canManage: boolean; error: string | null }> {
  const { email, canManage } = await requireSession("/settings/organization");
  try {
    const [organization, audit] = await Promise.all([
      agentsApi<Organization>("/api/organization", email),
      canManage ? agentsApi<AuditEntry[]>("/api/organization/audit?limit=50", email, { scopes: ["organization:write"] }).catch(() => []) : [],
    ]);
    return { organization, audit, canManage, error: null };
  } catch (error) {
    return { organization: null, audit: [], canManage, error: reason(error) };
  }
}
