import { Dot } from "@/src/ui/parts";
import { ago, short } from "@/src/lib/time";
import type { HistoryHealth, RefsView } from "../types";

/**
 * One line on the mirror: the integration branch's head, branches, open pull requests, the last webhook and waiting
 * closings; below it what the API's health check (H4) finds wrong, the same as `pnpm ugur trace status` says.
 */
export function SyncStatus({ refs, health }: { refs: RefsView | null; health: HistoryHealth | null }) {
  if (!refs) return <p className="text-xs text-muted-foreground">Stand des Spiegels nicht lesbar.</p>;
  const head = refs.refs.find((ref) => ref.kind === "branch" && ref.name === refs.integration);
  const branches = refs.refs.filter((ref) => ref.kind === "branch").length;
  const syncErrors = health ? [] : refs.sync.filter((state) => state.error).map((state) => `Einlesen ${state.ref}: ${state.error}`);
  const problems = [...(health?.problems ?? []), ...syncErrors];
  const reading = refs.sync.filter((state) => !state.done && !state.error);
  return (
    <div className="flex flex-col gap-1 text-xs text-muted-foreground">
      <p className="flex flex-wrap items-center gap-x-4 gap-y-1">
        <span className="flex items-center gap-1.5">
          <Dot tone={problems.length ? "bad" : head ? "good" : "quiet"} />
          {head ? (
            <>
              <span className="font-mono text-foreground">{refs.integration}</span> steht auf <span className="font-mono text-foreground">{short(head.sha)}</span>, <span suppressHydrationWarning>{ago(head.updatedAt)}</span>
            </>
          ) : (
            <>
              <span className="font-mono text-foreground">{refs.integration}</span> ist noch nicht im Spiegel
            </>
          )}
        </span>
        <span>{branches === 1 ? "1 Branch" : `${branches} Branches`}</span>
        <span>{refs.pullRequests.length === 1 ? "1 offener Pull Request" : `${refs.pullRequests.length} offene Pull Requests`}</span>
        {health?.webhook.lastAt ? (
          <span suppressHydrationWarning>
            letzter Webhook {ago(health.webhook.lastAt)}
            {health.webhook.lastEvent ? ` (${health.webhook.lastEvent})` : ""}
          </span>
        ) : null}
        {health?.closings.waiting ? <span>{health.closings.waiting === 1 ? "1 Abschluss wartet auf CI" : `${health.closings.waiting} Abschlüsse warten auf CI`}</span> : null}
        {reading.length ? <span>liest weiter im 15-Minuten-Takt</span> : null}
      </p>
      {problems.map((problem) => (
        <p key={problem} role="alert" className="text-destructive">
          {problem}
        </p>
      ))}
      {health?.warnings.map((warning) => (
        <p key={warning}>{warning}</p>
      ))}
    </div>
  );
}
