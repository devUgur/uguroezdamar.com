"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { refreshOfficeBoard } from "../../actions";
import type { AgentEvent, OfficeBoard, OfficeRoom, OfficeScope } from "../../types";
import { countByStatus, tasksInScope } from "../board/board";
import { currentTickets } from "../board/tickets";
import { needsOwner } from "../inspector/needsOwner";
import { useOfficeSimulation } from "../world/useOfficeSimulation";
import { useOfficeLive } from "./useOfficeLive";

/** Live events after which the board data is stale. */
const WORK_EVENT = /^(task_|approval_|policy_|workflow_|agent_handoff$|local_implementation$|project_policy_changed$|message$|stopped$|error$)/;

/**
 * Everything the office shows, live: what the agents do, the simulation that moves them, and the work of the scope.
 * Room and board are loaded once by the page; events refresh the board in the background.
 */
export function useOfficeData(room: OfficeRoom, initialBoard: OfficeBoard, liveOrigin: string | null, scope: OfficeScope) {
  const { agents } = room;
  const [board, setBoard] = useState(initialBoard);
  const [decided, setDecided] = useState<ReadonlySet<string>>(new Set());
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const handOff = useRef<(from: string, to: string) => void>(undefined);

  const reload = useCallback(() => {
    refreshOfficeBoard().then(setBoard, (error: unknown) => console.error("office board refresh failed", error));
  }, []);
  const onLiveEvent = useCallback(
    (event: AgentEvent) => {
      if (event.type === "agent_handoff" && typeof event.data?.from === "string" && typeof event.data.to === "string") handOff.current?.(event.data.from, event.data.to);
      if (!WORK_EVENT.test(event.type)) return;
      clearTimeout(timer.current);
      timer.current = setTimeout(reload, 1_200);
    },
    [reload],
  );
  useEffect(() => () => clearTimeout(timer.current), []);

  const live = useOfficeLive(agents, liveOrigin, room.presence, room.presenceError, onLiveEvent);
  const { simulation, team } = useOfficeSimulation(agents, live.states);
  useEffect(() => {
    handOff.current = (from, to) => simulation.handOff(from, to);
  }, [simulation]);

  // A decided approval leaves at once, not only with the next refresh.
  const current = useMemo(() => ({ ...board, approvals: board.approvals.filter((approval) => !decided.has(approval.id)) }), [board, decided]);
  const tasks = useMemo(() => tasksInScope(current.tasks, scope), [current.tasks, scope]);
  const counts = useMemo(() => countByStatus(tasks), [tasks]);
  const waiting = useMemo(() => needsOwner(current, scope), [current, scope]);
  const tickets = useMemo(() => currentTickets(current), [current]);
  const approvals = useMemo(() => current.approvals.filter((approval) => !scope || !approval.projectId || approval.projectId === scope), [current.approvals, scope]);
  const decide = useCallback((id: string) => setDecided((ids) => new Set(ids).add(id)), []);

  return { board: current, tasks, counts, waiting, tickets, approvals, simulation, team, live, reload, decide };
}
