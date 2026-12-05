/**
 * Where a menu of the office lies on a phone, where it is a drawer from below (StageDialog): below the bar, with the
 * stage's own distance to every edge (`--stage-edge` in globals.css). Wider, the menus are windows (ui/window), which
 * keep the same distances.
 */
export const menuDrawer =
  "data-[vaul-drawer-direction=bottom]:inset-x-(--stage-edge) data-[vaul-drawer-direction=bottom]:top-(--stage-top) data-[vaul-drawer-direction=bottom]:bottom-(--stage-edge)";

/** As long as such a drawer takes to slide away: vaul's own duration. */
export const DRAWER_MS = 500;
