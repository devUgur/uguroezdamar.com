"use client";

import { memo, type RefObject } from "react";
import { BoxIcon, ChevronDownIcon, EyeIcon, GaugeIcon, MapIcon, TagIcon, VideoIcon } from "lucide-react";
import {
  Button,
  DropdownMenu,
  DropdownMenuCheckboxItem,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuPortal,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuSeparator,
  DropdownMenuShortcut,
  DropdownMenuSub,
  DropdownMenuSubContent,
  DropdownMenuSubTrigger,
  DropdownMenuTrigger,
} from "@ugur/ui";
import type { AgentSummary } from "../../types";
import { BubbleMenu } from "../bubbles/BubbleMenu";
import type { CameraApi } from "../world/CameraRig";
import { NAME_TAG_CHOICES } from "./nameTags";
import { NAME_TAGS, type StagePrefs } from "./stagePrefs";

interface ViewMenuProps {
  prefs: StagePrefs;
  /** The 3D scene can be drawn in this browser. */
  canDraw: boolean;
  camera: RefObject<CameraApi | null>;
  /** The team, for the speech bubbles' filter. */
  agents: AgentSummary[];
  onChange: (change: Partial<StagePrefs>) => void;
}

const QUALITY: { value: StagePrefs["quality"]; label: string }[] = [
  { value: "auto", label: "Automatisch" },
  { value: "high", label: "Scharf" },
  { value: "low", label: "Sparsam" },
];
const CAMERA: { label: string; keys: string; act: (camera: CameraApi) => void }[] = [
  { label: "Ganzes Büro", keys: "Pos1", act: (camera) => camera.overview() },
  { label: "Näher heran", keys: "+", act: (camera) => camera.zoom(1) },
  { label: "Weiter weg", keys: "−", act: (camera) => camera.zoom(-1) },
  { label: "Nach links drehen", keys: "Q", act: (camera) => camera.turn(-Math.PI / 6) },
  { label: "Nach rechts drehen", keys: "E", act: (camera) => camera.turn(Math.PI / 6) },
];

/** How the office is shown: 3D or map, name tags, speech bubbles, sharpness, and the camera with its keys. */
export const ViewMenu = memo(function ViewMenu({ prefs, canDraw, camera, agents, onChange }: ViewMenuProps) {
  const flat = prefs.mode === "2d" || !canDraw;
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button type="button" variant="ghost" size="sm" aria-label="Ansicht">
          <EyeIcon />
          <span className="hidden @2xl:inline">Ansicht</span>
          <ChevronDownIcon className="hidden text-muted-foreground @md:block" />
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="start" sideOffset={8} className="w-56">
        <DropdownMenuLabel className="text-xs font-normal text-muted-foreground">Büro als</DropdownMenuLabel>
        <DropdownMenuRadioGroup value={flat ? "2d" : "3d"} onValueChange={(mode) => onChange({ mode: mode === "2d" ? "2d" : "3d" })}>
          <DropdownMenuRadioItem value="3d" disabled={!canDraw}>
            <BoxIcon />
            3D-Welt
          </DropdownMenuRadioItem>
          <DropdownMenuRadioItem value="2d">
            <MapIcon />
            Karte
          </DropdownMenuRadioItem>
        </DropdownMenuRadioGroup>
        <DropdownMenuSeparator />
        <DropdownMenuGroup>
          <DropdownMenuSub>
            <DropdownMenuSubTrigger disabled={flat}>
              <VideoIcon />
              Kamera
            </DropdownMenuSubTrigger>
            <DropdownMenuPortal>
              <DropdownMenuSubContent className="w-56">
                <DropdownMenuCheckboxItem checked={prefs.cameraFollow} onSelect={(event) => event.preventDefault()} onCheckedChange={(cameraFollow) => onChange({ cameraFollow })}>
                  Ausgewählten folgen
                </DropdownMenuCheckboxItem>
                <DropdownMenuSeparator />
                {CAMERA.map(({ label, keys, act }) => (
                  <DropdownMenuItem
                    key={label}
                    // The menu stays open: one click is seldom enough.
                    onSelect={(event) => {
                      event.preventDefault();
                      if (camera.current) act(camera.current);
                    }}
                  >
                    {label}
                    <DropdownMenuShortcut>{keys}</DropdownMenuShortcut>
                  </DropdownMenuItem>
                ))}
              </DropdownMenuSubContent>
            </DropdownMenuPortal>
          </DropdownMenuSub>
          <DropdownMenuSub>
            <DropdownMenuSubTrigger disabled={flat}>
              <TagIcon />
              Namensschilder
            </DropdownMenuSubTrigger>
            <DropdownMenuPortal>
              <DropdownMenuSubContent>
                <DropdownMenuRadioGroup value={prefs.names} onValueChange={(names) => onChange({ names: NAME_TAGS.find((tags) => tags === names) ?? "selected" })}>
                  {NAME_TAG_CHOICES.map(({ value, long }) => (
                    <DropdownMenuRadioItem key={value} value={value}>
                      {long}
                    </DropdownMenuRadioItem>
                  ))}
                </DropdownMenuRadioGroup>
              </DropdownMenuSubContent>
            </DropdownMenuPortal>
          </DropdownMenuSub>
          <DropdownMenuSub>
            <DropdownMenuSubTrigger disabled={flat}>
              <GaugeIcon />
              Bildschärfe
            </DropdownMenuSubTrigger>
            <DropdownMenuPortal>
              <DropdownMenuSubContent>
                <DropdownMenuRadioGroup value={prefs.quality} onValueChange={(quality) => onChange({ quality: quality as StagePrefs["quality"] })}>
                  {QUALITY.map(({ value, label }) => (
                    <DropdownMenuRadioItem key={value} value={value}>
                      {label}
                    </DropdownMenuRadioItem>
                  ))}
                </DropdownMenuRadioGroup>
              </DropdownMenuSubContent>
            </DropdownMenuPortal>
          </DropdownMenuSub>
          {flat ? null : <BubbleMenu prefs={prefs} agents={agents} onChange={onChange} />}
        </DropdownMenuGroup>
      </DropdownMenuContent>
    </DropdownMenu>
  );
});
