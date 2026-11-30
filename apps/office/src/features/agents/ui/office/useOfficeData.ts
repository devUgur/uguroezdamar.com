"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { refreshOfficeBoard } from "../../actions";
import type { AgentEvent, OfficeBoard, OfficeRoom, OfficeScope } from "../../types";
import { countByStatus, tasksInScope } from "../board/board";
import { currentTickets } from "../board/tickets";
import { needsOwner } from "../inspector/needsOwner";
import { useOfficeSimulation } from "../world/useOfficeSimulation";
import { absentFrom, peopleOf, personOf, signsOf, statesOf } from "./seats";
import { useOfficeLive } from "./useOfficeLive";

/** Live events after which the board data is stale. */
const WORK_EVENT = /^(task_|approval_|policy_|workflow_|node_|agent_handoff$|local_implementation$|project_policy_changed$|message$|stopped$|error$)/;

/**
 * Everything the office shows, live: what the agents do, the simulation that moves them, and the work of the scope.
 * Room and board are loaded once by the page; events refresh the board in the background.
 */
export function useOfficeData(
  room: OfficeRoom,
  initialBoard: OfficeBoard,
  liveOrigin: string | null,
  scope: OfficeScope,
  /** Every live event, e.g. for the speech bubbles. */
  onEvent?: (event: AgentEvent) => void,
) {
  const { agents } = room;
  const [board, setBoard] = useState(initialBoard);
  const [decided, setDecided] = useState<ReadonlySet<string>>(new Set());
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const forward = useRef(onEvent);
  forward.current = onEvent;
  const handOff = useRef<(from: string, to: string) => void>(undefined);

  const reload = useCallback(() => {
    refreshOfficeBoard().then(setBoard, (error: unknown) => console.error("office board refresh failed", error));
  }, []);
  const onLiveEvent = useCallback(
    (event: AgentEvent) => {
      forward.current?.(event);
      if (event.type === "agent_handoff" && typeof event.data?.from === "string" && typeof event.data.to === "string") handOff.current?.(event.data.from, event.data.to);
      if (!WORK_EVENT.test(event.type)) return;
      clearTimeout(timer.current);
      timer.current = setTimeout(reload, 1_200);
    },
    [reload],
  );
  useEffect(() => () => clearTimeout(timer.current), []);

  const live = useOfficeLive(agents, liveOrigin, room.presence, room.presenceError, onLiveEvent);
  const { seats } = board;
  const people = useMemo(() => peopleOf(agents, seats), [agents, seats]);
  const states = useMemo(() => statesOf(live.states, seats), [live.states, seats]);
  const absent = useMemo(() => absentFrom(seats), [seats]);
  const { simulation, team } = useOfficeSimulation(people, states, absent);
  useEffect(() => {
    handOff.current = (from, to) => simulation.handOff(personOf(seats, from), personOf(seats, to));
  }, [simulation, seats]);

  // A decided approval leaves at once, not only with the next refresh.
  const current = useMemo(() => ({ ...board, approvals: board.approvals.filter((approval) => !decided.has(approval.id)) }), [board, decided]);
  const tasks = useMemo(() => tasksInScope(current.tasks, scope), [current.tasks, scope]);
  const counts = useMemo(() => countByStatus(tasks), [tasks]);
  const waiting = useMemo(() => needsOwner(current, scope), [current, scope]);
  const tickets = useMemo(() => {
    const known = currentTickets(current);
    for (const seat of seats) if (seat.jobs[0]) known[seat.occupant.id] = { id: seat.jobs[0].taskId, title: seat.jobs[0].title, projectId: seat.jobs[0].projectId };
    return known;
  }, [current, seats]);
  // Written anew only when a sign says something else: each one is a picture.
  const signKey = JSON.stringify(signsOf(seats, (id) => room.projects.find((project) => project.id === id)?.name ?? id));
  const signs = useMemo(() => JSON.parse(signKey) as ReturnType<typeof signsOf>, [signKey]);
  const approvals = useMemo(() => current.approvals.filter((approval) => !scope || !approval.projectId || approval.projectId === scope), [current.approvals, scope]);
  const decide = useCallback((id: string) => setDecided((ids) => new Set(ids).add(id)), []);

  return { board: current, tasks, counts, waiting, tickets, approvals, people, states, absent, signs, simulation, team, live, reload, decide };
}
