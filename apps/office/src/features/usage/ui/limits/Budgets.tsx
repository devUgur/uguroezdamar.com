import Link from "next/link";
import { cn } from "@ugur/core";
import { listBox, Meter, Nothing, textLink } from "@/src/ui/parts";
import { percent, usd } from "../../format";
import type { AgentBudget } from "../../types";

/** Today's spend of each employee against the budget that holds it back; from 80 percent the bar warns. */
export function Budgets({ budgets }: { budgets: AgentBudget[] }) {
  if (!budgets.length) return <Nothing>Keine aktiven Mitarbeiter.</Nothing>;
  return (
    <ul className={listBox}>
      {budgets.map((budget) => (
        <li key={budget.agentId} className="flex flex-col gap-1.5 px-4 py-3">
          <span className="flex flex-wrap items-baseline justify-between gap-x-3 text-sm">
            <span>
              {budget.agent} <span className="text-xs text-muted-foreground">{budget.source === "own" ? "eigenes Budget" : "Vorgabe der Rolle"}</span>{" "}
              <Link href={`/?select=agent:${budget.agentId}&tab=settings`} className={`${textLink} text-xs text-muted-foreground`}>
                ändern
              </Link>
            </span>
            <span className="font-mono text-xs tabular-nums text-muted-foreground">
              <span className={cn(budget.warning ? "text-destructive" : "text-foreground")}>{usd(budget.spentUsd)}</span> von {usd(budget.budgetUsd)} · {percent(budget.spentUsd, budget.budgetUsd)}
            </span>
          </span>
          <Meter label={`Tagesbudget ${budget.agent}`} share={budget.ratio} warn={budget.warning} />
        </li>
      ))}
      <li className="px-4 py-2.5 text-xs text-muted-foreground">Geändert wird das Budget beim Mitarbeiter im Büro, unter „Einstellungen“.</li>
    </ul>
  );
}
