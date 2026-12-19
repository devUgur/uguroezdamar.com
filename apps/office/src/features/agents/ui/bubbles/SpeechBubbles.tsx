"use client";

import { memo } from "react";
import { cn } from "@ugur/core";
import { ArrowRightIcon, TriangleAlertIcon, UserRoundIcon, WrenchIcon } from "lucide-react";
import type { AgentSummary } from "../../types";
import { AgentAvatar } from "../hud/AgentAvatar";
import { ProjectDot } from "../projects/marks";
import type { Pace } from "../typing/reveal";
import { useReveal } from "../typing/useReveal";
import { BUBBLE_CPS, BUBBLE_QUICK_CPS, goalOf, OWNER, tail, writeMs, type BubbleGoal, type BubbleTone, type ShownBubble } from "./bubbles";

/** How a line is written: at the speed the beat waits for (bubbles.ts). */
const WRITE: Pace = { cps: BUBBLE_CPS };
const WRITE_QUICK: Pace = { cps: BUBBLE_QUICK_CPS };

/** Written out, so Tailwind finds the classes. Every line is solid: it is read over a moving world. */
const TONE: Record<BubbleTone, string> = {
  speech: "border-foreground/25 bg-card text-card-foreground",
  tool: "border-foreground/15 bg-muted text-foreground",
  order: "border-primary bg-primary text-primary-foreground",
  alert: "border-destructive bg-card text-card-foreground",
};

/** What a click on a bubble does, said where the pointer is. */
const GOAL_HINT: Record<BubbleGoal, string> = {
  approvals: "Klick: zur Freigabe",
  log: "Klick: Verlauf öffnen",
  thread: "Klick: Gespräch öffnen",
};

/** Compact: what is being said now, the end of a text, not its beginning. */
const COMPACT_CHARS = 100;

/** The name of whoever is spoken to: an agent, the developer of a seat by his role, or Ugur. */
function nameOf(to: string, names: Readonly<Record<string, string>>): string {
  return to === OWNER ? "dich" : (names[to] ?? names[to.split("@")[0] ?? to] ?? to);
}

/** Whose line it is: the face of the agent, or a mark for Ugur where the words are his. */
function Face({ bubble, speaker }: { bubble: ShownBubble; speaker: AgentSummary }) {
  if (bubble.tone !== "order") return <AgentAvatar agent={speaker} size="sm" />;
  return (
    <span className="inline-flex size-6 shrink-0 items-center justify-center rounded-full bg-primary-foreground text-primary">
      <UserRoundIcon className="size-3.5" aria-hidden />
    </span>
  );
}

/**
 * One line of the chat: who, to whom, and the words. All of them look alike. The words are written into it letter by
 * letter; the line has its full size from the start (what is not written yet takes its room unseen), so nothing around
 * it moves while it is written.
 */
function Line({ bubble, speaker, names, compact }: { bubble: ShownBubble; speaker: AgentSummary; names: Readonly<Record<string, string>>; compact: boolean }) {
  const order = bubble.tone === "order";
  const to = order ? speaker.name : bubble.to ? nameOf(bubble.to, names) : null;
  // A line that comes back into view (the figure was out of sight) was written long ago: it is simply there.
  const old = Date.now() - bubble.bornAt > writeMs(bubble.text.length, bubble.quick);
  const written = useReveal(bubble.text, bubble.sticky ? null : bubble.quick ? WRITE_QUICK : WRITE, { whole: old });
  return (
    <p className={cn("min-w-0 break-words", compact ? "line-clamp-2" : "line-clamp-4")}>
      {bubble.projectId ? <ProjectDot id={bubble.projectId} className="mr-1.5 inline-block size-1.5 align-middle" /> : null}
      {bubble.tone === "tool" ? <WrenchIcon className="mr-1 inline size-3 align-text-bottom" /> : null}
      {bubble.tone === "alert" ? <TriangleAlertIcon className="mr-1 inline size-3 align-text-bottom text-destructive" /> : null}
      <span className="font-bold">{order ? "Du" : speaker.name}</span>
      {to ? (
        <>
          <ArrowRightIcon className="mx-1 inline size-3 align-text-bottom" aria-label="an" />
          <span className={cn("font-bold", bubble.to === OWNER && "text-primary")}>{to}</span>
        </>
      ) : null}
      {/* What somebody does reads as a sentence ("Entwickler liest a.ts"), what they say after a colon. */}
      {bubble.tone === "tool" && !to ? " " : <span className="font-bold">: </span>}
      {compact ? (
        // Compact: the words as far as they are written, their end where a line is long; nothing waits unseen.
        <>
          <span>{tail(bubble.text.slice(0, written), COMPACT_CHARS)}</span>
          {written < bubble.text.length ? <span aria-hidden className="-mr-0.5 border-l-2 border-current motion-safe:animate-pulse" /> : null}
        </>
      ) : written < bubble.text.length ? (
        <>
          <span>{bubble.text.slice(0, written)}</span>
          {/* Where the writing is; it takes no room, so the words stand where they will stay. */}
          <span aria-hidden className="-mr-0.5 border-l-2 border-current motion-safe:animate-pulse" />
          <span className="invisible">{bubble.text.slice(written)}</span>
        </>
      ) : (
        bubble.text
      )}
    </p>
  );
}

