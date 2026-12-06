"use client";

import { useCallback, useMemo, type RefObject } from "react";
import type { AgentSummary, Seat } from "../../types";
import type { Ticket } from "../board/tickets";
import type { AgentAction, PersonFacts } from "../hud/AgentActions";
import type { AgentTab, Selection } from "../inspector/selection";
import type { CameraApi } from "../world/CameraRig";
import type { OfficeSimulation } from "../../world/simulation";
import type { WaitReason } from "../../../../lib/wait";
import type { AgentLiveState } from "./agentState";
import { agentIdOf, seatOf } from "./seats";

interface OfficeActionsInput {
  people: AgentSummary[];
  states: Record<string, AgentLiveState>;
  seats: Seat[];
  absent: readonly string[];
  tickets: Readonly<Record<string, Ticket>>;
  /** Why whoever is free has no work, by person (reasons.ts). */
  reasons: Readonly<Record<string, WaitReason>>;
  selectedId: string | null;
  simulation: OfficeSimulation;
  camera: RefObject<CameraApi | null>;
  /** Choosing somebody also moves the camera to them (Settings → Darstellung); "Hinsehen und folgen" always does. */
  follow: boolean;
  /** Selects without opening anything. */
  select: (selection: Selection | null) => void;
  /** Selects and shows it in the inspector. */
  show: (selection: Selection | null, tab?: AgentTab) => void;
  /** The board with the tickets of one agent. */
  showTickets: (agentId: string) => void;
}

/** Everything one can do with the people of the office, the same from the world, the team menu and the inspector. */
export function useOfficeActions({ people, states, seats, absent, tickets, reasons, selectedId, simulation, camera, follow, select, show, showTickets }: OfficeActionsInput) {
  const team = useMemo(
    () =>
      people.map((person): PersonFacts => ({
        person,
        activity: states[person.id]?.activity ?? "idle",
        reason: (states[person.id]?.activity ?? "idle") === "idle" && !absent.includes(person.id) ? (reasons[person.id] ?? null) : null,
        absent: absent.includes(person.id),
        ticket: tickets[person.id] ?? null,
        seat: seatOf(seats, person.id),
        selected: person.id === selectedId,
      })),
    [people, states, absent, tickets, seats, reasons, selectedId],
  );

  /** The camera goes to somebody and stays with them; nobody sits at an offline seat, so it goes to the empty desk. */
  const look = useCallback(
    (id: string) => {
      const seat = seatOf(seats, id);
      const desk = seat?.status === "offline" ? simulation.plan.desks.get(id) : null;
      if (desk) camera.current?.flyTo(desk);
      else camera.current?.face(id);
    },
    [seats, simulation, camera],
  );

  /** Somebody is chosen: the inspector shows them if it is open, and the camera goes there unless that is switched off. */
  const pick = useCallback(
    (id: string) => {
      const seat = seatOf(seats, id);
      select(seat ? { kind: "seat", id: seat.id } : { kind: "agent", id });
      if (follow) look(id);
    },
    [seats, select, follow, look],
  );

  const act = useCallback(
    (id: string, action: AgentAction) => {
      const agentId = agentIdOf(seats, id);
      switch (action.kind) {
        case "face":
          pick(id);
          // Asked for in so many words: the camera goes there also when following a selection is switched off.
          if (!follow) look(id);
          return;
        case "open": {
          // A developer stays at his seat for everything but the profile of the role behind all developers.
          const seat = action.tab === "profile" ? null : seatOf(seats, id);
          return show(seat ? { kind: "seat", id: seat.id } : { kind: "agent", id: agentId }, action.tab);
        }
        case "seat": {
          const seat = seatOf(seats, id);
          return seat ? show({ kind: "seat", id: seat.id }, "work") : undefined;
        }
        case "task":
          return show({ kind: "task", id: action.id });
        case "tickets":
          return showTickets(agentId);
        case "new-task":
          return show({ kind: "new-task" });
        case "work":
          return show({ kind: "send-work" });
        case "release":
          return select(null);
      }
    },
    [seats, pick, look, follow, show, showTickets, select],
  );

  return { team, pick, act };
}
