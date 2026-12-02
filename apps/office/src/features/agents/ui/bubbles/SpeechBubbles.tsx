import { memo } from "react";
import { cn } from "@ugur/core";
import { ArrowRightIcon, MessageSquareQuoteIcon, TriangleAlertIcon, WrenchIcon } from "lucide-react";
import type { AgentSummary } from "../../types";
import { AgentAvatar } from "../hud/AgentAvatar";
import { ProjectName } from "../projects/marks";
import { OWNER, type BubbleTone, type ShownBubble } from "./bubbles";

/** Written out, so Tailwind finds the classes. */
const TONE: Record<BubbleTone, string> = {
  speech: "border-border bg-card text-card-foreground after:border-border after:bg-card",
  tool: "border-border bg-muted text-muted-foreground after:border-border after:bg-muted",
  order: "border-primary bg-primary text-primary-foreground after:border-primary after:bg-primary",
  alert: "border-destructive bg-card text-card-foreground after:border-destructive after:bg-card",
};

/** The further up, the older and the quieter. */
const AGE = ["", "opacity-90", "opacity-80", "opacity-65", "opacity-50"];

function ToneIcon({ tone }: { tone: BubbleTone }) {
  if (tone === "tool") return <WrenchIcon className="mt-0.5 size-3 shrink-0" />;
  if (tone === "alert") return <TriangleAlertIcon className="mt-0.5 size-3 shrink-0 text-destructive" />;
  if (tone === "order") return <MessageSquareQuoteIcon className="mt-0.5 size-3 shrink-0" />;
  return null;
}

/** The name of whoever is spoken to: an agent, the developer of a seat by his role, or Ugur. */
function nameOf(to: string, names: Readonly<Record<string, string>>): string {
  return to === OWNER ? "dich" : (names[to] ?? names[to.split("@")[0] ?? to] ?? to);
}

/** What is said or done; a text being written ends in a cursor. */
function Words({ bubble }: { bubble: ShownBubble }) {
  return (
    <p className={cn("flex items-start gap-1.5", bubble.tone === "tool" && "font-mono")}>
      <ToneIcon tone={bubble.tone} />
      <span className="min-w-0 break-words">
        {bubble.text}
        {bubble.writing ? <span className="ml-0.5 inline-block h-3 w-1 translate-y-0.5 bg-current motion-safe:animate-pulse" /> : null}
      </span>
    </p>
  );
}

/** Who speaks to whom, and about which repository. */
function Heading({ bubble, speaker, names }: { bubble: ShownBubble; speaker: AgentSummary; names: Readonly<Record<string, string>> }) {
  const from = bubble.tone === "order" ? "Du" : speaker.name;
  const to = bubble.tone === "order" ? speaker.name : bubble.to ? nameOf(bubble.to, names) : null;
  return (
    <p className="flex min-w-0 items-center gap-1">
      <span className="shrink-0 font-semibold">{from}</span>
      {to ? (
        <>
          <ArrowRightIcon className="size-3 shrink-0 opacity-70" aria-label="an" />
          <span className={cn("shrink-0 font-semibold", bubble.to === OWNER && "text-primary")}>{to}</span>
        </>
      ) : null}
      {bubble.projectId ? <ProjectName id={bubble.projectId} className="ml-1 text-[0.6875rem] opacity-80" /> : null}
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
 * The bubbles over one head like the chat of a hotel game: the newest just above the head, each new one opening beneath
 * the others and pushing them up, the oldest leaving at the top. The newest shows the face and has a tail; every bubble
 * that is said to somebody names them.
 */
export const SpeechBubbles = memo(function SpeechBubbles({ bubbles, speaker, names }: SpeechBubblesProps) {
  if (!bubbles.length) return null;
  return (
    <div className="flex flex-col items-center pb-1">
      {bubbles.map((bubble, index) => {
        const age = bubbles.length - 1 - index;
        const newest = age === 0;
        const headed = newest || Boolean(bubble.to);
        return (
          <div
            key={bubble.id}
            className={cn(
              "grid",
              !bubble.settled && !bubble.sticky && "animate-bubble-in motion-reduce:animate-none",
              bubble.leaving && "animate-bubble-out motion-reduce:animate-none",
            )}
          >
            {/* The room around the bubble belongs to it, so that tail and shadow open with it. */}
            <div className="min-h-0 overflow-hidden px-2 pt-0.5 pb-2">
              <div
                className={cn(
                  "relative flex items-start gap-2.5 rounded-2xl border text-left text-xs leading-snug whitespace-normal transition-opacity duration-500",
                  newest ? "max-w-80 min-w-44 px-3 py-2 shadow-md" : "max-w-72 px-2.5 py-1.5 shadow-sm",
                  AGE[Math.min(age, AGE.length - 1)],
                  TONE[bubble.tone],
                  newest && "after:absolute after:-bottom-1.5 after:left-1/2 after:size-3 after:-translate-x-1/2 after:rotate-45 after:border-r after:border-b",
                )}
              >
                {newest ? <AgentAvatar agent={speaker} className="mt-0.5" /> : null}
                <div className="grid min-w-0 flex-1 gap-0.5">
                  {headed ? <Heading bubble={bubble} speaker={speaker} names={names} /> : null}
                  <Words bubble={bubble} />
                </div>
              </div>
            </div>
          </div>
        );
      })}
    </div>
  );
});
