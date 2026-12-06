"use client";

import { useCallback, useEffect, useRef, useState, type ReactNode } from "react";
import { createPortal } from "react-dom";
import Link from "next/link";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { cn } from "@ugur/core";
import { Settings2Icon } from "lucide-react";
import { StageBackdrop, useIsMobile } from "@ugur/ui";
import { lastPlace, onCloseSettings } from "@/src/lib/place";
import { showSettings } from "@/src/lib/settingsShown";
import { DRAWER_MS } from "@/src/ui/menuFrame";
import { useStage } from "@/src/ui/stage";
import { soleWindow } from "@/src/ui/window/control";
import { StageWindow } from "@/src/ui/window/StageWindow";
import { scopeInAddress, withScope } from "@/src/lib/scope";
import { isCurrent, OVERVIEW, SETTINGS } from "@/src/lib/settingsMenu";
import { ScopeBar, type ScopeProject } from "./ScopeBar";

function Menu({ pathname, scope }: { pathname: string; scope: string | null }) {
  return (
    <nav
      aria-label="Einstellungen"
      className="flex shrink-0 gap-1 overflow-x-auto border-b border-border/60 p-2 [scrollbar-width:none] @4xl:w-52 @4xl:flex-col @4xl:gap-4 @4xl:overflow-y-auto @4xl:border-r @4xl:border-b-0 @4xl:p-3"
    >
      {[{ label: "", sections: [OVERVIEW] }, ...SETTINGS].map((group) => (
        <div key={group.label} className="flex gap-1 @4xl:flex-col">
          {group.label ? <p className="hidden px-2 pb-1 text-xs text-muted-foreground @4xl:block">{group.label}</p> : null}
          {group.sections.map((section) => {
            const current = isCurrent(section, pathname);
            const Icon = section.icon;
            return (
              <Link
                key={section.path}
                href={withScope(section.path, scope)}
                aria-current={current ? "page" : undefined}
                className={cn(
                  "flex items-center gap-2 rounded-md px-2 py-1.5 text-sm whitespace-nowrap transition-colors hover:bg-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring [&_svg]:size-4 [&_svg]:shrink-0",
                  current ? "bg-accent font-medium" : "text-muted-foreground",
                )}
              >
                <Icon aria-hidden />
                {section.label}
              </Link>
            );
          })}
        </div>
      ))}
    </nav>
  );
}

/** As long as a window takes to go (ui/window/motion.ts); on a phone the drawer from below (ui/menuFrame.ts). */
const CLOSING_MS = 180;

/** How long to wait for the office before the settings open without it (it could not be loaded). */
const PATIENCE_MS = 1_500;

/** The stage of the office, or a place of its own when there is no office to lie on. */
function usePlace(): { place: HTMLElement | null; setOwn: (element: HTMLElement | null) => void } {
  const { element } = useStage();
  const [own, setOwn] = useState<HTMLElement | null>(null);
  const [alone, setAlone] = useState(false);
  useEffect(() => {
    if (element) return setAlone(false);
    const timer = setTimeout(() => setAlone(true), PATIENCE_MS);
    return () => clearTimeout(timer);
  }, [element]);
  return { place: element ?? (alone ? own : null), setOwn };
}

/** The settings as a menu of the office: on the same stage as the board, beside the inspector, over a world that goes on. */
export function SettingsFrame({ stage, projects, children }: { stage: string; projects: ScopeProject[]; children: ReactNode }) {
  const router = useRouter();
  const pathname = usePathname();
  const search = useSearchParams().toString();
  // The chosen project stays chosen from page to page (structure plan 3.5).
  const scope = scopeInAddress(pathname, new URLSearchParams(search));
  const { place, setOwn } = usePlace();
  const scroller = useRef<HTMLDivElement>(null);
  const [open, setOpen] = useState(true);
  const close = useCallback(() => setOpen(false), []);
  const phone = useIsMobile();
  useEffect(() => onCloseSettings(close), [close]);
  // The office knows at once that they go: what lies beneath comes back as they leave, not once the page has changed.
  useEffect(() => {
    showSettings(open);
    return () => showSettings(false);
  }, [open]);
  // One leaves the page once the window has gone; on a phone the drawer slides away to the end and is not cut off.
  useEffect(() => {
    if (open) return;
    const timer = setTimeout(() => router.push(lastPlace()), phone ? DRAWER_MS : CLOSING_MS);
    return () => clearTimeout(timer);
  }, [open, phone, router]);
  useEffect(() => {
    scroller.current?.scrollTo({ top: 0 });
  }, [pathname]);

  return (
    <>
      <div ref={setOwn} className="pointer-events-none absolute inset-0" />
      {place ? createPortal(<StageBackdrop open={open} onClose={close} className="starting:opacity-0" />, place) : null}
      <StageWindow
        id="settings"
        control={soleWindow(open, close)}
        container={place}
        icon={Settings2Icon}
        title="Einstellungen"
        description="Alles, was die Arbeit mit den Agenten bestimmt"
        toolbar={<span className="hidden max-w-full truncate rounded-full border border-border/60 px-2 py-0.5 font-mono text-xs text-muted-foreground @md:inline">{stage}</span>}
      >
        <div className="flex min-h-0 flex-1 flex-col @4xl:flex-row">
          <Menu pathname={pathname} scope={scope} />
          <div ref={scroller} className="min-h-0 min-w-0 flex-1 overflow-y-auto p-4 [scrollbar-width:thin] @4xl:p-6">
            <ScopeBar projects={projects} pathname={pathname} search={search} />
            {children}
          </div>
        </div>
      </StageWindow>
    </>
  );
}
