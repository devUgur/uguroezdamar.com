import type { Group } from "three";

/** The labels above the canvas by agent id; the scene moves them without React. */
export type LabelElements = Map<string, HTMLElement>;

/** The figures' root groups by agent id, so the projector can find them without searching the scene. */
export type FigureRegistry = Map<string, Group>;