interface SpeechBubblesProps {
  bubbles: readonly ShownBubble[];
  speaker: AgentSummary;
  /** Names by person and agent, for whoever is spoken to. */
  names: Readonly<Record<string, string>>;
  /** A click on a line: where it leads (`goalOf`). */
  onOpen?: (bubble: ShownBubble) => void;
  /** Only the newest few short lines, one under the other, without the rise to the top. */
  compact?: boolean;
}

/**
 * The lines over one head like the chat of a hotel game: wide, solid and all alike, with the face of who speaks and
 * four lines of text at most. The newest opens just over the head, its words are written into it, and it pushes the
 * others up a row; with nothing new they move up row by row by themselves (a step of room opens beneath), all the way
 * to the top of the window. They stay fully readable on the way.
 */
export const SpeechBubbles = memo(function SpeechBubbles({ bubbles, speaker, names, onOpen, compact = false }: SpeechBubblesProps) {
  if (!bubbles.length) return null;
  return (
    <div className="flex flex-col items-center">
      {bubbles.map((bubble, index) => {
        // How far it stands above the next line; the room under the newest is its way up from the head.
        const room = compact ? 0 : Math.max(0, (bubble.row ?? 0) - (bubbles[index + 1]?.row ?? -1) - 1);
        // Compact: the newest is read first; what came before fades a little.
        const older = compact && index < bubbles.length - 1 && !bubble.sticky;
        return (
          <div
            key={bubble.id}
            className={cn(
              "grid justify-items-center",
              !bubble.sticky && "animate-bubble-in motion-reduce:animate-none",
              bubble.leaving && "animate-bubble-out motion-reduce:animate-none",
              older && "opacity-70",
            )}
          >
            <div className="min-h-0 overflow-hidden">
              <div className={cn("flex justify-center px-2", compact ? "pt-0.5 pb-1" : "pt-0.5 pb-1.5")}>
                <div
                  title={onOpen ? GOAL_HINT[goalOf(bubble)] : undefined}
                  onClick={onOpen ? () => onOpen(bubble) : undefined}
                  className={cn(
                    "flex w-max items-start gap-2 rounded-xl border py-1 pr-3 pl-1 text-left text-xs leading-snug font-medium whitespace-normal shadow-md",
                    compact ? "max-w-sm" : "max-w-xl",
                    onOpen && "pointer-events-auto cursor-pointer transition-transform hover:-translate-y-px motion-reduce:transition-none",
                    TONE[bubble.tone],
                  )}
                >
                  <Face bubble={bubble} speaker={speaker} />
                  <Line bubble={bubble} speaker={speaker} names={names} compact={compact} />
                </div>
              </div>
              {/* One step of room per row it moved up alone; each opens once, in the beat. */}
              {Array.from({ length: room }, (_, step) => (
                <div key={step} data-step className="h-9 animate-bubble-step motion-reduce:animate-none" />
              ))}
            </div>
          </div>
        );
      })}
    </div>
  );
});
