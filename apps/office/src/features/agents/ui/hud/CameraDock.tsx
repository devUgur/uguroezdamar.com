"use client";

import { memo, type RefObject } from "react";
import { HouseIcon, MinusIcon, PlusIcon, RotateCcwIcon, RotateCwIcon, type LucideIcon } from "lucide-react";
import { Button, ButtonGroup, Tooltip, TooltipContent, TooltipTrigger } from "@ugur/ui";
import type { CameraApi } from "../world/CameraRig";

const BUTTONS: { label: string; icon: LucideIcon; act: (camera: CameraApi) => void }[] = [
  { label: "Weiter weg", icon: MinusIcon, act: (camera) => camera.zoom(-1) },
  { label: "Näher heran", icon: PlusIcon, act: (camera) => camera.zoom(1) },
  { label: "Nach links drehen", icon: RotateCcwIcon, act: (camera) => camera.turn(-Math.PI / 6) },
  { label: "Nach rechts drehen", icon: RotateCwIcon, act: (camera) => camera.turn(Math.PI / 6) },
  { label: "Ganzes Büro", icon: HouseIcon, act: (camera) => camera.overview() },
];

/** The camera in five buttons, upright along the edge, for whoever has no wheel or no second mouse button. */
export const CameraDock = memo(function CameraDock({ camera }: { camera: RefObject<CameraApi | null> }) {
  return (
    <ButtonGroup orientation="vertical" aria-label="Kamera" className="w-9 divide-y divide-border overflow-hidden rounded-lg border border-border bg-background shadow-sm">
      {BUTTONS.map(({ label, icon: Icon, act }) => (
        <Tooltip key={label}>
          <TooltipTrigger asChild>
            <Button type="button" variant="ghost" size="icon" aria-label={label} onClick={() => camera.current && act(camera.current)} className="w-full rounded-none focus-visible:ring-inset">
              <Icon />
            </Button>
          </TooltipTrigger>
          <TooltipContent side="right">{label}</TooltipContent>
        </Tooltip>
      ))}
    </ButtonGroup>
  );
});
