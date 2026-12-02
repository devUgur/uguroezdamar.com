import { memo } from "react";
import { cn } from "@ugur/core";
import { ArrowRightIcon, TriangleAlertIcon, WrenchIcon } from "lucide-react";
import type { AgentSummary } from "../../types";
import { ProjectDot } from "../projects/marks";
import { OWNER, type BubbleTone, type ShownBubble } from "./bubbles";

/** Written out, so Tailwind finds the classes. */
const TONE: Record<BubbleTone, string> = {
  speech: "border-border bg-card text-card-foreground",
  tool: "border-border bg-muted text-muted-foreground",
  order: "border-primary bg-primary text-primary-foreground",
  alert: "border-destructive bg-card text-card-foreground",
};

/** The room beneath a line, by the rows it stands above the next one: one row is one line. */
const ROOM = ["h-0", "h-7", "h-14", "h-21", "h-28", "h-35", "h-42"];

/** The higher up, the older and the quieter. */
const AGE = ["", "", "opacity-90", "opacity-80", "opacity-65", "opacity-50"];

/** The name of whoever is spoken to: an agent, the developer of a seat by his role, or Ugur. */
function nameOf(to: string, names: Readonly<Record<string, string>>): string {
  return to === OWNER ? "dich" : (names[to] ?? names[to.split("@")[0] ?? to] ?? to);
}

/** One line of the chat: who, to whom where it is said to somebody, and the words. All of them look alike. */
function Line({ bubble, speaker, names }: { bubble: ShownBubble; speaker: AgentSummary; names: Readonly<Record<string, string>> }) {
  const order = bubble.tone === "order";
  const to = order ? speaker.name : bubble.to ? nameOf(bubble.to, names) : null;
  return (
    <p className={cn("line-clamp-2 break-words", bubble.tone === "tool" && "font-mono")}>
      {bubble.projectId ? <ProjectDot id={bubble.projectId} className="mr-1.5 inline-block size-1.5 align-middle" /> : null}
      {bubble.tone === "tool" ? <WrenchIcon className="mr-1 inline size-3 align-text-bottom" /> : null}
      {bubble.tone === "alert" ? <TriangleAlertIcon className="mr-1 inline size-3 align-text-bottom text-destructive" /> : null}
      <span className="font-semibold">{order ? "Du" : speaker.name}</span>
      {to ? (
        <>
          <ArrowRightIcon className="mx-1 inline size-3 align-text-bottom opacity-70" aria-label="an" />
          <span className={cn("font-semibold", bubble.to === OWNER && "text-primary")}>{to}</span>
        </>
      ) : null}
      <span className="font-semibold">: </span>
      {bubble.text}
      {bubble.writing ? <span className="ml-0.5 inline-block h-2.5 w-1 translate-y-0.5 bg-current motion-safe:animate-pulse" /> : null}
    </p>
  );
}

interface SpeechBubblesProps {
  bubbles: readonly ShownBubble[];
  speaker: AgentSummary;
  /** Names by person and agent, for whoever is spoken to. */
  names: Readonly<Record<string, string>>;
}

/**
 * The lines over one head like the chat of a hotel game: slim, wide and all alike, two lines of text at most. The
 * newest opens just over the head and pushes the others up a row; with nothing new they move up row by row by
 * themselves (the room beneath each grows) and fade at the top.
 */
export const SpeechBubbles = memo(function SpeechBubbles({ bubbles, speaker, names }: SpeechBubblesProps) {
  if (!bubbles.length) return null;
  return (
    <div className="flex flex-col items-center">
      {bubbles.map((bubble, index) => {
        const row = bubble.row ?? 0;
        // How far it stands above the next line; the room under the newest is its way up from the head.
        const room = Math.max(0, row - (bubbles[index + 1]?.row ?? -1) - 1);
        return (
          <div
            key={bubble.id}
            className={cn(
              "grid justify-items-center",
              !bubble.settled && !bubble.sticky && "animate-bubble-in motion-reduce:animate-none",
              bubble.leaving && "animate-bubble-out motion-reduce:animate-none",
            )}
          >
            <div className="min-h-0 overflow-hidden">
              <div className="flex justify-center px-1 pb-1">
                <div
                  className={cn(
                    "w-max max-w-md rounded-lg border px-2.5 py-1 text-left text-[0.6875rem] leading-snug whitespace-normal shadow-sm transition-opacity duration-700",
                    AGE[Math.min(row, AGE.length - 1)],
                    TONE[bubble.tone],
                  )}
                >
                  <Line bubble={bubble} speaker={speaker} names={names} />
                </div>
              </div>
              <div className={cn("transition-[height] duration-700 ease-out motion-reduce:transition-none", ROOM[Math.min(room, ROOM.length - 1)])} />
            </div>
          </div>
        );
      })}
    </div>
  );
});
