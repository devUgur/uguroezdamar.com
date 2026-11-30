"use client";

import { useCallback, useMemo } from "react";
import { useSearchParams } from "next/navigation";
import { parseMainView, parseSelection, parseTab, selectionValue, type AgentTab, type MainView, type Selection } from "./selection";

function go(change: (params: URLSearchParams) => void, replace = false): void {
  const url = new URL(window.location.href);
  change(url.searchParams);
  const next = `${url.pathname}${url.search}`;
  if (next === `${window.location.pathname}${window.location.search}`) return;
  if (replace) window.history.replaceState(null, "", next);
  else window.history.pushState(null, "", next);
}

/** The inspector's selection, read from and written to the address without a server request (as useOfficeScope). */
export function useInspector() {
  const params = useSearchParams();
  const selection = useMemo(() => parseSelection(params), [params]);
  const tab = parseTab(params);
  const view = parseMainView(params);

  const select = useCallback((next: Selection | null, nextTab?: AgentTab) => {
    go((query) => {
      query.delete("agent");
      query.delete("tab");
      if (next) query.set("select", selectionValue(next));
      else query.delete("select");
      if (nextTab && nextTab !== "chat") query.set("tab", nextTab);
    });
  }, []);

  // Tabs are no steps in the history: back leads to what was selected before.
  const setTab = useCallback((next: AgentTab) => {
    go((query) => (next === "chat" ? query.delete("tab") : query.set("tab", next)), true);
  }, []);

  const setView = useCallback((next: MainView) => {
    go((query) => (next === "board" ? query.set("view", "board") : query.delete("view")));
  }, []);

  return { selection, tab, view, select, setTab, setView };
}
