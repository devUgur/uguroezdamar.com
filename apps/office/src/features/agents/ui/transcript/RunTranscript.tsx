import { cn } from "@ugur/core";
import { Button } from "@ugur/ui";
import { AnswerOrigin } from "../chat/AnswerOrigin";
import { TypedText } from "../chat/TypedText";
import { StepHeader } from "./StepHeader";
import { ToolEntry } from "./ToolEntry";
import type { TranscriptEntry } from "./transcript";

interface RunTranscriptProps {
  entries: TranscriptEntry[];
  /** Text the agent is writing right now; replaced by the stored step once it ends. */
  streaming: string;
  running: boolean;
  status: string;
  /** Present while older events exist that are not loaded yet. */
  onLoadOlder?: () => void;
  loadingOlder?: boolean;
}

/** Every step of the thread's runs as a running protocol: messages, model turns with tokens, tools and their results. */
export function RunTranscript({ entries, streaming, running, status, onLoadOlder, loadingOlder = false }: RunTranscriptProps) {
  if (!entries.length && !streaming && !running) {
    return <p className="text-sm text-muted-foreground">Noch keine Schritte. Sobald ein Agent hier arbeitet, erscheint jeder Schritt live.</p>;
  }
  return (
    <div className="flex flex-col gap-3" aria-live="polite">
      {onLoadOlder ? (
        <Button type="button" variant="ghost" size="sm" className="self-center" disabled={loadingOlder} onClick={onLoadOlder}>
          {loadingOlder ? "lädt …" : "Ältere Schritte laden"}
        </Button>
      ) : null}
      <ol className="flex flex-col gap-3" aria-label="Protokoll">
        {entries.map((entry, index) => (
          <li key={entry.key}>
            {/* The newest text may have been written live a moment ago: it goes on from there. */}
            <Entry entry={entry} newest={index === entries.length - 1} />
          </li>
        ))}
      </ol>
      {streaming ? (
        <div className="text-sm">
          <TypedText text={streaming} live />
        </div>
      ) : null}
      {running ? <p className="text-xs text-muted-foreground motion-safe:animate-pulse">{status || "arbeitet …"}</p> : null}
    </div>
  );
}

function Entry({ entry, newest }: { entry: TranscriptEntry; newest: boolean }) {
  switch (entry.kind) {
    case "user":
      return (
        <div className="flex justify-end">
          <div className="max-w-[min(42rem,85%)] rounded-lg bg-primary px-4 py-3 text-sm text-primary-foreground">
            <p className="line-clamp-[12] whitespace-pre-wrap break-words">{entry.text}</p>
          </div>
        </div>
      );
    case "step":
      return <StepHeader step={entry.step} local={entry.local} model={entry.model} tokensIn={entry.tokensIn} tokensOut={entry.tokensOut} cacheReadTokens={entry.cacheReadTokens} costUsd={entry.costUsd} done={entry.done} />;
    case "text":
      return (
        <div className={cn("flex flex-col gap-2 text-sm", !entry.final && "text-foreground/80")}>
          <TypedText text={entry.text} resume={newest} />
          {entry.final ? <AnswerOrigin at={entry.at} by={entry.by} /> : null}
        </div>
      );
    case "thinking":
      return (
        <details className="text-xs text-muted-foreground">
          <summary className="cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">Gedanken</summary>
          <p className="mt-1 whitespace-pre-wrap break-words italic">{entry.text}</p>
        </details>
      );
    case "tool":
      return <ToolEntry tool={entry.tool} args={entry.args} result={entry.result} state={entry.state} durationMs={entry.durationMs} />;
    case "note":
      return <p className={cn("text-center text-xs", entry.tone === "error" ? "text-destructive" : "text-muted-foreground")}>{entry.text}</p>;
    default:
      return null;
  }
}
