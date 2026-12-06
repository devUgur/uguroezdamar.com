"use server";

import { headers } from "next/headers";
import { agentsApi } from "@/src/adapters/agents-api";
import { currentOrganizationAccess } from "@/src/server/organization-access";

export type StartGithubAppResult = { action: string; manifest: string } | { error: string };

/**
 * Prepares the one-click registration of the platform's GitHub App (ADR 0046): the API signs a state and builds the
 * manifest; the browser then posts both to GitHub. Server Actions are public endpoints, so the owner check is here.
 */
export async function startGithubApp(): Promise<StartGithubAppResult> {
  const access = await currentOrganizationAccess();
  if (!access.canManage) return { error: "Nur der Owner legt die GitHub App an." };
  const requestHeaders = await headers();
  const host = requestHeaders.get("x-forwarded-host") ?? requestHeaders.get("host");
  const protocol = requestHeaders.get("x-forwarded-proto") ?? (host?.startsWith("localhost") ? "http" : "https");
  if (!host) return { error: "Die eigene Adresse ließ sich nicht bestimmen." };
  try {
    const started = await agentsApi<{ action: string; manifest: string }>("/api/github/app/manifest", access.actor, {
      method: "POST",
      body: { returnTo: `${protocol}://${host}/projects` },
      scopes: ["github:write"],
    });
    if (!/^https:\/\/github\.com\/(organizations\/[A-Za-z0-9-]+\/)?settings\/apps\/new\?state=/.test(started.action)) return { error: "Unerwartete Antwort der API." };
    return started;
  } catch (error) {
    return { error: error instanceof Error ? error.message : "Unbekannter Fehler" };
  }
}
