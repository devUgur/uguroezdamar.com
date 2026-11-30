export const dynamic = "force-dynamic";

import type { ReactNode } from "react";
import { cookies } from "next/headers";
import { portalUrl, requireSession } from "@/src/adapters/session";
import { listProjectsOrNone, OfficePage, OfficeShell } from "@/src/features/agents";

/**
 * Every office page needs the office session; without it the sign-in through the portal starts (ADR 0039). Frame and
 * office stay while one moves between office and chats: the 3D world is built once per visit.
 */
export default async function OfficeLayout({ children }: { children: ReactNode }) {
  await requireSession();
  const [projects, jar] = await Promise.all([listProjectsOrNone(), cookies()]);
  const remembered = jar.get("sidebar_state")?.value;
  return (
    <OfficeShell
      projects={projects}
      portalUrl={portalUrl()}
      sidebarOpen={remembered ? remembered !== "false" : null}
      office={<OfficePage />}
    >
      {children}
    </OfficeShell>
  );
}
