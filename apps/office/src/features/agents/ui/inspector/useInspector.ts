"use client";

import { useCallback, useMemo } from "react";
import { changeAddress, useAddress } from "../office/address";
import { parseMainView, parseSelection, parseTab, selectionValue, type AgentTab, type MainView, type Selection } from "./selection";

/** The inspector's selection, read from and written to the address without a server request (as useOfficeScope). */
export function useInspector() {
  const params = useAddress();
  const selection = useMemo(() => parseSelection(params), [params]);
  const tab = parseTab(params);
  const view = parseMainView(params);

  const select = useCallback((next: Selection | null, nextTab?: AgentTab) => {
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
    changeAddress((query) => (next === "chat" ? query.delete("tab") : query.set("tab", next)), true);
  }, []);

  const setView = useCallback((next: MainView) => {
    changeAddress((query) => (next === "board" ? query.set("view", "board") : query.delete("view")));
  }, []);

  return { selection, tab, view, select, setTab, setView };
}
