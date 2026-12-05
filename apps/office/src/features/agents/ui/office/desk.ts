import type { WindowState } from "@/src/ui/window/control";
import type { MainView } from "../inspector/selection";

/** The menus of the office that are windows. */
export type WindowId = Exclude<MainView, "world">;
export const WINDOWS: readonly WindowId[] = ["projects", "board", "chats"];

/** The windows on the stage: in the order they lie, the last in front, and which of them wait in the bar. */
export interface Desk {
  order: readonly WindowId[];
  minimized: readonly WindowId[];
}

export const EMPTY_DESK: Desk = { order: [], minimized: [] };

/** Opened, or brought back from the bar: in front. */
export function opened(desk: Desk, id: WindowId): Desk {
  return { order: [...desk.order.filter((entry) => entry !== id), id], minimized: desk.minimized.filter((entry) => entry !== id) };
}

export function closed(desk: Desk, id: WindowId): Desk {
  return { order: desk.order.filter((entry) => entry !== id), minimized: desk.minimized.filter((entry) => entry !== id) };
}

export function minimized(desk: Desk, id: WindowId): Desk {
  return desk.order.includes(id) && !desk.minimized.includes(id) ? { ...desk, minimized: [...desk.minimized, id] } : desk;
}

/** Every window that is to be seen closes; those in the bar stay there. */
export function cleared(desk: Desk): Desk {
  return { order: desk.order.filter((entry) => desk.minimized.includes(entry)), minimized: desk.minimized };
}

/** The window in front: the last one that is to be seen. */
export function frontOf(desk: Desk): WindowId | null {
  return [...desk.order].reverse().find((entry) => !desk.minimized.includes(entry)) ?? null;
}

export function stateOf(desk: Desk, id: WindowId): WindowState {
  if (!desk.order.includes(id)) return "closed";
  return desk.minimized.includes(id) ? "minimized" : "open";
}

/**
 * The desk after the address changed: the address names the window in front. A window it names comes to the front;
 * none named means the world, so whatever is to be seen closes (back to the world, or into a project).
 */
export function followAddress(desk: Desk, view: MainView): Desk {
  if (view === "world") return frontOf(desk) ? cleared(desk) : desk;
  return frontOf(desk) === view ? desk : opened(desk, view);
}

/** What a click on a window's button in the bar does, as on a desktop's dock. */
export function dockAction(desk: Desk, id: WindowId): "open" | "focus" | "minimize" {
  const state = stateOf(desk, id);
  if (state !== "open") return "open";
  return frontOf(desk) === id ? "minimize" : "focus";
}
