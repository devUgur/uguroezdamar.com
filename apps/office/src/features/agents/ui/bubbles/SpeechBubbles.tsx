import { memo } from "react";
import { cn } from "@ugur/core";
import { MessageSquareQuoteIcon, TriangleAlertIcon, WrenchIcon } from "lucide-react";
import type { AgentSummary } from "../../types";
import { AgentAvatar } from "../hud/AgentAvatar";
import { ProjectName } from "../projects/marks";
import { BUBBLE_CHARS, type BubbleTone, type ShownBubble } from "./bubbles";

/** Written out, so Tailwind finds the classes. */
const TONE: Record<BubbleTone, string> = {
  speech: "border-border bg-card text-card-foreground after:border-border after:bg-card",
  tool: "border-border bg-muted text-muted-foreground after:border-border after:bg-muted",
  order: "border-primary bg-primary text-primary-foreground after:border-primary after:bg-primary",
  alert: "border-destructive bg-card text-card-foreground after:border-destructive after:bg-card",
};

function ToneIcon({ tone }: { tone: BubbleTone }) {
  if (tone === "tool") return <WrenchIcon className="mt-0.5 size-3 shrink-0" />;
  if (tone === "alert") return <TriangleAlertIcon className="mt-0.5 size-3 shrink-0 text-destructive" />;
  if (tone === "order") return <MessageSquareQuoteIcon className="mt-0.5 size-3 shrink-0" />;
  return null;
}

/** What is said or done; a text being written ends in a cursor. */
function Words({ bubble }: { bubble: ShownBubble }) {
  const long = bubble.text.length > BUBBLE_CHARS;
  return (
    <p className={cn("flex items-start gap-1.5", bubble.tone === "tool" && "font-mono")}>
      <ToneIcon tone={bubble.tone} />
      <span className={cn("min-w-0 break-words", bubble.writing ? "" : long ? "line-clamp-[10]" : "line-clamp-3")}>
        {bubble.text}
        {bubble.writing ? <span className="ml-0.5 inline-block h-3 w-1 translate-y-0.5 bg-current motion-safe:animate-pulse" /> : null}
      </span>
    </p>
  );
}

/** The newest bubble: the face of who speaks, the name, the repository it is about, and the words. */
function Newest({ bubble, speaker }: { bubble: ShownBubble; speaker: AgentSummary }) {
  return (
    <>
      <AgentAvatar agent={speaker} className="mt-0.5" />
      <div className="grid min-w-0 flex-1 gap-0.5">
        <p className="flex min-w-0 items-baseline gap-2">
          <span className="shrink-0 font-semibold">{bubble.tone === "order" ? `Du an ${speaker.name}` : speaker.name}</span>
          {bubble.projectId ? <ProjectName id={bubble.projectId} className="text-[0.6875rem] opacity-80" /> : null}
        </p>
        <Words bubble={bubble} />
      </div>
    </>
  );
}

/**
 * The bubbles over one head, the newest just above it. Each rises and fades by itself (`animate-bubble-rise`); the
 * newest pushes the older ones up. Only the newest says who speaks and has a tail, as it is the one being said. One
 * that is being written, or that waits for an answer, stays where it is.
 */
export const SpeechBubbles = memo(function SpeechBubbles({ bubbles, speaker }: { bubbles: readonly ShownBubble[]; speaker: AgentSummary }) {
  if (!bubbles.length) return null;
  return (
    <div className="flex flex-col items-center gap-1.5 pb-1.5">
      {bubbles.map((bubble, index) => {
        const newest = index === bubbles.length - 1;
        return (
          <div
            key={bubble.id}
            className={cn(
              "relative flex items-start gap-2.5 rounded-2xl border text-left text-xs leading-snug whitespace-normal",
              newest ? "max-w-72 min-w-44 px-3 py-2 shadow-lg" : "max-w-60 px-2.5 py-1.5 opacity-80 shadow-sm",
              newest && bubble.text.length > BUBBLE_CHARS && "max-w-96",
              !bubble.writing && !bubble.sticky && "animate-bubble-rise motion-reduce:animate-none",
              TONE[bubble.tone],
              newest && "after:absolute after:-bottom-1.5 after:left-1/2 after:size-3 after:-translate-x-1/2 after:rotate-45 after:border-r after:border-b",
            )}
          >
            {newest ? <Newest bubble={bubble} speaker={speaker} /> : <Words bubble={bubble} />}
          </div>
        );
      })}
    </div>
  );
});
