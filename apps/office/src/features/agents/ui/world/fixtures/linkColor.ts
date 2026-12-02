import type { Color } from "three";
import type { LinkState } from "../../../links";
import type { WorldColors } from "../palette";

/** The color of a connection's state, as on the desk signs: working in the dev color, ready in the QA color. */
export function stateColor(colors: WorldColors, state: LinkState): Color {
  if (state === "working") return colors.rooms.dev;
  if (state === "ready") return colors.rooms.qa;
  if (state === "attention") return colors.app.destructive;
  return colors.app["muted-foreground"];
}
