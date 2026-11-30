"use client";

import { useEffect, useRef, useState, type ReactNode } from "react";
import { usePathname } from "next/navigation";
import { cn } from "@ugur/core";
import { SidebarInset, SidebarProvider, useSidebar } from "@ugur/ui";
import type { ThreadProject } from "../../types";
import { PortalUrlProvider } from "../portal";
import { OfficeSidebar } from "./OfficeSidebar";

interface OfficeShellProps {
  projects: ThreadProject[];
  /** Origin of the admin portal of the same stage: settings live there. */
  portalUrl: string;
  /** Remembered in a cookie, so the first paint already has the right width; null: never chosen. */
  sidebarOpen: boolean | null;
  /** The office itself. It stays mounted from its first visit on; other pages lie over it. */
  office: ReactNode;
  children: ReactNode;
}

/** On a tablet the world needs the room: whoever never chose starts with the icons. */
function StartNarrow() {
  const { setOpen } = useSidebar();
  const done = useRef(false);
  useEffect(() => {
    // Only once: from here on it is the choice of whoever looks.
    if (done.current) return;
    done.current = true;
    if (window.matchMedia("(max-width: 63.99rem)").matches) setOpen(false);
  }, [setOpen]);
  return null;
}

/** The frame of every office page: the sidebar (icons, wide, or a sheet on the phone) and the page beside it. */
export function OfficeShell({ projects, portalUrl, sidebarOpen, office, children }: OfficeShellProps) {
  const away = usePathname().startsWith("/chat");
  const [visited, setVisited] = useState(!away);
  if (!away && !visited) setVisited(true);
  return (
    <PortalUrlProvider value={portalUrl}>
      <SidebarProvider defaultOpen={sidebarOpen ?? true} className="h-dvh min-h-0 overflow-hidden">
        {sidebarOpen === null ? <StartNarrow /> : null}
        <OfficeSidebar projects={projects} />
        <SidebarInset className="min-w-0 overflow-hidden">
          {visited ? (
            <div inert={away} className={cn("absolute inset-0", away && "invisible opacity-0")}>
              {office}
            </div>
          ) : null}
          {children}
        </SidebarInset>
      </SidebarProvider>
    </PortalUrlProvider>
  );
}
