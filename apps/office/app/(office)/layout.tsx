export const dynamic = "force-dynamic";

import type { ReactNode } from "react";
import { cookies } from "next/headers";
import { getCurrentSession, portalUrl } from "@/src/adapters/session";
import {
  listProjectsOrNone,
  OfficePage,
  OfficeShell,
} from "@/src/features/agents";
import { ConnectDesk } from "@/src/features/projects";
import { SkillsPanelProvider } from "@/src/features/skills";
import { SignIn } from "@/src/ui/SignIn";

/**
 * Every office page needs the office session; without it the sign-in through the portal starts (ADR 0039). Frame and
 * office stay while one moves between office and chats: the 3D world is built once per visit.
 */
export default async function OfficeLayout({
  children,
}: {
  children: ReactNode;
}) {
  // The layout does not know the page; the browser does, so a link into the office survives the sign-in.
  if (!(await getCurrentSession())) return <SignIn />;
  const [projects, jar] = await Promise.all([listProjectsOrNone(), cookies()]);
  const remembered = jar.get("sidebar_state")?.value;
  // Tabs of other features in the agent inspector come through providers (src/ui/agentPanels.tsx).
  return (
    <SkillsPanelProvider>
      <OfficeShell
        projects={projects}
        portalUrl={portalUrl()}
        sidebarOpen={remembered ? remembered !== "false" : null}
        office={<OfficePage connect={<ConnectDesk />} />}
      >
        {children}
      </OfficeShell>
    </SkillsPanelProvider>
  );
}
