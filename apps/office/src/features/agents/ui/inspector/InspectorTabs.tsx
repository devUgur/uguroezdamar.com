"use client";

import type { LucideIcon } from "lucide-react";
import { cn } from "@ugur/core";
import { TabsList, TabsTrigger, Tooltip, TooltipContent, TooltipTrigger } from "@ugur/ui";
import { useFrame } from "./frame";

export interface InspectorTab<T extends string> {
  value: T;
  label: string;
  icon: LucideIcon;
}

interface InspectorTabsProps<T extends string> {
  tabs: readonly InspectorTab<T>[];
  /** Names the menu for screen readers, e.g. the agent it belongs to. */
  label: string;
}

/**
 * The menu of a view in the inspector. Beside the world it is a column of icons left of the content, like the icon
 * sidebar of the office: 32 px buttons in a 48 px column, the names in tooltips. In the drawer from below it is a row
 * under the header that one can swipe, and the open entry says its name. Needs `orientation="vertical"` on the
 * surrounding Tabs, so the arrow keys go up and down.
 */
export function InspectorTabs<T extends string>({ tabs, label }: InspectorTabsProps<T>) {
  const row = useFrame()?.edge === "bottom";
  return (
    <div className={cn("flex shrink-0 border-border", row ? "overflow-x-auto border-b px-3 py-1.5 [scrollbar-width:none]" : "w-12 justify-center border-r p-2")}>
      <TabsList variant="line" aria-label={label} className={cn("justify-start gap-1", row ? "w-auto flex-row!" : "w-8")}>
        {tabs.map(({ value, label: name, icon: Icon }) => (
          <Tooltip key={value}>
            {/* The tooltip and the surface sit on a cell around the tab: on the tab itself the tooltip would take over
                its data-state, and the line variant keeps every tab transparent. */}
            <TooltipTrigger asChild>
              <span className={cn("flex shrink-0 rounded-md transition-colors hover:bg-accent has-[[data-state=active]]:bg-accent", row ? "h-8" : "size-8")}>
                <TabsTrigger
                  value={value}
                  className={cn(
                    "group/tab flex-none text-foreground after:hidden group-data-[orientation=vertical]/tabs:justify-center dark:text-foreground",
                    row ? "h-8 min-w-8 gap-1.5 px-2 group-data-[orientation=vertical]/tabs:w-auto" : "size-8 p-0",
                  )}
                >
                  <Icon aria-hidden />
                  <span className={cn("sr-only", row && "group-data-[state=active]/tab:not-sr-only")}>{name}</span>
                </TabsTrigger>
              </span>
            </TooltipTrigger>
            <TooltipContent side={row ? "bottom" : "left"}>{name}</TooltipContent>
          </Tooltip>
        ))}
      </TabsList>
    </div>
  );
}
