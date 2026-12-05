"use client";

import { cn } from "@ugur/core";
import { Maximize2Icon, Minimize2Icon, MinusIcon, XIcon, type LucideIcon } from "lucide-react";

interface TrafficLightsProps {
  /** Lit only on the window in front, or while the pointer is on them. */
  active: boolean;
  maximized: boolean;
  onClose: () => void;
  /** Absent: the window cannot be minimized; its light stays grey. */
  onMinimize?: () => void;
  onZoom: () => void;
}

const TONE = { close: "bg-window-close", minimize: "bg-window-minimize", zoom: "bg-window-zoom" } as const;
/** A window behind the others has grey lights; they light up under the pointer. */
const HOVER = { close: "group-hover/lights:bg-window-close", minimize: "group-hover/lights:bg-window-minimize", zoom: "group-hover/lights:bg-window-zoom" } as const;

function Light({ tone, label, icon: Icon, active, onClick }: { tone: keyof typeof TONE; label: string; icon: LucideIcon; active: boolean; onClick?: () => void }) {
  return (
    <button
      type="button"
      aria-label={label}
      title={label}
      disabled={!onClick}
      onClick={onClick}
      className={cn(
        // The button is as small as the light; its pointer area is larger.
        "group/light relative grid size-3 shrink-0 place-items-center rounded-full ring-1 ring-black/10 ring-inset transition-[background-color,transform] duration-150 after:absolute after:-inset-1.5 active:scale-90 disabled:bg-muted-foreground/25! focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-1 focus-visible:ring-offset-background motion-reduce:transition-none dark:ring-white/10",
        active ? TONE[tone] : ["bg-muted-foreground/30", HOVER[tone]],
      )}
    >
      <Icon aria-hidden strokeWidth={3} className="size-2 text-black/60 opacity-0 transition-opacity duration-100 group-hover/lights:opacity-100 group-focus-within/lights:opacity-100 group-disabled/light:hidden" />
    </button>
  );
}

/**
 * The three lights at the top left of a window, as on a desktop: close, minimize, and fill the stage or come back to
 * the own size. Their signs show while the pointer is on any of them.
 */
export function TrafficLights({ active, maximized, onClose, onMinimize, onZoom }: TrafficLightsProps) {
  return (
    <div data-window-controls className="group/lights flex items-center gap-2 px-0.5">
      <Light tone="close" label="Schließen" icon={XIcon} active={active} onClick={onClose} />
      <Light tone="minimize" label="Minimieren" icon={MinusIcon} active={active} onClick={onMinimize} />
      <Light tone="zoom" label={maximized ? "Ursprüngliche Größe" : "Maximieren"} icon={maximized ? Minimize2Icon : Maximize2Icon} active={active} onClick={onZoom} />
    </div>
  );
}
