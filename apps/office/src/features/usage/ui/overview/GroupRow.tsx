import { Swatch, type ChartColor } from "@/src/ui/charts/DayChart";
import { Foldout } from "@/src/ui/Foldout";
import { Meter } from "@/src/ui/parts";
import { ms, percent, tokens, usd } from "../../format";
import type { UsageGroup } from "../../types";

function Fact({ label, children }: { label: string; children: string }) {
  return (
    <div className="flex min-w-0 flex-col">
      <dt className="text-xs text-muted-foreground">{label}</dt>
      <dd className="font-mono text-sm tabular-nums">{children}</dd>
    </div>
  );
}

interface GroupRowProps {
  group: UsageGroup;
  color: ChartColor;
  totalUsd: number;
  /** What the parts are: models of an employee, employees of a model. */
  partsLabel: string;
}

/** One employee, model, project or provider: folded its share, unfolded what it is made of. */
export function GroupRow({ group, color, totalUsd, partsLabel }: GroupRowProps) {
  const saved = group.uncachedUsd - group.costUsd;
  return (
    <Foldout
      summary={
        <span className="flex flex-col gap-1.5">
          <span className="flex items-baseline gap-2 text-sm">
            <Swatch color={color} />
            <span className="min-w-0 flex-1 truncate">{group.label ?? group.key ?? "ohne"}</span>
            <span className="hidden shrink-0 text-xs text-muted-foreground @xl:inline">{group.calls} Aufrufe</span>
            <span className="w-20 shrink-0 text-right font-mono text-xs tabular-nums">{usd(group.costUsd)}</span>
            <span className="w-10 shrink-0 text-right text-xs tabular-nums text-muted-foreground">{percent(group.costUsd, totalUsd)}</span>
          </span>
          <Meter label={`Anteil ${group.label ?? "ohne"}`} share={totalUsd ? group.costUsd / totalUsd : 0} />
        </span>
      }
    >
      <div className="flex flex-col gap-4">
        <dl className="grid grid-cols-2 gap-3 @2xl:grid-cols-3 @4xl:grid-cols-5">
          <Fact label="Tokens ein">{tokens(group.tokensIn)}</Fact>
          <Fact label="davon aus dem Cache">{`${tokens(group.cacheReadTokens)} (${percent(group.cacheReadTokens, group.tokensIn)})`}</Fact>
          <Fact label="Tokens aus">{tokens(group.tokensOut)}</Fact>
          <Fact label="Cache spart">{saved > 0 ? usd(saved) : "–"}</Fact>
          <Fact label="Ø Antwortzeit">{ms(group.avgLatencyMs)}</Fact>
        </dl>
        {group.errors ? <p className="text-xs text-destructive">{group.errors} Aufrufe fehlgeschlagen</p> : null}
        <div className="flex flex-col gap-1">
          <h3 className="font-sans text-xs font-medium text-muted-foreground">{partsLabel}</h3>
          <ul className="flex flex-col divide-y divide-border/40">
            {group.parts.map((part) => (
              <li key={part.key} className="flex items-baseline justify-between gap-3 py-1.5 text-xs">
                <span className="min-w-0 truncate">{part.label}</span>
                <span className="shrink-0 font-mono tabular-nums text-muted-foreground">
                  {part.calls} × · {tokens(part.tokensIn)} / {tokens(part.tokensOut)} · <span className="text-foreground">{usd(part.costUsd)}</span>
                </span>
              </li>
            ))}
          </ul>
        </div>
      </div>
    </Foldout>
  );
}
