import { listBox } from "@/src/ui/parts";
import type { RuntimeLimit } from "../../types";

const number = new Intl.NumberFormat("de-DE");

/** Limits of the runtime, fixed in the code; here so that nothing is hidden. */
export function RuntimeLimits({ limits }: { limits: RuntimeLimit[] }) {
  return (
    <ul className={listBox}>
      {limits.map((limit) => (
        <li key={limit.key} className="flex flex-col gap-0.5 px-4 py-3">
          <span className="flex flex-wrap items-baseline justify-between gap-x-3 text-sm">
            {limit.label}
            <span className="font-mono text-xs tabular-nums">
              {number.format(limit.value)} {limit.unit}
            </span>
          </span>
          <span className="text-xs text-muted-foreground">{limit.effect}</span>
        </li>
      ))}
    </ul>
  );
}
