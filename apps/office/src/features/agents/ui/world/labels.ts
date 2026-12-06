import type { Group } from "three";
import type { NameTags } from "../hud/stagePrefs";

/** What decides whether a figure wears its name tag. */
export interface NameTagCase {
  mode: NameTags;
  selected: boolean;
  /** Under the pointer right now. */
  hovered: boolean;
  /** Works on something or waits for the owner. */
  busy: boolean;
}

/**
 * Whether a figure wears its name tag. Whoever is selected or pointed at is named in every mode but "none"; "work" adds
 * who is busy, "all" everybody. Speech bubbles and the "!" of a waiting figure do not depend on it.
 */
export function wearsName({ mode, selected, hovered, busy }: NameTagCase): boolean {
  if (mode === "none") return false;
  if (mode === "all" || selected || hovered) return true;
  return mode === "work" && busy;
}

/** The labels above the canvas by agent id; the scene moves them without React. */
export type LabelElements = Map<string, HTMLElement>;

/** The figures' root groups by agent id, so the projector can find them without searching the scene. */
export type FigureRegistry = Map<string, Group>;
