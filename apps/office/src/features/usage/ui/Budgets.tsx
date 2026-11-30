import { cn } from "@ugur/core";
import { Meter, Nothing } from "@/src/ui/parts";
import { usd } from "../format";
import type { AgentBudget } from "../types";

/** Today's spend of each agent against its daily budget; from 80 percent the bar warns. */
export function Budgets({ budgets }: { budgets: AgentBudget[] }) {
  if (!budgets.length) return <Nothing>Keine aktiven Mitarbeiter.</Nothing>;
  return (
    <ul className="grid gap-3 @2xl:grid-cols-2">
      {budgets.map((budget) => (
        <li key={budget.agentId} className="flex flex-col gap-2 rounded-lg border border-border/60 bg-card/60 p-3">
          <span className="flex items-baseline justify-between gap-2 text-sm">
            {budget.agent}
            <span className={cn("font-mono text-xs", budget.warning ? "text-destructive" : "text-muted-foreground")}>
              {usd(budget.spentUsd)} / {usd(budget.budgetUsd)}
            </span>
          </span>
          <Meter label={`Tagesbudget ${budget.agent}`} share={budget.ratio} warn={budget.warning} />
        </li>
      ))}
    </ul>
  );
}
