"use client";

import { memo, useCallback } from "react";
import { DropdownMenu, DropdownMenuContent, DropdownMenuTrigger } from "@ugur/ui";
import { AgentActions, type AgentAction, type PersonFacts } from "./AgentActions";

/** Who was clicked on in the world, and where on the screen. */
export interface FigureClick {
  id: string;
  x: number;
  y: number;
}

interface FigureMenuProps {
  click: FigureClick | null;
  facts: PersonFacts | null;
  onAction: (action: AgentAction) => void;
  onClose: () => void;
}

/** The context menu of a figure. It hangs on a point of the picture: the figure itself is no element of the page. */
export const FigureMenu = memo(function FigureMenu({ click, facts, onAction, onClose }: FigureMenuProps) {
  const x = click?.x ?? 0;
  const y = click?.y ?? 0;
  const anchor = useCallback(
    (element: HTMLElement | null) => {
      element?.style.setProperty("translate", `${x}px ${y}px`);
    },
    [x, y],
  );
  return (
    <DropdownMenu open={click !== null && facts !== null} onOpenChange={(open) => !open && onClose()} modal={false}>
      <DropdownMenuTrigger asChild>
        <span ref={anchor} key={`${x},${y}`} aria-hidden className="pointer-events-none fixed top-0 left-0 size-px" />
      </DropdownMenuTrigger>
      <DropdownMenuContent align="start" sideOffset={4} className="w-60" onCloseAutoFocus={(event) => event.preventDefault()}>
        {facts ? <AgentActions facts={facts} onAction={onAction} titled /> : null}
      </DropdownMenuContent>
    </DropdownMenu>
  );
});
