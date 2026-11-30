import { compactTokens } from "./transcript";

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
  const cached = cacheReadTokens ? ` (${compactTokens(cacheReadTokens)} aus dem Cache)` : "";
  const cost = costUsd > 0 ? ` · ${costUsd.toLocaleString("de-DE", { maximumFractionDigits: 4 })} $` : "";
  return (
    <div className="flex flex-wrap items-baseline gap-x-2 border-t border-border pt-3 font-mono text-xs text-muted-foreground">
      <span className="font-medium text-foreground">Schritt {step}</span>
      <span>{local ? "lokal" : "Cloud"}</span>
      {model ? <span className="truncate">{model}</span> : null}
      <span className="ml-auto tabular-nums">
        {done ? `↑ ${compactTokens(tokensIn)}${cached} · ↓ ${compactTokens(tokensOut)}${cost}` : <span className="motion-safe:animate-pulse">denkt …</span>}
      </span>
    </div>
  );
}
