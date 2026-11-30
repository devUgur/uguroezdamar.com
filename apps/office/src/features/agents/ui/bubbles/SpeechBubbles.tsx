import { memo } from "react";
import { MessageSquareQuoteIcon, TriangleAlertIcon, WrenchIcon } from "lucide-react";
import { cn } from "@ugur/core";
import { BUBBLE_CHARS, type BubbleTone, type ShownBubble } from "./bubbles";

/** Written out, so Tailwind finds the classes. */
const TONE: Record<BubbleTone, string> = {
  speech: "border-border bg-card text-card-foreground after:border-border after:bg-card",
  tool: "border-border bg-muted text-muted-foreground font-mono after:border-border after:bg-muted",
  order: "border-primary bg-primary text-primary-foreground after:border-primary after:bg-primary",
  alert: "border-destructive bg-card text-destructive after:border-destructive after:bg-card",
};

function ToneIcon({ tone }: { tone: BubbleTone }) {
  if (tone === "tool") return <WrenchIcon className="mt-px size-3 shrink-0" />;
  if (tone === "alert") return <TriangleAlertIcon className="mt-px size-3 shrink-0" />;
  if (tone === "order") return <MessageSquareQuoteIcon className="mt-px size-3 shrink-0" />;
  return null;
}

/**
 * The bubbles over one head, the newest just above it. Each rises and fades by itself (`animate-bubble-rise`); the
 * newest pushes the older ones up. Only the newest has a tail, as it is the one being said.
 */
export const SpeechBubbles = memo(function SpeechBubbles({ bubbles }: { bubbles: readonly ShownBubble[] }) {
  if (!bubbles.length) return null;
  return (
    <div className="flex flex-col items-center gap-1.5 pb-1">
      {bubbles.map((bubble, index) => (
        <div
          key={bubble.id}
          className={cn(
            "relative flex max-w-60 items-start gap-1.5 rounded-xl border px-2.5 py-1.5 text-left text-xs leading-snug whitespace-normal shadow-md",
            bubble.text.length > BUBBLE_CHARS && "max-w-80",
            // Text being written stays where it is and grows; a finished one rises and fades.
            !bubble.writing && "animate-bubble-rise motion-reduce:animate-none",
            TONE[bubble.tone],
            index === bubbles.length - 1 &&
              "after:absolute after:-bottom-1 after:left-1/2 after:size-2 after:-translate-x-1/2 after:rotate-45 after:border-r after:border-b",
          )}
        >
          <ToneIcon tone={bubble.tone} />
          <span className={cn("break-words", bubble.writing ? "" : bubble.text.length > BUBBLE_CHARS ? "line-clamp-[10]" : "line-clamp-3")}>
            {bubble.text}
            {bubble.writing ? <span className="ml-0.5 inline-block h-3 w-1 translate-y-0.5 bg-current motion-safe:animate-pulse" /> : null}
          </span>
        </div>
      ))}
    </div>
  );
});
