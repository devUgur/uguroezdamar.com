"use client";

import { useEffect, useRef, useState, type ReactNode } from "react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { cn } from "@ugur/core";
import { StageDialog } from "@ugur/ui";
import { lastPlace } from "@/src/lib/place";
import { isCurrent, SETTINGS } from "../sections";

function Menu({ pathname }: { pathname: string }) {
  return (
    <nav
      aria-label="Einstellungen"
      className="flex shrink-0 gap-1 overflow-x-auto border-b border-border/60 p-2 [scrollbar-width:none] @4xl:w-56 @4xl:flex-col @4xl:gap-4 @4xl:overflow-y-auto @4xl:border-r @4xl:border-b-0 @4xl:p-3"
    >
      {SETTINGS.map((group) => (
        <div key={group.label} className="flex gap-1 @4xl:flex-col">
          <p className="hidden px-2 pb-1 text-xs text-muted-foreground @4xl:block">{group.label}</p>
          {group.sections.map((section) => {
            const current = isCurrent(section, pathname);
            const Icon = section.icon;
            return (
              <Link
                key={section.path}
                href={section.path}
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

/** The settings as a window over the office, which stands still beneath it. Closing leads back to where one was. */
export function SettingsFrame({ stage, children }: { stage: string; children: ReactNode }) {
  const router = useRouter();
  const pathname = usePathname();
  const [container, setContainer] = useState<HTMLElement | null>(null);
  const scroller = useRef<HTMLDivElement>(null);
  useEffect(() => {
    scroller.current?.scrollTo({ top: 0 });
  }, [pathname]);

  return (
    <div ref={setContainer} className="pointer-events-none absolute inset-0 z-30">
      <StageDialog
        open
        onOpenChange={(open) => {
          if (!open) router.push(lastPlace());
        }}
        container={container}
        title="Einstellungen"
        description="Alles, was die Arbeit mit den Agenten bestimmt"
        className="@container inset-2 data-[state=open]:animate-none sm:inset-3 lg:inset-5"
        toolbar={<span className="max-w-full truncate rounded-full border border-border/60 px-2 py-0.5 font-mono text-xs text-muted-foreground">{stage}</span>}
      >
        <div className="flex min-h-0 flex-1 flex-col @4xl:flex-row">
          <Menu pathname={pathname} />
          <div ref={scroller} className="min-h-0 min-w-0 flex-1 overflow-y-auto p-4 [scrollbar-width:thin] @4xl:p-8">
            {children}
          </div>
        </div>
      </StageDialog>
    </div>
  );
}
