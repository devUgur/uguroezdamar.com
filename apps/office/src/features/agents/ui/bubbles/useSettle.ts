"use client";

import { useEffect, useRef } from "react";
import type { AgentLiveState } from "../office/agentState";

/**
 * Whoever stops working (idle, waiting, an error) has the lines of what it was doing taken away (`rest`): a figure in the
 * lounge does not go on saying "liest index.html". Only the change counts, so a person whose state never said "working"
 * keeps what it shows.
 */
export function useSettle(states: Readonly<Record<string, AgentLiveState>>, rest: (person: string) => void) {
  const before = useRef<Readonly<Record<string, AgentLiveState>>>(states);
  useEffect(() => {
    for (const [person, state] of Object.entries(states)) if (state.activity !== "working" && before.current[person]?.activity === "working") rest(person);
    before.current = states;
  }, [states, rest]);
}
