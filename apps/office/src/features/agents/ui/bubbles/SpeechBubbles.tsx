import { memo } from "react";
import { cn } from "@ugur/core";
import { ArrowRightIcon, TriangleAlertIcon, UserRoundIcon, WrenchIcon } from "lucide-react";
import type { AgentSummary } from "../../types";
import { AgentAvatar } from "../hud/AgentAvatar";
import { ProjectDot } from "../projects/marks";
import { OWNER, type BubbleTone, type ShownBubble } from "./bubbles";

/** Written out, so Tailwind finds the classes. Every line is solid: it is read over a moving world. */
const TONE: Record<BubbleTone, string> = {
  speech: "border-foreground/25 bg-card text-card-foreground",
  tool: "border-foreground/15 bg-muted text-foreground",
  order: "border-primary bg-primary text-primary-foreground",
  alert: "border-destructive bg-card text-card-foreground",
};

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

/** One line of the chat: who, to whom, and the words. All of them look alike. */
function Line({ bubble, speaker, names }: { bubble: ShownBubble; speaker: AgentSummary; names: Readonly<Record<string, string>> }) {
  const order = bubble.tone === "order";
  const to = order ? speaker.name : bubble.to ? nameOf(bubble.to, names) : null;
  return (
    <p className={cn("line-clamp-2 min-w-0 break-words", bubble.tone === "tool" && "font-mono")}>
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
      <span className="font-bold">: </span>
      {bubble.text}
      {bubble.writing ? <span className="ml-0.5 inline-block h-3 w-1 translate-y-0.5 bg-current motion-safe:animate-pulse" /> : null}
    </p>
  );
}

interface SpeechBubblesProps {
  bubbles: readonly ShownBubble[];
  speaker: AgentSummary;
  /** Names by person and agent, for whoever is spoken to. */
  names: Readonly<Record<string, string>>;
  /** A double click on a line: the whole of what this person said and did is asked for. */
  onOpen?: (personId: string) => void;
}

/**
 * The lines over one head like the chat of a hotel game: wide, solid and all alike, with the face of who speaks and
 * two lines of text at most. The newest opens just over the head and pushes the others up a row; with nothing new they
 * move up row by row by themselves (a step of room opens beneath), all the way to the top of the window. They stay
 * fully readable on the way.
 */
export const SpeechBubbles = memo(function SpeechBubbles({ bubbles, speaker, names, onOpen }: SpeechBubblesProps) {
  if (!bubbles.length) return null;
  return (
    <div className="flex flex-col items-center">
      {bubbles.map((bubble, index) => {
        // How far it stands above the next line; the room under the newest is its way up from the head.
        const room = Math.max(0, (bubble.row ?? 0) - (bubbles[index + 1]?.row ?? -1) - 1);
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
              <div className="flex justify-center px-2 pt-0.5 pb-1.5">
                <div
                  title={onOpen ? "Doppelklick: Verlauf öffnen" : undefined}
                  onDoubleClick={onOpen ? () => onOpen(speaker.id) : undefined}
                  className={cn(
                    "flex w-max max-w-xl items-center gap-2 rounded-xl border py-1 pr-3 pl-1 text-left text-xs leading-snug font-medium whitespace-normal shadow-md",
                    onOpen && "pointer-events-auto cursor-pointer",
                    TONE[bubble.tone],
                  )}
                >
                  <Face bubble={bubble} speaker={speaker} />
                  <Line bubble={bubble} speaker={speaker} names={names} />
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
