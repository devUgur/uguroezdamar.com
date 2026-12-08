import { BotIcon } from "lucide-react";
import { cn } from "@ugur/core";
import { whenText } from "../inspector/agentThreads";
import { type AutopilotMove, moveLabel } from "./autopilot";

interface AutopilotLogProps {
  moves: AutopilotMove[];
  now: number | null;
  /** At the company level each move names its project. */
  showProject: boolean;
}

/** Newest moves shown at once; the rest unfolds. */
const SHOWN = 3;

/** What the autopilot did by itself: it is nobody's conversation, so it stands above them in the history. */
export function AutopilotLog({ moves, now, showProject }: AutopilotLogProps) {
  if (!moves.length) return null;
  const line = (move: AutopilotMove) => (
    <li key={move.id} className="flex flex-col gap-0.5 py-1">
      <span className="flex items-center gap-2">
        <span className={cn("font-medium", move.outcome === "failed" && "text-destructive")}>
          {moveLabel(move.move)}
          {move.outcome === "failed" ? " gescheitert" : ""}
        </span>
        <span className="ml-auto shrink-0 text-muted-foreground">
          {[showProject ? move.projectId : null, now === null ? null : whenText(Math.round(move.at / 1000), now)].filter(Boolean).join(" · ")}
        </span>
      </span>
      {move.detail ? <span className="line-clamp-2 break-words text-muted-foreground">{move.detail}</span> : null}
    </li>
  );
  const rest = moves.slice(SHOWN);
  return (
    <section aria-label="Autopilot" className="border-b border-border px-3 py-2 text-xs">
      <h3 className="flex items-center gap-1.5 font-sans text-xs font-semibold">
        <BotIcon aria-hidden className="size-3.5" />
        Autopilot
      </h3>
      <ol className="divide-y divide-border/60">{moves.slice(0, SHOWN).map(line)}</ol>
      {rest.length ? (
        <details>
          <summary className="cursor-pointer py-1 text-muted-foreground hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">{rest.length} frühere</summary>
          <ol className="divide-y divide-border/60">{rest.map(line)}</ol>
        </details>
      ) : null}
    </section>
  );
}
