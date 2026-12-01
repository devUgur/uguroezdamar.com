"use client";

import { useCallback, useMemo } from "react";
import { changeAddress, useAddressValue } from "../office/address";
import { parseMainView, parseSelection, parseTab, parseThread, selectionValue, type AgentTab, type MainView, type Selection } from "./selection";

/** The menu over the world, and the way to another one. */
export function setView(next: MainView): void {
  changeAddress((query) => {
    if (next === "world") query.delete("view");
    else query.set("view", next);
    if (next !== "chats") query.delete("thread");
  }, { leave: true });
}

export function useView(): MainView {
  const view = useAddressValue("view");
  return parseMainView({ get: () => view });
}

/** The inspector's selection, read from and written to the address without a server request (as useOfficeScope). */
export function useInspector() {
  const select = useAddressValue("select");
  const agent = useAddressValue("agent");
  const tabValue = useAddressValue("tab");
  const thread = useAddressValue("thread");
  // The same selection stays the same object, whatever else changes.
  const selection = useMemo(() => parseSelection({ get: (name) => (name === "select" ? select : name === "agent" ? agent : null) }), [select, agent]);
  const tab = parseTab({ get: () => tabValue });
  const threadId = parseThread({ get: () => thread });
  const view = useView();

  const choose = useCallback((next: Selection | null, nextTab?: AgentTab) => {
    changeAddress((query) => {
      query.delete("agent");
      query.delete("tab");
      if (next) query.set("select", selectionValue(next));
      else query.delete("select");
      if (nextTab && nextTab !== "chat") query.set("tab", nextTab);
    });
  }, []);

  // Tabs are no steps in the history: back leads to what was selected before.
  const setTab = useCallback((next: AgentTab) => {
    changeAddress((query) => (next === "chat" ? query.delete("tab") : query.set("tab", next)), { replace: true });
  }, []);

  const setThread = useCallback((next: string | null) => {
    changeAddress((query) => (next ? query.set("thread", next) : query.delete("thread")));
  }, []);

  return { selection, tab, view, threadId, select: choose, setTab, setThread };
}
