import { cn } from "@ugur/core";
import { AnswerOrigin } from "../chat/AnswerOrigin";
import { ThreadLink } from "../chat/ThreadLink";
import { TypedText } from "../chat/TypedText";
import { StepHeader } from "./StepHeader";
import { ToolEntry } from "./ToolEntry";
import type { TranscriptEntry } from "./transcript";

/** One entry of the work behind an answer (ADR 0049): a model turn with its tokens, a text on the way, a thought, a tool, a note. */
export function WorkEntry({ entry, newest }: { entry: TranscriptEntry; newest: boolean }) {
  switch (entry.kind) {
    case "user":
      return (
        <div className="flex justify-end">
          <div className="max-w-[min(42rem,85%)] rounded-2xl rounded-br-sm bg-accent px-3.5 py-2 text-sm text-accent-foreground">
            <p className="line-clamp-[12] whitespace-pre-wrap break-words">{entry.text}</p>
          </div>
        </div>
      );
    case "step":
      return <StepHeader step={entry.step} local={entry.local} model={entry.model} tokensIn={entry.tokensIn} tokensOut={entry.tokensOut} cacheReadTokens={entry.cacheReadTokens} costUsd={entry.costUsd} done={entry.done} />;
    case "text":
      return (
        <div className={cn("flex flex-col gap-2 text-sm", !entry.final && "text-foreground/80")}>
          {/* The newest text may have been written live a moment ago: it goes on from there. */}
          <TypedText text={entry.text} resume={newest} />
          {entry.final ? <AnswerOrigin at={entry.at} by={entry.by} /> : null}
        </div>
      );
    case "thinking":
      return (
        <details className="text-xs text-muted-foreground">
          <summary className="cursor-pointer rounded-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">Gedanken</summary>
          <p className="mt-1 whitespace-pre-wrap break-words italic">{entry.text}</p>
        </details>
      );
    case "tool":
      return <ToolEntry tool={entry.tool} args={entry.args} result={entry.result} state={entry.state} durationMs={entry.durationMs} />;
    case "note":
      return (
        <p className={cn("text-xs", entry.tone === "error" ? "text-destructive" : "text-muted-foreground")}>
          {entry.text}
          {entry.threadId ? (
            <>
              {" · "}
              <ThreadLink threadId={entry.threadId} className="underline underline-offset-2 hover:text-foreground">
                öffnen
              </ThreadLink>
            </>
          ) : null}
        </p>
      );
    default:
      return null;
  }
}
