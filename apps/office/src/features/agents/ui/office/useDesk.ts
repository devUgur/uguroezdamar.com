"use client";

import { useEffect, useMemo, useSyncExternalStore } from "react";
import type { WindowControl, WindowState } from "@/src/ui/window/control";
import type { MainView } from "../inspector/selection";
import { setView } from "../inspector/useInspector";
import { changeAddress } from "./address";
import { closed, dockAction, EMPTY_DESK, followAddress, frontOf, minimized, opened, stateOf, WINDOWS, type Desk, type WindowId } from "./desk";

/** The desk lives as long as the office does: going to the settings and back keeps every window as it was. */
let desk: Desk = EMPTY_DESK;
const listeners = new Set<() => void>();

function setDesk(next: Desk) {
  if (next === desk) return;
  desk = next;
  for (const listener of listeners) listener();
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

/** The address names the window in front; switching between windows is no step back in the history. */
function showFront(next: Desk, { replace, dropThread = false }: { replace: boolean; dropThread?: boolean }) {
  setDesk(next);
  const front = frontOf(next);
  changeAddress(
    (query) => {
      if (front) query.set("view", front);
      else query.delete("view");
      if (dropThread) query.delete("thread");
    },
    { replace, leave: true },
  );
}

const act = {
  open: (id: WindowId) => showFront(opened(desk, id), { replace: false }),
  focus: (id: WindowId) => showFront(opened(desk, id), { replace: true }),
  minimize: (id: WindowId) => showFront(minimized(desk, id), { replace: true }),
  // Closing what is in front is a step, as leaving a menu was; a window behind goes quietly. Its conversation goes with the chats.
  close: (id: WindowId) => showFront(closed(desk, id), { replace: frontOf(desk) !== id, dropThread: id === "chats" }),
};

export interface DockEntry {
  state: WindowState;
  front: boolean;
}

interface Options {
  /** Windows side by side; on a phone one menu at a time, as the address says. */
  windowed: boolean;
  /** False while the settings lie over the office: the windows wait out of sight. */
  active: boolean;
  view: MainView;
}

/**
 * The windows of the office: which are open, which wait in the bar, which lies in front. The address keeps naming the
 * one in front, so every link to the board or the chats goes on working, and back closes it.
 */
export function useDesk({ windowed, active, view }: Options) {
  const current = useSyncExternalStore(subscribe, () => desk, () => EMPTY_DESK);

  useEffect(() => {
    if (windowed && active) setDesk(followAddress(desk, view));
  }, [windowed, active, view]);

  return useMemo(() => {
    const controls = {} as Record<WindowId, WindowControl>;
    const docks = {} as Record<WindowId, DockEntry>;
    WINDOWS.forEach((id) => {
      if (!windowed) {
        const state: WindowState = view === id ? "open" : "closed";
        controls[id] = { state, front: true, layer: 1, order: 0, hidden: false, onFocus: () => undefined, onClose: () => setView("world") };
        docks[id] = { state, front: state === "open" };
        return;
      }
      const state = stateOf(current, id);
      const front = frontOf(current) === id;
      controls[id] = {
        state,
        front,
        layer: current.order.indexOf(id) + 1,
        order: WINDOWS.indexOf(id),
        hidden: !active,
        onFocus: () => act.focus(id),
        onClose: () => act.close(id),
        onMinimize: () => act.minimize(id),
      };
      docks[id] = { state, front };
    });
    const visible = windowed ? frontOf(current) !== null : view !== "world";
    /** A window's button in the bar: opens it, brings it to the front, or, in front already, minimizes it. */
    const dock = (id: WindowId) => {
      if (!windowed) return setView(view === id ? "world" : id);
      const action = dockAction(desk, id);
      if (action === "minimize") act.minimize(id);
      else if (action === "focus") act.focus(id);
      else act.open(id);
    };
    return { controls, docks, visible, dock };
  }, [current, windowed, active, view]);
}
