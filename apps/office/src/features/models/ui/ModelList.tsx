import { usd } from "@/src/lib/format";
import type { ProviderModel, ProviderUse } from "../types";

const number = new Intl.NumberFormat("de-DE", { maximumFractionDigits: 4 });

/** The price in one line: input, cached input, output, and what is cheaper outside of peak hours. */
export function priceText({ inputUsdPerM, outputUsdPerM, cacheReadUsdPerM, offPeakFactor }: ProviderModel): string {
  if (inputUsdPerM === null || outputUsdPerM === null) return "Preis unbekannt";
  if (inputUsdPerM + outputUsdPerM === 0) return "kostenlos";
  const cached = cacheReadUsdPerM === null || cacheReadUsdPerM === undefined ? "" : `, Cache ${number.format(cacheReadUsdPerM)}`;
  const off = offPeakFactor ? `, Nebenzeit ${Math.round(offPeakFactor * 100)} %` : "";
  return `${number.format(inputUsdPerM)} / ${number.format(outputUsdPerM)} $${cached}${off}`;
}

/** The models of a provider: what they cost and what they were used for. Used ones come first. */
export function ModelList({ models, use }: { models: ProviderModel[]; use: ProviderUse | undefined }) {
  const calls = (model: ProviderModel) => use?.models[model.id]?.calls ?? 0;
  const ordered = [...models].sort((left, right) => calls(right) - calls(left));
  return (
    <div className="flex flex-col gap-1">
      <p className="text-xs text-muted-foreground">Preis je Mio. Tokens ein / aus</p>
      <ul className="flex max-h-72 flex-col divide-y divide-border/40 overflow-y-auto text-sm [scrollbar-width:thin]">
        {ordered.map((model) => {
          const used = use?.models[model.id];
          return (
            <li key={model.id} className="flex flex-wrap items-baseline gap-x-3 py-1.5">
              <span className="min-w-0 flex-1 basis-40 truncate" title={model.note ?? model.id}>
                {model.label}
              </span>
              <span className="text-xs text-muted-foreground">{priceText(model)}</span>
              <span className="w-32 shrink-0 text-right font-mono text-xs tabular-nums">{used ? `${used.calls} × · ${usd(used.costUsd)}` : <span className="text-muted-foreground">–</span>}</span>
            </li>
          );
        })}
      </ul>
    </div>
  );
}
