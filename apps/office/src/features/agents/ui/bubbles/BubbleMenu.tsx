"use client";

import { MessageCircleIcon } from "lucide-react";
import { DropdownMenuCheckboxItem, DropdownMenuLabel, DropdownMenuPortal, DropdownMenuSeparator, DropdownMenuSub, DropdownMenuSubContent, DropdownMenuSubTrigger } from "@ugur/ui";
import type { AgentSummary } from "../../types";
import type { StagePrefs } from "../hud/stagePrefs";
import { BUBBLE_KIND_LABEL, BUBBLE_KINDS, type BubbleKind } from "./bubbles";

interface BubbleMenuProps {
  prefs: StagePrefs;
  /** The team: the developer is one agent, whichever seat speaks for him. */
  agents: AgentSummary[];
  onChange: (change: Partial<StagePrefs>) => void;
}

function toggle<T>(list: readonly T[], value: T, on: boolean): T[] {
  return on ? [...list.filter((entry) => entry !== value), value] : list.filter((entry) => entry !== value);
}

/** Keeps the menu open: filters are seldom set with one click. */
const stayOpen = (event: Event) => event.preventDefault();

/** Speech bubbles in the view menu: on or off, which kinds of events, and from whom. */
export function BubbleMenu({ prefs, agents, onChange }: BubbleMenuProps) {
  const off = !prefs.bubbles;
  return (
    <DropdownMenuSub>
      <DropdownMenuSubTrigger>
        <MessageCircleIcon />
        Sprechblasen
      </DropdownMenuSubTrigger>
      <DropdownMenuPortal>
        <DropdownMenuSubContent className="max-h-[min(32rem,var(--radix-dropdown-menu-content-available-height))] w-60 overflow-y-auto">
          <DropdownMenuCheckboxItem checked={prefs.bubbles} onSelect={stayOpen} onCheckedChange={(bubbles) => onChange({ bubbles })}>
            Sprechblasen zeigen
          </DropdownMenuCheckboxItem>
          <DropdownMenuSeparator />
          <DropdownMenuLabel className="text-xs font-normal text-muted-foreground">Was</DropdownMenuLabel>
          {BUBBLE_KINDS.map((kind: BubbleKind) => (
            <DropdownMenuCheckboxItem
              key={kind}
              disabled={off}
              checked={prefs.bubbleKinds.includes(kind)}
              onSelect={stayOpen}
              onCheckedChange={(on) => onChange({ bubbleKinds: BUBBLE_KINDS.filter((entry) => (entry === kind ? on : prefs.bubbleKinds.includes(entry))) })}
            >
              {BUBBLE_KIND_LABEL[kind]}
            </DropdownMenuCheckboxItem>
          ))}
          <DropdownMenuSeparator />
          <DropdownMenuLabel className="text-xs font-normal text-muted-foreground">Von wem</DropdownMenuLabel>
          <DropdownMenuCheckboxItem disabled={off} checked={prefs.bubbleOnlySelected} onSelect={stayOpen} onCheckedChange={(bubbleOnlySelected) => onChange({ bubbleOnlySelected })}>
            Nur wer ausgewählt ist
          </DropdownMenuCheckboxItem>
          {agents.map((agent) => (
            <DropdownMenuCheckboxItem
              key={agent.id}
              disabled={off}
              checked={!prefs.bubbleMuted.includes(agent.id)}
              onSelect={stayOpen}
              onCheckedChange={(on) => onChange({ bubbleMuted: toggle(prefs.bubbleMuted, agent.id, !on) })}
            >
              <span className="truncate">{agent.name}</span>
            </DropdownMenuCheckboxItem>
          ))}
        </DropdownMenuSubContent>
      </DropdownMenuPortal>
    </DropdownMenuSub>
  );
}
