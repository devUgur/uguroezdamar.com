"use client";

import type { LucideIcon } from "lucide-react";
import { TabsList, TabsTrigger, Tooltip, TooltipContent, TooltipTrigger } from "@ugur/ui";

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
 * The menu of a view in the inspector: a column of icons left of the content. The names are in tooltips and stay
 * readable for screen readers. Needs `orientation="vertical"` on the surrounding Tabs, so the arrow keys go up and down.
 *
 * It looks like the icon sidebar of the office: 32 px buttons in a 48 px column, a surface on hover and on the open entry.
 */
export function InspectorTabs<T extends string>({ tabs, label }: InspectorTabsProps<T>) {
  return (
    <div className="flex w-12 shrink-0 justify-center border-r border-border p-2">
      <TabsList variant="line" aria-label={label} className="w-8 justify-start gap-1">
        {tabs.map(({ value, label: name, icon: Icon }) => (
          <Tooltip key={value}>
            {/* The tooltip and the surface sit on a cell around the tab: on the tab itself the tooltip would take over
                its data-state, and the line variant keeps every tab transparent. */}
            <TooltipTrigger asChild>
              <span className="flex size-8 shrink-0 rounded-md transition-colors hover:bg-accent has-[[data-state=active]]:bg-accent">
                <TabsTrigger value={value} className="size-8 flex-none p-0 text-foreground after:hidden group-data-[orientation=vertical]/tabs:justify-center dark:text-foreground">
                  <Icon aria-hidden />
                  <span className="sr-only">{name}</span>
                </TabsTrigger>
              </span>
            </TooltipTrigger>
            <TooltipContent side="left">{name}</TooltipContent>
          </Tooltip>
        ))}
      </TabsList>
    </div>
  );
}
