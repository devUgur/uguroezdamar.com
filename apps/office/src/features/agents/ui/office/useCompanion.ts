"use client";

import { useState } from "react";
import type { Seat } from "../../types";
import type { Selection } from "../inspector/selection";
import { agentIdOf, personOf } from "./seats";

/**
 * Whom the camera is with. A person stays chosen while one reads something about them (their conversation, their
 * ticket); only without any selection nobody is.
 */
export function useCompanion(selection: Selection | null, seats: Seat[]): string | null {
  const [kept, setKept] = useState<string | null>(null);
  const own = (() => {
    if (selection?.kind === "seat") return seats.find((seat) => seat.id === selection.id)?.occupant.id ?? null;
    if (selection?.kind !== "agent") return null;
    // Several developers stand for the one agent: whoever was chosen before stays.
    return kept && agentIdOf(seats, kept) === selection.id ? kept : personOf(seats, selection.id);
  })();
  const next = selection ? (own ?? kept) : null;
  if (next !== kept) setKept(next);
  return next;
}
