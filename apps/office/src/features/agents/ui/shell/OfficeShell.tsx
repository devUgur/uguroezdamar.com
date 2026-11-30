"use client";

import { useEffect, useRef, useState, type ReactNode } from "react";
import { usePathname, useRouter } from "next/navigation";
import { cn } from "@ugur/core";
import { SidebarInset, SidebarProvider, toast, useSidebar } from "@ugur/ui";
import { rememberPlace } from "@/src/lib/place";
import type { ThreadProject } from "../../types";
import { changeAddress, useAddress } from "../office/address";
import { ProjectMarksProvider } from "../projects/marks";
import { PortalUrlProvider } from "../portal";
import { OfficeSidebar } from "./OfficeSidebar";

interface OfficeShellProps {
  projects: ThreadProject[];
  /** Origin of the admin portal of the same stage: accounts and the website live there. */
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

/** Closing the settings leads back to where one was; Ctrl+, opens them from anywhere. */
function SettingsAccess() {
  const router = useRouter();
  const pathname = usePathname();
  const query = useAddress().toString();
  const inside = pathname.startsWith("/settings");
  useEffect(() => {
    if (!inside) rememberPlace(query ? `${pathname}?${query}` : pathname);
  }, [inside, pathname, query]);
  useEffect(() => {
    const open = (event: KeyboardEvent) => {
      if (event.key !== "," || !(event.ctrlKey || event.metaKey)) return;
      event.preventDefault();
      router.push("/settings");
    };
    window.addEventListener("keydown", open);
    return () => window.removeEventListener("keydown", open);
  }, [router]);
  return null;
}

/** What GitHub's way back into the office says (the settings show it on their own page). */
function WayBack() {
  const pathname = usePathname();
  const query = useAddress();
  const notice = query.get("notice");
  const error = query.get("error");
  useEffect(() => {
    if (pathname.startsWith("/settings") || (!notice && !error)) return;
    if (error) toast.error(error);
    else toast.success(notice);
    changeAddress((next) => {
      next.delete("notice");
      next.delete("error");
    }, true);
  }, [pathname, notice, error]);
  return null;
}

/** The frame of every office page: the sidebar (icons, wide, or a sheet on the phone) and the page beside it. */
export function OfficeShell({ projects, portalUrl, sidebarOpen, office, children }: OfficeShellProps) {
  const pathname = usePathname();
  const away = pathname.startsWith("/chat");
  // The settings lie over the office: it is seen, but nothing in it can be reached.
  const covered = away || pathname.startsWith("/settings");
  const [visited, setVisited] = useState(!away);
  if (!away && !visited) setVisited(true);
  return (
    <PortalUrlProvider value={portalUrl}>
      <ProjectMarksProvider projects={projects}>
        <SidebarProvider defaultOpen={sidebarOpen ?? true} className="h-dvh min-h-0 overflow-hidden">
          <SettingsAccess />
          <WayBack />
          {sidebarOpen === null ? <StartNarrow /> : null}
          <OfficeSidebar projects={projects} />
          <SidebarInset className="min-w-0 overflow-hidden">
            {visited ? (
              <div inert={covered} className={cn("absolute inset-0", away && "invisible opacity-0")}>
                {office}
              </div>
            ) : null}
            {children}
          </SidebarInset>
        </SidebarProvider>
      </ProjectMarksProvider>
    </PortalUrlProvider>
  );
}
