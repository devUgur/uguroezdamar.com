"use client";

import { memo, useCallback } from "react";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuLabel, DropdownMenuSeparator, DropdownMenuTrigger } from "@ugur/ui";
import { cn } from "@ugur/core";
import { LINK_KIND_LABEL, LINK_STATE_LABEL, type LinkState, type OfficeLink } from "../../links";
import type { LinkClick } from "../world/fixtures/equipment";

/** What one can do with a connection from the world. */
export type LinkAction = "fly" | "manage" | "inspect";

interface LinkMenuProps {
  click: LinkClick | null;
  link: OfficeLink | null;
  onAction: (action: LinkAction) => void;
  onClose: () => void;
}

const DOT: Record<LinkState, string> = {
  working: "bg-room-dev",
  ready: "bg-room-qa",
  attention: "bg-destructive",
  offline: "bg-muted-foreground",
};

/** The card of a connection in the world: what it is, how it is doing, and where it is managed. */
export const LinkMenu = memo(function LinkMenu({ click, link, onAction, onClose }: LinkMenuProps) {
  const x = click?.x ?? 0;
  const y = click?.y ?? 0;
  const anchor = useCallback(
    (element: HTMLElement | null) => {
      element?.style.setProperty("translate", `${x}px ${y}px`);
    },
    [x, y],
  );
  return (
    <DropdownMenu open={click !== null && link !== null} onOpenChange={(open) => !open && onClose()} modal={false}>
      <DropdownMenuTrigger asChild>
        <span ref={anchor} key={`${x},${y}`} aria-hidden className="pointer-events-none fixed top-0 left-0 size-px" />
      </DropdownMenuTrigger>
      <DropdownMenuContent align="start" sideOffset={4} className="w-72" onCloseAutoFocus={(event) => event.preventDefault()}>
        {link ? (
          <>
            <DropdownMenuLabel className="flex flex-col gap-1">
              <span className="font-mono text-xs font-normal text-muted-foreground uppercase">{LINK_KIND_LABEL[link.kind]}</span>
              <span className="truncate text-sm">{link.name}</span>
              <span className="flex items-center gap-1.5 text-xs font-normal text-muted-foreground">
                <span aria-hidden className={cn("size-2 rounded-full", DOT[link.state])} />
                {LINK_STATE_LABEL[link.state]}
              </span>
            </DropdownMenuLabel>
            <dl className="grid grid-cols-[auto_1fr] gap-x-3 gap-y-1 px-2 pb-2 text-xs">
              {link.facts.map((fact) => (
                <div key={fact.label} className="contents">
                  <dt className="text-muted-foreground">{fact.label}</dt>
                  <dd className="truncate" title={fact.value}>
                    {fact.value}
                  </dd>
                </div>
              ))}
            </dl>
            <DropdownMenuSeparator />
            <DropdownMenuItem onSelect={() => onAction("fly")}>Hinfliegen</DropdownMenuItem>
            {link.kind === "machine" ? <DropdownMenuItem onSelect={() => onAction("inspect")}>Verlauf und Gespräche</DropdownMenuItem> : null}
            <DropdownMenuItem onSelect={() => onAction("manage")}>In den Einstellungen verwalten</DropdownMenuItem>
          </>
        ) : null}
      </DropdownMenuContent>
    </DropdownMenu>
  );
});
