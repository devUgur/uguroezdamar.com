import { cn } from "@ugur/core";
import type { ToolState } from "./transcript";
import { toolWords } from "./toolWords";

interface ToolEntryProps {
  tool: string;
  args: string;
  result?: string;
  state: ToolState;
  durationMs?: number;
}

const MARK: Record<ToolState, string> = { running: "…", ok: "✓", failed: "✗", approval: "⏸" };
const LABEL: Record<ToolState, string> = { running: "läuft", ok: "erledigt", failed: "fehlgeschlagen", approval: "wartet auf Freigabe" };

/** One tool call: what it does and what it is about in a line; its name, arguments and result in full when opened. */
export function ToolEntry({ tool, args, result, state, durationMs }: ToolEntryProps) {
  const words = toolWords(tool, args);
  const seconds = durationMs ? ` · ${(durationMs / 1000).toLocaleString("de-DE", { maximumFractionDigits: 1 })} s` : "";
  return (
    <details className={cn("group rounded-md border border-border bg-card font-mono text-xs", state === "failed" && "border-destructive/50")}>
      <summary className="flex cursor-pointer list-none items-baseline gap-2 px-3 py-2 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">
        <span aria-label={LABEL[state]} className={cn(state === "running" && "motion-safe:animate-pulse", state === "failed" && "text-destructive")}>
          {MARK[state]}
        </span>
        <span className="shrink-0 font-sans font-medium text-foreground">{words.label}</span>
        <span className="min-w-0 flex-1 truncate text-muted-foreground">{words.detail}</span>
        <span className="shrink-0 text-muted-foreground">{seconds}</span>
      </summary>
      <div className="flex flex-col gap-2 border-t border-border px-3 py-2">
        {words.label === tool ? null : <p className="text-muted-foreground">Werkzeug: {tool}</p>}
        {args ? <pre className="max-h-48 overflow-auto whitespace-pre-wrap break-words text-muted-foreground">{args}</pre> : null}
        {result ? (
          <pre className={cn("max-h-72 overflow-auto whitespace-pre-wrap break-words", state === "failed" ? "text-destructive" : "text-foreground/80")}>{result}</pre>
        ) : (
          <p className="text-muted-foreground">{LABEL[state]}</p>
        )}
      </div>
    </details>
  );
}
