"use client";

import { ChevronDownIcon, Columns2Icon, Maximize2Icon, Minimize2Icon, MinusIcon, PanelLeftIcon, PanelRightIcon, RotateCcwIcon, SquareDashedIcon } from "lucide-react";
import { Button, DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuLabel, DropdownMenuSeparator, DropdownMenuShortcut, DropdownMenuTrigger } from "@ugur/ui";
import type { Mode } from "./geometry";

interface WindowMenuProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  mode: Mode;
  /** Whether the window lies somewhere else or has another size than at first. */
  moved: boolean;
  onMode: (mode: Mode) => void;
  onCenter: () => void;
  onMinimize?: () => void;
  onReset: () => void;
}

/**
 * Everything the bar does by dragging, as choices: for the keyboard, and for whoever does not want to drag. It opens
 * from its button and from a right click on the bar.
 */
export function WindowMenu({ open, onOpenChange, mode, moved, onMode, onCenter, onMinimize, onReset }: WindowMenuProps) {
  return (
    <DropdownMenu open={open} onOpenChange={onOpenChange}>
      <DropdownMenuTrigger asChild>
        <Button type="button" variant="ghost" size="icon-sm" aria-label="Fenster anordnen" title="Fenster anordnen" className="text-muted-foreground">
          <ChevronDownIcon />
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="w-64">
        <DropdownMenuLabel className="text-xs text-muted-foreground">Fenster</DropdownMenuLabel>
        {mode === "max" ? (
          <DropdownMenuItem onSelect={() => onMode("normal")}>
            <Minimize2Icon />
            Ursprüngliche Größe
            <DropdownMenuShortcut>Doppelklick</DropdownMenuShortcut>
          </DropdownMenuItem>
        ) : (
          <DropdownMenuItem onSelect={() => onMode("max")}>
            <Maximize2Icon />
            Maximieren
            <DropdownMenuShortcut>Doppelklick</DropdownMenuShortcut>
          </DropdownMenuItem>
        )}
        <DropdownMenuItem disabled={mode === "left"} onSelect={() => onMode("left")}>
          <PanelLeftIcon />
          Linke Hälfte
        </DropdownMenuItem>
        <DropdownMenuItem disabled={mode === "right"} onSelect={() => onMode("right")}>
          <PanelRightIcon />
          Rechte Hälfte
        </DropdownMenuItem>
        <DropdownMenuItem onSelect={onCenter}>
          <Columns2Icon />
          Zentrieren
        </DropdownMenuItem>
        {onMinimize ? (
          <DropdownMenuItem onSelect={onMinimize}>
            <MinusIcon />
            Minimieren
          </DropdownMenuItem>
        ) : null}
        <DropdownMenuSeparator />
        <DropdownMenuItem disabled={!moved} onSelect={onReset}>
          {moved ? <RotateCcwIcon /> : <SquareDashedIcon />}
          Standard wiederherstellen
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
