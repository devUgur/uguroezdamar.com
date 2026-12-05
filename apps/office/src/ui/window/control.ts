/** Whether a window is there: closed it is gone with all it held, minimized it waits in the bar. */
export type WindowState = "closed" | "open" | "minimized";

/** What whoever arranges the windows tells one of them, and how it answers. */
export interface WindowControl {
  state: WindowState;
  /** The window in front: it takes the keys, and its lights glow. */
  front: boolean;
  /** Its place in the stack, from 1 at the back. */
  layer: number;
  /** Its step in the cascade of windows that open at their default place. */
  order: number;
  /** Out of sight for a while, without animation and with everything it holds (the settings lie over the office). */
  hidden: boolean;
  onFocus: () => void;
  onClose: () => void;
  /** Absent: this window cannot be minimized, and its yellow light stays off. */
  onMinimize?: () => void;
}

/** A window that is the only one: always in front, closed by its own button, never minimized. */
export function soleWindow(open: boolean, onClose: () => void): WindowControl {
  return { state: open ? "open" : "closed", front: true, layer: 5, order: 0, hidden: false, onFocus: () => undefined, onClose };
}
