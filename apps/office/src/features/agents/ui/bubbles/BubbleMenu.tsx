"use client";

import { MessageCircleIcon } from "lucide-react";
import { DropdownMenuCheckboxItem, DropdownMenuLabel, DropdownMenuPortal, DropdownMenuRadioGroup, DropdownMenuRadioItem, DropdownMenuSeparator, DropdownMenuSub, DropdownMenuSubContent, DropdownMenuSubTrigger } from "@ugur/ui";
import type { AgentSummary } from "../../types";
import { speakersOf, withSpeakers, type BubbleDensity, type Speakers, type StagePrefs } from "../hud/stagePrefs";
import { BUBBLE_KIND_LABEL, BUBBLE_KINDS, type BubbleKind } from "./bubbles";

interface BubbleMenuProps {
  prefs: StagePrefs;
  /** Everybody in the office, every developer at his seat. */
  agents: AgentSummary[];
  onChange: (change: Partial<StagePrefs>) => void;
}

const SPEAKERS: { value: Speakers; label: string }[] = [
  { value: "all", label: "Alle" },
  { value: "selected", label: "Nur wer ausgewählt ist" },
  { value: "none", label: "Keine" },
];

const DENSITIES: { value: BubbleDensity; label: string }[] = [
  { value: "compact", label: "Kompakt: nur das Neueste, kurz" },
  { value: "chat", label: "Verlauf: alles, wie ein Chat" },
];

function toggle<T>(list: readonly T[], value: T, on: boolean): T[] {
  return on ? [...list.filter((entry) => entry !== value), value] : list.filter((entry) => entry !== value);
}

/** Keeps the menu open: filters are seldom set with one click. */
const stayOpen = (event: Event) => event.preventDefault();

/** Speech bubbles and stream in the view menu: from whom, how much, and which kinds of events. */
export function BubbleMenu({ prefs, agents, onChange }: BubbleMenuProps) {
  const speakers = speakersOf(prefs);
  const off = speakers === "none";
  return (
    <DropdownMenuSub>
      <DropdownMenuSubTrigger>
        <MessageCircleIcon />
        Sprechblasen & Stream
      </DropdownMenuSubTrigger>
      <DropdownMenuPortal>
        <DropdownMenuSubContent className="max-h-[min(36rem,var(--radix-dropdown-menu-content-available-height))] w-72 overflow-y-auto">
          <DropdownMenuLabel className="text-xs font-normal text-muted-foreground">Sprechblasen</DropdownMenuLabel>
          <DropdownMenuRadioGroup value={speakers} onValueChange={(next) => onChange(withSpeakers(next as Speakers))}>
            {SPEAKERS.map(({ value, label }) => (
              <DropdownMenuRadioItem key={value} value={value} onSelect={stayOpen}>
                {label}
              </DropdownMenuRadioItem>
            ))}
          </DropdownMenuRadioGroup>
          <DropdownMenuSeparator />
          <DropdownMenuLabel className="text-xs font-normal text-muted-foreground">Wie</DropdownMenuLabel>
          <DropdownMenuRadioGroup value={prefs.bubbleDensity} onValueChange={(next) => onChange({ bubbleDensity: next as BubbleDensity })}>
            {DENSITIES.map(({ value, label }) => (
              <DropdownMenuRadioItem key={value} value={value} disabled={off} onSelect={stayOpen}>
                {label}
              </DropdownMenuRadioItem>
            ))}
          </DropdownMenuRadioGroup>
          <DropdownMenuCheckboxItem disabled={off} checked={prefs.bubbleWriting} onSelect={stayOpen} onCheckedChange={(bubbleWriting) => onChange({ bubbleWriting })}>
            Schon beim Schreiben sprechen, Satz für Satz
          </DropdownMenuCheckboxItem>
          <DropdownMenuCheckboxItem disabled={off || prefs.bubbleDensity === "compact"} checked={prefs.bubbleLong} onSelect={stayOpen} onCheckedChange={(bubbleLong) => onChange({ bubbleLong })}>
            Lange Texte ganz zeigen (mehr Blasen)
          </DropdownMenuCheckboxItem>
          <DropdownMenuCheckboxItem checked={prefs.stream} onSelect={stayOpen} onCheckedChange={(stream) => onChange({ stream })}>
            Stream der Auswahl über dem Eingabefeld
          </DropdownMenuCheckboxItem>
          <DropdownMenuCheckboxItem checked={prefs.nowList} onSelect={stayOpen} onCheckedChange={(nowList) => onChange({ nowList })}>
            Liste „Gerade aktiv“: wer was gerade tut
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
