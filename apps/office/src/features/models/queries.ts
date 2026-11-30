import "server-only";

import { agentsApi } from "@/src/adapters/agents-api";
import { requireSession } from "@/src/adapters/session";
import { reason } from "@/src/adapters/viewer";
import type { Catalog, Credential, ModelSettings } from "./types";

/** Catalog and stored keys (metadata only). Errors go to the page. */
export async function getModelSettings(): Promise<ModelSettings> {
  const { email, canManage } = await requireSession("/settings/models");
  try {
    const [catalog, stored] = await Promise.all([
      agentsApi<Catalog>("/api/models", email),
      agentsApi<{ keyStore: boolean; credentials: Credential[] }>("/api/providers/credentials", email),
    ]);
    return { catalog: { ...catalog, defaults: catalog.defaults ?? [], keyStore: catalog.keyStore ?? stored.keyStore }, credentials: stored.credentials, canManage, error: null };
  } catch (error) {
    return { catalog: null, credentials: [], canManage, error: reason(error) };
  }
}
