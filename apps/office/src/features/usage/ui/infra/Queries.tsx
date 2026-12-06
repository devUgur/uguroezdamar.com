import { amount } from "@/src/lib/format";
import { Foldout } from "@/src/ui/Foldout";
import { listBox } from "@/src/ui/parts";
import type { InfraUsage } from "@/src/ui/quota/types";

/** The database queries that read the most rows; a large number per call means an index is missing. */
export function Queries({ queries }: { queries: InfraUsage["queries"] }) {
  return (
    <ul className={listBox}>
      {queries.map((query) => (
        <li key={query.sql}>
          <Foldout
            summary={
              <span className="flex items-baseline gap-3 text-xs">
                <span className="min-w-0 flex-1 truncate font-mono">{query.sql}</span>
                <span className="shrink-0 font-mono tabular-nums text-muted-foreground">
                  {amount(query.rowsRead, "count")} Zeilen · {amount(query.count, "count")} × · je {amount(query.rowsRead / Math.max(query.count, 1), "count")}
                </span>
              </span>
            }
          >
            <pre className="font-mono text-xs break-words whitespace-pre-wrap">{query.sql}</pre>
          </Foldout>
        </li>
      ))}
    </ul>
  );
}
