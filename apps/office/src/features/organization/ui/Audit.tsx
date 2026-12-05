import { listBox } from "@/src/ui/parts";
import type { AuditEntry } from "../types";

/** What was changed about the organization, with before and after. */
export function Audit({ entries }: { entries: AuditEntry[] }) {
  return (
    <ol className={listBox}>
      {entries.map((entry) => (
        <li key={entry.id}>
          <details>
            <summary className="flex cursor-pointer flex-wrap justify-between gap-2 px-4 py-2.5 text-sm">
              <span>
                {entry.scope} · {entry.entityId} · {entry.action}
              </span>
              <span className="text-xs text-muted-foreground">
                {entry.actor}, {new Date(entry.createdAt > 100_000_000_000 ? entry.createdAt : entry.createdAt * 1000).toLocaleString("de-DE", { timeZone: "Europe/Berlin", dateStyle: "short", timeStyle: "short" })}
              </span>
            </summary>
            <pre className="overflow-x-auto border-t border-border/60 p-4 font-mono text-xs whitespace-pre-wrap">{JSON.stringify({ vorher: entry.before, nachher: entry.after }, null, 2)}</pre>
          </details>
        </li>
      ))}
    </ol>
  );
}
