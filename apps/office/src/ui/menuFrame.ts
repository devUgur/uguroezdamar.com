/**
 * Where every menu of the office lies: below the bar, with the stage's own distance to every edge (`--stage-edge` in
 * globals.css), and never over the inspector. Where the stage is larger than a menu needs, it stays that size in the
 * middle, with the world around it. One frame for all of them, so going from one to the next changes the content and not
 * the place.
 */
export const menuFrame = "@container inset-x-(--stage-edge) top-(--stage-top) bottom-(--stage-edge) m-auto max-w-5xl @2xl/stage:max-h-148";

/** The same frame on the phone, where the menu is a drawer from below (StageDialog). */
export const menuDrawer =
  "data-[vaul-drawer-direction=bottom]:inset-x-(--stage-edge) data-[vaul-drawer-direction=bottom]:top-(--stage-top) data-[vaul-drawer-direction=bottom]:bottom-(--stage-edge)";
