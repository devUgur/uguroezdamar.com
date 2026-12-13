import { cn } from "@ugur/core";
import { ThreadLink } from "./ThreadLink";
import type { ActivityLine } from "./useLiveRun";
import { TypedText } from "./TypedText";
import { toolWords } from "../transcript/toolWords";

interface RunActivityProps {
  /** What was just sent and is not in the stored history yet. */
  pending: string[];
  /** The lines of the run, the text being written last (`liveLines`). */
  lines: ActivityLine[];
  running: boolean;
  status: string;
  compact?: boolean;
}

const MARK: Record<ActivityLine["state"], string> = { running: "…", ok: "✓", failed: "✗", note: "", said: "" };

/** One step of the run in the owner's words: what the tool does and what it is about, not its name and JSON. */
function ToolLine({ line }: { line: ActivityLine }) {
  const words = toolWords(line.label, line.detail);
  return (
    <li className={cn(line.state === "failed" && "text-destructive")}>
      <span>
        {MARK[line.state]} {words.label}
      </span>
      {words.detail ? <span className="block truncate opacity-70">{words.detail}</span> : null}
    </li>
  );
}

/** Lines in the order they came, tools and remarks that follow each other as one block. */
function blocks(lines: ActivityLine[]): (ActivityLine | ActivityLine[])[] {
  const result: (ActivityLine | ActivityLine[])[] = [];
  for (const line of lines) {
    const last = result.at(-1);
    if (line.state === "said") result.push(line);
    else if (Array.isArray(last)) last.push(line);
    else result.push([line]);
  }
  return result;
}

/**
 * The turn in progress: what was just sent, what the agent says and does right now. Its words look like the stored
 * message they become and are written out evenly, so nothing jumps when the history takes over.
 */
export function RunActivity({ pending, lines, running, status, compact = false }: RunActivityProps) {
  if (!pending.length && !lines.length && !running) return null;
  return (
    <div className={cn("flex flex-col", compact ? "gap-4" : "gap-6")} aria-live="polite" aria-busy={running}>
      {pending.map((text, index) => (
        <div key={index} className="flex justify-end">
          <div className="max-w-[min(42rem,85%)] rounded-2xl rounded-br-sm bg-accent px-3.5 py-2 text-sm text-accent-foreground opacity-80">
            <p className="whitespace-pre-wrap break-words">{text}</p>
          </div>
        </div>
      ))}
      {blocks(lines).map((block) =>
        Array.isArray(block) ? (
          <ol key={block[0]?.key} className="flex flex-col gap-1 border-l border-border pl-3 font-mono text-xs text-muted-foreground">
            {block.map((line) =>
              line.state === "note" ? (
                <li key={line.key} className="font-sans text-sm text-foreground/80">
                  {line.label}
                  {line.threadId ? (
                    <>
                      {" · "}
                      <ThreadLink threadId={line.threadId} className="underline underline-offset-2">
                        öffnen
                      </ThreadLink>
                    </>
                  ) : null}
                </li>
              ) : (
                <ToolLine key={line.key} line={line} />
              ),
            )}
          </ol>
        ) : (
          <div key={block.key} className="text-sm">
            <TypedText text={block.label} live />
          </div>
        ),
      )}
      {running ? <p className="text-xs text-muted-foreground motion-safe:animate-pulse">{status || "arbeitet …"}</p> : null}
    </div>
  );
}
