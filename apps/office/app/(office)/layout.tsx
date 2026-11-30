export const dynamic = "force-dynamic";

import type { ReactNode } from "react";
import { cookies } from "next/headers";
import { portalUrl, requireSession } from "@/src/adapters/session";
import { listProjectsOrNone, OfficeShell } from "@/src/features/agents";

/**
 * Every office page needs the office session; without it the sign-in through the portal starts (ADR 0039). The frame
 * stays while one moves between office and chats.
 */
export default async function OfficeLayout({ children }: { children: ReactNode }) {
  await requireSession();
  const [projects, jar] = await Promise.all([listProjectsOrNone(), cookies()]);
  const remembered = jar.get("sidebar_state")?.value;
  return (
    <OfficeShell projects={projects} portalUrl={portalUrl()} sidebarOpen={remembered ? remembered !== "false" : null}>
      {children}
    </OfficeShell>
  );
}
