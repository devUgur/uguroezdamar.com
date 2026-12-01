"use client";

import { memo } from "react";
import { ShieldAlertIcon } from "lucide-react";
import { Button } from "@ugur/ui";
import type { AgentSummary, Approval } from "../../types";
import { AgentAvatar } from "../hud/AgentAvatar";

interface ApprovalStripProps {
  /** Open approvals by the person who asked. */
  asks: Readonly<Record<string, readonly Approval[]>>;
  people: AgentSummary[];
  /** Who is selected comes first. */
  selectedId: string | null;
  onOpen: () => void;
}

/** Somebody cannot go on without Ugur: who, with what, and the way to decide. Nothing while nobody waits. */
export const ApprovalStrip = memo(function ApprovalStrip({ asks, people, selectedId, onOpen }: ApprovalStripProps) {
  const person = people.find(({ id }) => id === selectedId && asks[id]?.length) ?? people.find(({ id }) => asks[id]?.length);
  const first = person ? asks[person.id]?.[0] : undefined;
  if (!person || !first) return null;
  const more = Object.values(asks).reduce((sum, list) => sum + list.length, 0) - 1;
  return (
    <section aria-label="Freigabe nötig" className="pointer-events-auto flex items-center gap-2.5 rounded-2xl border border-destructive bg-background/95 py-1.5 pr-1.5 pl-2.5 shadow-lg backdrop-blur-sm">
      <AgentAvatar agent={person} activity="waiting" size="sm" />
      <p className="grid min-w-0 flex-1 text-xs leading-tight">
        <span className="flex items-center gap-1.5 font-medium text-destructive">
          <ShieldAlertIcon aria-hidden className="size-3.5 shrink-0" />
          <span className="truncate">{person.name} wartet auf deine Freigabe{more ? ` · ${more} weitere` : ""}</span>
        </span>
        <span className="truncate text-muted-foreground">{first.summary ?? first.action}</span>
      </p>
      <Button type="button" size="sm" onClick={onOpen}>
        Ansehen
      </Button>
    </section>
  );
});
