"use client";

import { useEffect, useState } from "react";
import { Color, SRGBColorSpace } from "three";
import type { MaterialSlot } from "../../world/parts";
import { ROOM_KINDS, type RoomKind } from "../../world/rooms";

/** Tokens of the app (globals.css) the world uses as they are. */
const APP_TOKENS = ["background", "surface", "foreground", "card", "primary", "muted-foreground", "border", "destructive"] as const;
/** Tokens only the world has (`--world-…`). */
const WORLD_TOKENS = ["ground", "floor", "wall", "trim", "wood", "wood-dark", "metal", "dark", "leaf", "pot", "paper", "shell", "visor", "screen", "attention"] as const;

export interface WorldColors {
  app: Record<(typeof APP_TOKENS)[number], Color>;
  world: Record<(typeof WORLD_TOKENS)[number], Color>;
  rooms: Record<RoomKind, Color>;
  dark: boolean;
}

/** A token such as `40 29% 94%` (the format of globals.css) as a three.js color. */
function read(styles: CSSStyleDeclaration, name: string): Color {
  const [hue = 0, saturation = 0, lightness = 50] = styles
    .getPropertyValue(`--${name}`)
    .trim()
    .split(/\s+/)
    .map((part) => Number.parseFloat(part));
  return new Color().setHSL(hue / 360, saturation / 100, lightness / 100, SRGBColorSpace);
}

function readAll(): WorldColors {
  const styles = getComputedStyle(document.documentElement);
  const pick = <T extends string>(names: readonly T[], prefix = "") => Object.fromEntries(names.map((name) => [name, read(styles, prefix + name)])) as Record<T, Color>;
  const colors = { app: pick(APP_TOKENS), world: pick(WORLD_TOKENS, "world-"), rooms: pick(ROOM_KINDS, "room-") };
  return { ...colors, dark: colors.app.background.getHSL({ h: 0, s: 0, l: 0 }).l < 0.4 };
}

/** The design tokens as three.js colors; follows the light/dark switch of the app. */
export function useWorldColors(): WorldColors {
  const [colors, setColors] = useState<WorldColors>(readAll);
  useEffect(() => {
    const observer = new MutationObserver(() => setColors(readAll()));
    observer.observe(document.documentElement, { attributes: true, attributeFilter: ["class", "style", "data-theme"] });
    return () => observer.disconnect();
  }, []);
  return colors;
}

function blend(base: Color, tint: Color, amount: number): Color {
  return new Color().lerpColors(base, tint, amount);
}

/** The color of a material slot in a room: some slots take the room's color, most are the same everywhere. */
export function slotColor(colors: WorldColors, slot: MaterialSlot, room: RoomKind): Color {
  const { world, rooms } = colors;
  switch (slot) {
    case "floor":
      return blend(world.floor, rooms[room], room === "forum" ? 0.06 : colors.dark ? 0.16 : 0.22);
    case "rug":
      return blend(world.floor, rooms[room], colors.dark ? 0.36 : 0.55);
    case "fabric":
      return blend(world.dark, rooms[room], 0.62);
    case "cushion":
      return blend(world.paper, rooms[room], 0.72);
    case "accent":
      return rooms[room];
    case "glow":
      return world.screen;
    case "glass":
      return world.metal;
    case "woodDark":
      return world["wood-dark"];
    default:
      return world[slot];
  }
}
