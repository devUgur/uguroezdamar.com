"use client";

import { memo } from "react";
import { cn } from "@ugur/core";
import { ShieldAlertIcon, TriangleAlertIcon, XIcon } from "lucide-react";
import { Button } from "@ugur/ui";
import type { AgentSummary, Approval } from "../../types";
import type { BubbleGoal } from "../bubbles/bubbles";
import type { Doing } from "../bubbles/doing";
import { ACTIVITY_LABEL, type AgentLiveState } from "../office/agentState";
import { AgentAvatar } from "./AgentAvatar";

/** Where a click on a row leads. */
export interface NowTarget {
  personId: string;
  goal: BubbleGoal;
  threadId: string | null;
}

interface NowListProps {
  people: AgentSummary[];
  states: Readonly<Record<string, AgentLiveState>>;
  /** What everybody does at this moment (useDoing). */
  doing: Readonly<Record<string, Doing>>;
  /** Open approvals by the person who asked. */
  asks: Readonly<Record<string, readonly Approval[]>>;
  onOpen: (target: NowTarget) => void;
  onHide: () => void;
}

/** More rows would cover the world; the rest is counted. */
const ROWS = 6;

interface Row {
  person: AgentSummary;
  state: AgentLiveState["activity"];
  text: string;
  alert: boolean;
  target: NowTarget;
}

function rowOf(person: AgentSummary, state: AgentLiveState | undefined, doing: Doing | undefined, ask: Approval | undefined): Row | null {
  const activity = ask ? "waiting" : (state?.activity ?? "idle");
  if (activity === "idle") return null;
  if (ask) return { person, state: activity, text: `wartet auf deine Freigabe: ${ask.summary ?? ask.action}`, alert: true, target: { personId: person.id, goal: "approvals", threadId: null } };
  const text = doing?.text ?? ACTIVITY_LABEL[activity];
  return { person, state: activity, text, alert: activity === "error" || doing?.tone === "alert", target: { personId: person.id, goal: doing?.goal ?? "log", threadId: doing?.threadId ?? null } };
}

/**
 * Who works on what at this moment: one row per person, in the order of the team, each saying in a few words what
 * they do now. Rows change in place, nothing scrolls by. Only who works, waits or failed is listed; nothing while
 * everybody is free.
 */
export const NowList = memo(function NowList({ people, states, doing, asks, onOpen, onHide }: NowListProps) {
  const rows = people.map((person) => rowOf(person, states[person.id], doing[person.id], asks[person.id]?.[0])).filter((row): row is Row => row !== null);
  if (!rows.length) return null;
  const more = rows.length - ROWS;
  return (
    <section aria-label="Gerade aktiv" className="pointer-events-auto w-72 overflow-hidden rounded-2xl border border-border bg-background/95 shadow-lg">
      <header className="flex items-center gap-2 py-0.5 pr-0.5 pl-3 text-xs text-muted-foreground">
        <span className="flex-1 font-medium">Gerade aktiv · {rows.length}</span>
        <Button type="button" variant="ghost" size="icon-sm" aria-label="Liste ausblenden" title="Liste ausblenden (wieder unter Ansicht)" onClick={onHide}>
          <XIcon />
        </Button>
      </header>
      <ul className="grid pb-1">
        {rows.slice(0, ROWS).map(({ person, state, text, alert, target }) => (
          <li key={person.id}>
            <button
              type="button"
              onClick={() => onOpen(target)}
              title={text}
              className="flex w-full items-center gap-2 px-2 py-1 text-left text-xs leading-tight hover:bg-muted focus-visible:bg-muted focus-visible:outline-none"
            >
              <AgentAvatar agent={person} activity={state} size="sm" />
              <span className="grid min-w-0 flex-1">
                <span className="truncate font-medium">{person.name}</span>
                <span className={cn("flex min-w-0 items-center gap-1", alert ? "text-destructive" : "text-muted-foreground")}>
                  {target.goal === "approvals" ? <ShieldAlertIcon aria-hidden className="size-3 shrink-0" /> : alert ? <TriangleAlertIcon aria-hidden className="size-3 shrink-0" /> : null}
                  <span className="truncate">{text}</span>
                </span>
              </span>
            </button>
          </li>
        ))}
      </ul>
      {more > 0 ? <p className="border-t border-border px-3 py-1 text-xs text-muted-foreground">+{more} weitere</p> : null}
    </section>
  );
});
