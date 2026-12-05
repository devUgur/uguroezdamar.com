"use client";

import { useEffect, useState } from "react";
import { Color, SRGBColorSpace } from "three";
import type { MaterialSlot } from "../../world/parts";
import { ROOM_KINDS, type RoomKind } from "../../world/rooms";
import { PROJECT_TONES, type ProjectTone } from "../projects/tones";
import { CLOTHS, HAIRS, SKINS, type Cloth, type Look } from "./figure/looks";
import type { PersonColors } from "./figure/body";

/** Tokens of the app (globals.css) the world uses as they are. */
const APP_TOKENS = ["background", "foreground", "muted-foreground", "destructive"] as const;
/** Tokens only the world has (`--world-…`). */
const WORLD_TOKENS = [
  "ground", "meadow", "floor", "tiles", "plaster", "trim", "sky", "wood", "wood-dark", "wood-light", "metal", "brass", "dark", "leaf", "leaf-light",
  "blossom", "sunny", "pot", "soil", "paper", "brick", "screen", "warm", "ember", "fur", "ink", "blush", "lips",
] as const;

type Tokens<T extends readonly string[]> = Record<T[number], Color>;

export interface WorldColors {
  app: Tokens<typeof APP_TOKENS>;
  world: Tokens<typeof WORLD_TOKENS>;
  rooms: Record<RoomKind, Color>;
  projects: Record<ProjectTone, Color>;
  skins: Tokens<typeof SKINS>;
  hairs: Tokens<typeof HAIRS>;
  cloths: Tokens<typeof CLOTHS>;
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

/** The design tokens as they are right now. */
export function readWorldColors(): WorldColors {
  const styles = getComputedStyle(document.documentElement);
  const pick = <T extends string>(names: readonly T[], prefix = "") => Object.fromEntries(names.map((name) => [name, read(styles, prefix + name)])) as Record<T, Color>;
  const colors = { app: pick(APP_TOKENS), world: pick(WORLD_TOKENS, "world-"), rooms: pick(ROOM_KINDS, "room-"), projects: Object.fromEntries(PROJECT_TONES.map((tone) => [tone, read(styles, `project-${tone}`)])) as Record<ProjectTone, Color>, skins: pick(SKINS, "skin-"), hairs: pick(HAIRS, "hair-"), cloths: pick(CLOTHS, "cloth-") };
  return { ...colors, dark: colors.app.background.getHSL({ h: 0, s: 0, l: 0 }).l < 0.4 };
}

/** Every color in one string: two readings with the same one are the same palette. */
function signature(colors: WorldColors): string {
  const groups = [colors.app, colors.world, colors.rooms, colors.projects, colors.skins, colors.hairs, colors.cloths];
  return groups.map((group) => Object.values<Color>(group).map((color) => color.getHexString()).join()).join("|");
}

/**
 * The design tokens as three.js colors; follows the light/dark switch of the app. Other changes to the root's style
 * (a drawer sets its scroll behaviour on opening and closing) keep the palette as it is: a new one renders the whole
 * scene anew.
 */
export function useWorldColors(): WorldColors {
  const [colors, setColors] = useState<WorldColors>(readWorldColors);
  useEffect(() => {
    const observer = new MutationObserver(() => {
      const next = readWorldColors();
      setColors((current) => (signature(current) === signature(next) ? current : next));
    });
    observer.observe(document.documentElement, { attributes: true, attributeFilter: ["class", "style", "data-theme"] });
    return () => observer.disconnect();
  }, []);
  return colors;
}

function blend(base: Color, tint: Color, amount: number): Color {
  return new Color().lerpColors(base, tint, amount);
}

/** The hue of a room as a surface: as light as asked, and less colorful where it covers a lot. */
function tint(colors: WorldColors, own: Color, lightness: number, strength: number): Color {
  const { h, s } = own.getHSL({ h: 0, s: 0, l: 0 }, SRGBColorSpace);
  return new Color().setHSL(h, s * strength, colors.dark ? lightness * 0.56 : lightness, SRGBColorSpace);
}

export function floorColor(colors: WorldColors, floor: "planks" | "tiles", room: RoomKind): Color {
  return blend(floor === "tiles" ? colors.world.tiles : colors.world.floor, colors.rooms[room], 0.07);
}

/** The color of a material slot in a room: some slots take the room's color, most are the same everywhere. */
export function slotColor(colors: WorldColors, slot: MaterialSlot, room: RoomKind): Color {
  const { world, rooms } = colors;
  const own = rooms[room];
  switch (slot) {
    case "rug":
      return tint(colors, own, 0.79, 0.85);
    case "rugDark":
      return own.clone().multiplyScalar(colors.dark ? 0.5 : 0.8);
    case "wallpaper":
      return tint(colors, own, 0.82, 0.62);
    case "panel":
      return tint(colors, own, 0.93, colors.dark ? 0.2 : 0.5);
    case "fabric":
      return tint(colors, own, 0.45, 0.95);
    case "cushion":
      return tint(colors, own, 0.72, 0.9);
    case "curtain":
      return tint(colors, own, 0.68, 0.8);
    case "accent":
      return own;
    case "glass":
      return world.sky;
    case "woodDark":
      return world["wood-dark"];
    case "woodLight":
      return world["wood-light"];
    case "leafLight":
      return world["leaf-light"];
    default:
      return world[slot];
  }
}

export function personColors(colors: WorldColors, look: Look, room: RoomKind): PersonColors {
  const cloth = (name: Cloth): Color => (name === "room" ? colors.rooms[room] : colors.cloths[name]);
  const skin = colors.skins[look.skin];
  return {
    skin,
    blush: blend(skin, colors.world.blush, 0.32),
    hair: colors.hairs[look.hair],
    top: cloth(look.top),
    inner: cloth(look.inner),
    legs: cloth(look.legs),
    shoes: cloth(look.shoes),
    accent: colors.rooms[room],
    ink: colors.world.ink,
    white: colors.world.paper,
    lips: blend(skin, colors.world.lips, 0.75),
    wood: colors.world["wood-dark"],
  };
}
