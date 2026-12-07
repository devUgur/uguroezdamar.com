"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { refreshOfficeBoard } from "../../actions";
import type { AgentEvent, Approval, OfficeBoard, OfficeRoom, OfficeScope } from "../../types";
import { countByStatus, tasksInScope } from "../board/board";
import { handoffSpeaker } from "../bubbles/bubbles";
import { currentTickets } from "../board/tickets";
import { needsOwner } from "../inspector/needsOwner";
import type { Equipment } from "../../world/floorplan";
import { useOfficeSimulation } from "../world/useOfficeSimulation";
import type { LiveDelta } from "../live/useLiveSocket";
import { createFeed } from "../stream/feed";
import { activityOf } from "./agentState";
import { absentFrom, DEVELOPER, peopleOf, personOf, personOfThread, signsOf, speakerOf, statesOf, withApprovals, type ThreadActivity } from "./seats";
import { useOfficeLive } from "./useOfficeLive";

/** Live events after which the board data is stale. */
const WORK_EVENT = /^(task_|approval_|policy_|workflow_|node_|agent_handoff$|local_implementation$|project_policy_changed$|project_profile_changed$|project_key_changed$|project_goal_approved$|autopilot$|message$|stopped$|error$)/;

/**
 * Everything the office shows, live: what the agents do, the simulation that moves them, and the work of the scope.
 * Room and board are loaded once by the page; events refresh the board in the background.
 */
export function useOfficeData(
  room: OfficeRoom,
  initialBoard: OfficeBoard,
  liveOrigin: string | null,
  scope: OfficeScope,
  /** Every live event with the person it comes from, e.g. for the speech bubbles. */
  onEvent?: (event: AgentEvent, speaker: string | null) => void,
  /** Text somebody is writing at this moment. */
  onDelta?: (delta: LiveDelta, speaker: string) => void,
  /** How many services and repositories the rooms have to hold. */
  equipment?: Equipment,
) {
  const { agents } = room;
  const [board, setBoard] = useState(initialBoard);
  const [decided, setDecided] = useState<ReadonlySet<string>>(new Set());
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const forward = useRef(onEvent);
  forward.current = onEvent;
  const forwardDelta = useRef(onDelta);
  forwardDelta.current = onDelta;
  const [feed] = useState(createFeed);
  const seatsNow = useRef(initialBoard.seats);
  /** What the developer does in each conversation heard of since the office is open. */
  const [talks, setTalks] = useState<Record<string, ThreadActivity>>({});
  const handOff = useRef<(from: string, to: string) => void>(undefined);

  const reload = useCallback(() => {
    refreshOfficeBoard().then(setBoard, (error: unknown) => console.error("office board refresh failed", error));
  }, []);
  const onLiveEvent = useCallback(
    (event: AgentEvent) => {
      const speaker = speakerOf(seatsNow.current, event);
      // A handover is said by whoever hands over, not by the conversation it is recorded in.
      const giver = event.type === "agent_handoff" ? handoffSpeaker(event.data ?? {}) : null;
      forward.current?.(event, giver ? personOf(seatsNow.current, giver) : speaker);
      feed.event(event, speaker);
      const activity = event.agentId === DEVELOPER && event.threadId && speaker ? activityOf(event.type, event.data?.phase) : null;
      if (activity && event.threadId && speaker) {
        const { threadId, ts } = event;
        setTalks((current) => {
          const before = current[threadId];
          if (before?.activity === activity && before.person === speaker) return current;
          // The newest conversations are enough; an old one that is over says nothing.
          return Object.fromEntries([[threadId, { person: speaker, activity, since: ts }] as const, ...Object.entries(current).filter(([id]) => id !== threadId)].slice(0, 40));
        });
      }
      if (event.type === "agent_handoff" && typeof event.data?.from === "string" && typeof event.data.to === "string") handOff.current?.(event.data.from, event.data.to);
      if (!WORK_EVENT.test(event.type)) return;
      clearTimeout(timer.current);
      timer.current = setTimeout(reload, 1_200);
    },
    [reload, feed],
  );
  const onLiveDelta = useCallback(
    (delta: LiveDelta) => {
      if (!delta.agentId) return;
      const speaker = personOfThread(seatsNow.current, delta.agentId, delta.threadId, delta.seatId);
      forwardDelta.current?.(delta, speaker);
      feed.delta(delta, speaker);
    },
    [feed],
  );
  useEffect(() => () => clearTimeout(timer.current), []);

  const live = useOfficeLive(agents, liveOrigin, room.presence, room.presenceError, onLiveEvent, onLiveDelta, feed.resync);
  const { seats } = board;
  seatsNow.current = seats;
  const people = useMemo(() => peopleOf(agents, seats), [agents, seats]);
  /** Open approvals by the person who asked. */
  const asks = useMemo(() => {
    const byPerson: Record<string, Approval[]> = {};
    for (const approval of board.approvals) {
      if (decided.has(approval.id)) continue;
      (byPerson[personOfThread(seats, approval.agentId, approval.threadId ?? undefined)] ??= []).push(approval);
    }
    return byPerson;
  }, [board.approvals, decided, seats]);
  const states = useMemo(() => withApprovals(statesOf(live.states, seats, Object.values(talks)), Object.keys(asks)), [live.states, seats, talks, asks]);
  const absent = useMemo(() => absentFrom(seats), [seats]);
  const { simulation, team } = useOfficeSimulation(people, states, absent, equipment);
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

  return { board: current, tasks, counts, waiting, tickets, approvals, people, states, absent, signs, simulation, team, live, feed, asks, reload, decide };
}
