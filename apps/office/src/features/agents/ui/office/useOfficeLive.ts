"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import type { AgentEvent, AgentSummary, OfficeSnapshot } from "../../types";
import { loadOfficeState } from "../../actions";
import { useLiveSocket, type LiveDelta } from "../live/useLiveSocket";
import { activityOf, bubbleOf, currentActivity, type AgentActivity, type AgentLiveState } from "./agentState";

/** How long a reply stays in the bubble after the agent finished. */
const BUBBLE_MS = 8000;
/** How often states nobody ended are checked for their age. */
const STALE_CHECK_MS = 60_000;

/** What is known of one agent: its activity, the event that set it, and what it says. */
interface Known {
  activity: AgentActivity;
  since: number;
  seenAt: number;
  eventId: number;
  bubble: string;
}

function withSnapshot(known: Record<string, Known>, snapshot: OfficeSnapshot): Record<string, Known> {
  const next = { ...known };
  for (const [id, agent] of Object.entries(snapshot.agents)) {
    // An event this browser has already seen is newer than the snapshot.
    if ((known[id]?.eventId ?? -1) > agent.lastEventId) continue;
    next[id] = { activity: agent.activity, since: agent.since ?? 0, seenAt: agent.seenAt ?? agent.since ?? 0, eventId: agent.lastEventId, bubble: known[id]?.bubble ?? "" };
  }
  return next;
}

function initialKnown(agents: AgentSummary[], snapshot: OfficeSnapshot | null): Record<string, Known> {
  const fromList = Object.fromEntries(
    agents.map((agent) => [agent.id, { activity: activityOf(agent.lastEvent) ?? "idle", since: 0, seenAt: agent.lastEventAt ?? 0, eventId: -1, bubble: "" } satisfies Known]),
  );
  return snapshot ? withSnapshot(fromList, snapshot) : fromList;
}

/**
 * What every agent does, live: the API's snapshot first, then events. Both are ordered by event id, and an event that
 * says nothing about an agent's activity does not touch it. Where the figures are is the simulation's business.
 */
export function useOfficeLive(
  agents: AgentSummary[],
  origin: string | null,
  initialPresence: OfficeSnapshot | null,
  initialPresenceError: string | null,
  /** Every live event, for views beside the room (the board reloads on work events). */
  onAnyEvent?: (event: AgentEvent) => void,
  /** Text an agent is writing at this moment. */
  onAnyDelta?: (delta: LiveDelta) => void,
  /** The socket (re)opened: views beside the room read what they may have missed. */
  onResync?: () => void,
) {
  const onAnyEventRef = useRef(onAnyEvent);
  useEffect(() => {
    onAnyEventRef.current = onAnyEvent;
  });
  const onDeltaRef = useRef(onAnyDelta);
  useEffect(() => {
    onDeltaRef.current = onAnyDelta;
  });
  const router = useRouter();
  const [known, setKnown] = useState(() => initialKnown(agents, initialPresence));
  const [presenceError, setPresenceError] = useState<string | null>(initialPresenceError);
  const [loaded, setLoaded] = useState(initialPresence !== null);
  const [clock, setClock] = useState(() => initialPresence?.serverTime ?? 0);
  const serverOffset = useRef(initialPresence ? initialPresence.serverTime - Date.now() : 0);
  const revision = useRef(initialPresence?.revision ?? -1);
  const timers = useRef(new Map<string, ReturnType<typeof setTimeout>>());

  const applySnapshot = useCallback((snapshot: OfficeSnapshot) => {
    if (revision.current > snapshot.revision) return;
    revision.current = snapshot.revision;
    serverOffset.current = snapshot.serverTime - Date.now();
    setClock(snapshot.serverTime);
    setLoaded(true);
    setPresenceError(null);
    setKnown((current) => withSnapshot(current, snapshot));
  }, []);

  const refresh = useCallback(async () => {
    const result = await loadOfficeState();
    if (result.ok) applySnapshot(result.snapshot);
    else if (revision.current < 0) setPresenceError(result.error);
  }, [applySnapshot]);

  useEffect(() => {
    const pending = timers.current;
    return () => pending.forEach((timer) => clearTimeout(timer));
  }, []);

  useEffect(() => {
    const timer = setInterval(() => setClock(Date.now() + serverOffset.current), STALE_CHECK_MS);
    return () => clearInterval(timer);
  }, []);

  // Without a first snapshot it is asked for until it arrives.
  useEffect(() => {
    if (loaded) return;
    void refresh();
    const retry = setInterval(() => void refresh(), 10_000);
    return () => clearInterval(retry);
  }, [loaded, refresh]);

  const resyncRef = useRef(onResync);
  useEffect(() => {
    resyncRef.current = onResync;
  });
  const { connected } = useLiveSocket(origin, {
    onOpen: async () => {
      resyncRef.current?.();
      await refresh();
    },
    // Without a socket the room still follows: every reconnect attempt reloads it (ADR 0045, R5).
    onReconnect: async () => {
      resyncRef.current?.();
      await refresh();
    },
    onOffice: applySnapshot,
    onDelta: (delta) => onDeltaRef.current?.(delta),
    onEvent: (event) => {
      onAnyEventRef.current?.(event);
      if (event.type === "organization_updated" && event.data?.scope === "instance") {
        void refresh();
        router.refresh();
        return;
      }
      const agentId = event.agentId;
      if (!agentId) return;
      const activity = activityOf(event.type, event.data?.phase);
      const bubble = bubbleOf(event.type, event.data ?? {});
      if (activity === null && bubble === undefined) return;
      setKnown((current) => {
        const before = current[agentId];
        if (!before || before.eventId > event.id) return current;
        const changed = activity !== null && activity !== before.activity;
        return {
          ...current,
          [agentId]: { activity: activity ?? before.activity, since: changed ? event.ts : before.since, seenAt: activity === null ? before.seenAt : event.ts, eventId: activity === null ? before.eventId : event.id, bubble: bubble ?? before.bubble },
        };
      });
      // Finished agents keep their last words for a moment, then fall quiet.
      clearTimeout(timers.current.get(agentId));
      if (event.type === "message" || event.type === "stopped") {
        timers.current.set(
          agentId,
          setTimeout(() => setKnown((current) => (current[agentId] ? { ...current, [agentId]: { ...current[agentId], bubble: "" } } : current)), BUBBLE_MS),
        );
      }
    },
  });

  const states = useMemo(
    () =>
      Object.fromEntries(
        Object.entries(known).map(([id, { activity, since, seenAt, bubble }]) => {
          const current = clock ? currentActivity(activity, seenAt, clock) : activity;
          return [id, { activity: current, since: current === activity ? since : 0, bubble } satisfies AgentLiveState];
        }),
      ),
    [known, clock],
  );
  return { states, connected, loaded, presenceError };
}
