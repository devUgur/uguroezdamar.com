import { Dot } from "@/src/ui/parts";
import { ago, short } from "../time";
import type { RefsView } from "../types";

/** One line on the mirror: the integration branch's head, branches, open pull requests and the catch-up (plan 14.3, 6). */
export function SyncStatus({ refs }: { refs: RefsView | null }) {
  if (!refs) return <p className="text-xs text-muted-foreground">Stand des Spiegels nicht lesbar.</p>;
  const head = refs.refs.find((ref) => ref.kind === "branch" && ref.name === refs.integration);
  const branches = refs.refs.filter((ref) => ref.kind === "branch").length;
  const failing = refs.sync.filter((state) => state.error);
  const reading = refs.sync.filter((state) => !state.done && !state.error);
  return (
    <div className="flex flex-col gap-1 text-xs text-muted-foreground">
      <p className="flex flex-wrap items-center gap-x-4 gap-y-1">
        <span className="flex items-center gap-1.5">
          <Dot tone={failing.length ? "bad" : head ? "good" : "quiet"} />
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
        {refs.sync.length ? <span>Eingelesen: {refs.sync.map((state) => `${state.ref} ${state.commits}${state.done ? " ✓" : ""}`).join(", ")}</span> : null}
        {reading.length ? <span>liest weiter im 15-Minuten-Takt</span> : null}
      </p>
      {failing.map((state) => (
        <p key={state.ref} role="alert" className="text-destructive">
          {state.ref}: {state.error}
        </p>
      ))}
    </div>
  );
}
