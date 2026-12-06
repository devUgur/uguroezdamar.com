"use client";

import { useEffect, useRef, useState } from "react";
import { loadThreads } from "../../actions";
import type { Thread } from "../../types";

const EMPTY: ReadonlyMap<string, Thread> = new Map();

/**
 * The open conversations by id, for the titles and kinds in the history. Asked for again when a conversation turns up
 * that was not asked about yet, never twice for the same one: an archived or old one stays without, and nothing loops.
 */
export function useThreadIndex(threadIds: readonly string[]): ReadonlyMap<string, Thread> {
  const [index, setIndex] = useState(EMPTY);
  const asked = useRef(new Set<string>());
  const wanted = [...new Set(threadIds)].sort().join(",");

  useEffect(() => {
    const ids = wanted ? wanted.split(",") : [];
    if (ids.every((id) => asked.current.has(id))) return;
    for (const id of ids) asked.current.add(id);
    // Every answer holds all open conversations: a later one only replaces an earlier one, nothing is cancelled.
    loadThreads().then(
      (threads) => setIndex(new Map(threads.map((thread) => [thread.id, thread]))),
      () => undefined,
    );
  }, [wanted]);

  return index;
}
