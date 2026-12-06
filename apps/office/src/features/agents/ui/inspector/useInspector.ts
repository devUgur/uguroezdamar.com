"use client";

import { useCallback, useEffect, useMemo, useRef } from "react";
import { changeAddress, useAddressValue } from "../office/address";
import { DEFAULT_AGENT_TAB, hasAgentTabs, parseMainView, parseSelection, parseTab, parseThread, selectionValue, tabFor, type AgentTab, type MainView, type Selection } from "./selection";

/** The tab in the address: left out when it is the default, so a plain link to a person opens on the profile. */
function writeTab(query: URLSearchParams, tab: AgentTab | null): void {
  if (tab && tab !== DEFAULT_AGENT_TAB) query.set("tab", tab);
  else query.delete("tab");
}

/** The menu over the world, and the way to another one. */
export function setView(next: MainView): void {
  changeAddress((query) => {
    if (next === "world") query.delete("view");
    else query.set("view", next);
    // Another window leaves the chats open beside it, with their conversation.
    if (next === "world") query.delete("thread");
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
  // The tab last used on a person; it outlives a task or an area chosen in between, and follows the back button.
  const lastTab = useRef<AgentTab>(hasAgentTabs(selection) ? tab : DEFAULT_AGENT_TAB);
  useEffect(() => {
    if (hasAgentTabs(selection)) lastTab.current = tab;
  }, [selection, tab]);

  const choose = useCallback((next: Selection | null, nextTab?: AgentTab) => {
    const opened = tabFor(next, nextTab, lastTab.current);
    if (opened) lastTab.current = opened;
    changeAddress((query) => {
      query.delete("agent");
      if (next) query.set("select", selectionValue(next));
      else query.delete("select");
      writeTab(query, opened);
    });
  }, []);

  // Tabs are no steps in the history: back leads to what was selected before.
  const setTab = useCallback((next: AgentTab) => {
    lastTab.current = next;
    changeAddress((query) => writeTab(query, next), { replace: true });
  }, []);

  const setThread = useCallback((next: string | null) => {
    changeAddress((query) => (next ? query.set("thread", next) : query.delete("thread")));
  }, []);

  return { selection, tab, view, threadId, select: choose, setTab, setThread };
}
