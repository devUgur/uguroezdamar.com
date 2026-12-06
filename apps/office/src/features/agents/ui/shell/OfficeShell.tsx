"use client";

import { useEffect, useRef, type ReactNode } from "react";
import { usePathname, useRouter } from "next/navigation";
import { SidebarInset, SidebarProvider, toast, useSidebar } from "@ugur/ui";
import { StageProvider } from "@/src/ui/stage";
import type { ThreadProject } from "../../types";
import { useStagePrefs } from "../hud/useStagePrefs";
import { changeAddress, useAddressValue } from "../office/address";
import { ProjectMarksProvider } from "../projects/marks";
import { PortalUrlProvider } from "../portal";
import { OfficeSidebar } from "./OfficeSidebar";
import { SettingsScope } from "./SettingsScope";

interface OfficeShellProps {
  projects: ThreadProject[];
  /** Origin of the admin portal of the same stage: accounts and the website live there. */
  portalUrl: string;
  /** Remembered in a cookie, so the first paint already has the right width; null: never chosen. */
  sidebarOpen: boolean | null;
  /** The office itself. It stays mounted; the settings lie over it. */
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

/** Ctrl+, opens the settings from anywhere. */
function SettingsAccess() {
  const router = useRouter();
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

/** The chosen text size, on the root element: every size in rem follows it (Settings → Darstellung). */
function TextSize() {
  const [prefs] = useStagePrefs();
  const size = prefs?.textSize;
  useEffect(() => {
    const root = document.documentElement;
    if (size && size !== "normal") root.dataset.textSize = size;
    else delete root.dataset.textSize;
  }, [size]);
  return null;
}

/** What GitHub's way back into the office says (the settings show it on their own page). */
function WayBack() {
  const pathname = usePathname();
  const notice = useAddressValue("notice");
  const error = useAddressValue("error");
  useEffect(() => {
    if (pathname.startsWith("/settings") || (!notice && !error)) return;
    if (error) toast.error(error);
    else toast.success(notice);
    changeAddress((next) => {
      next.delete("notice");
      next.delete("error");
    }, { replace: true });
  }, [pathname, notice, error]);
  return null;
}

/** The frame of every office page: the sidebar (icons, wide, or a sheet on the phone) and the page beside it. */
export function OfficeShell({ projects, portalUrl, sidebarOpen, office, children }: OfficeShellProps) {
  return (
    <PortalUrlProvider value={portalUrl}>
      <StageProvider>
        <ProjectMarksProvider projects={projects}>
          <SidebarProvider defaultOpen={sidebarOpen ?? true} className="h-dvh min-h-0 overflow-hidden">
            <SettingsAccess />
            <SettingsScope projects={projects} />
            <WayBack />
            <TextSize />
            {sidebarOpen === null ? <StartNarrow /> : null}
            <OfficeSidebar projects={projects} />
            <SidebarInset className="min-w-0 overflow-hidden">
              <div className="absolute inset-0">{office}</div>
              {children}
            </SidebarInset>
          </SidebarProvider>
        </ProjectMarksProvider>
      </StageProvider>
    </PortalUrlProvider>
  );
}
