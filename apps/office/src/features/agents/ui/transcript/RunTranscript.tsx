import { Button } from "@ugur/ui";
import { TypedText } from "../chat/TypedText";
import type { TranscriptEntry } from "./transcript";
import { WorkEntry } from "./WorkEntry";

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

/** Every step of runs as a running protocol, as the activity stream shows them: messages, model turns with tokens, tools and their results. */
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
            <WorkEntry entry={entry} newest={index === entries.length - 1} />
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
