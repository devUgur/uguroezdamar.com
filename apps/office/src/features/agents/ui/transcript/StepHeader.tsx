import { compactTokens } from "./transcript";
import { modelName } from "@/src/lib/words";

interface StepHeaderProps {
  step: number;
  local: boolean;
  model?: string;
  tokensIn: number;
  tokensOut: number;
  cacheReadTokens: number;
  costUsd: number;
  done: boolean;
}

/** The line above a model turn: where it ran, which model answered, and what it read and wrote. */
export function StepHeader({ step, local, model, tokensIn, tokensOut, cacheReadTokens, costUsd, done }: StepHeaderProps) {
  const cached = cacheReadTokens ? `, davon ${compactTokens(cacheReadTokens)} aus dem Cache` : "";
  const cost = costUsd > 0 ? ` · ${costUsd.toLocaleString("de-DE", { maximumFractionDigits: 4 })} $` : "";
  return (
    <div className="flex min-w-0 items-baseline gap-x-2 border-t border-border pt-3 font-mono text-xs text-muted-foreground">
      <span className="shrink-0 font-medium text-foreground">Schritt {step}</span>
      <span className="shrink-0">{local ? "lokal" : "Cloud"}</span>
      {model ? <span className="min-w-0 truncate" title={model}>{modelName(model)}</span> : null}
      <span className="ml-auto shrink-0 tabular-nums" title={done ? `${tokensIn.toLocaleString("de-DE")} Tokens gelesen${cached}, ${tokensOut.toLocaleString("de-DE")} geschrieben` : undefined}>
        {done ? `↑ ${compactTokens(tokensIn)} ↓ ${compactTokens(tokensOut)}${cost}` : <span className="motion-safe:animate-pulse">denkt …</span>}
      </span>
    </div>
  );
}
