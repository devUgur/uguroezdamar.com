"use client";

import { createContext, useContext } from "react";
import type { AgentEvent } from "../../types";
import type { LiveDelta } from "../live/useLiveSocket";

/** What comes in live, with the person of the office it comes from. */
export interface FeedListener {
  onEvent: (event: AgentEvent, speaker: string | null) => void;
  onDelta: (delta: LiveDelta, speaker: string) => void;
  /** The connection (re)opened: what happened while it was down is read again from the stored history. */
  onResync?: () => void;
}

/** The office's one live connection, for any number of views: none opens a socket of its own. */
export interface LiveFeed {
  event: FeedListener["onEvent"];
  delta: FeedListener["onDelta"];
  resync: () => void;
  subscribe: (listener: FeedListener) => () => void;
}

export function createFeed(): LiveFeed {
  const listeners = new Set<FeedListener>();
  return {
    event: (event, speaker) => listeners.forEach((listener) => listener.onEvent(event, speaker)),
    delta: (delta, speaker) => listeners.forEach((listener) => listener.onDelta(delta, speaker)),
    resync: () => listeners.forEach((listener) => listener.onResync?.()),
    subscribe: (listener) => {
      listeners.add(listener);
      return () => void listeners.delete(listener);
    },
  };
}

const Feed = createContext<LiveFeed | null>(null);
export const LiveFeedProvider = Feed.Provider;
export const useLiveFeed = () => useContext(Feed);
