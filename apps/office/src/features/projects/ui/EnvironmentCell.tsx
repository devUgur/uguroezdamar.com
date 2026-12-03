import { ExternalLinkIcon } from "lucide-react";
import { cn } from "@ugur/core";
import { EnvironmentDot, environmentLabel, hostOf } from "@/src/ui/environment";
import { textLink } from "@/src/ui/parts";
import { ago, short, when } from "@/src/lib/time";
import type { EnvironmentSlot } from "../types";

const MAX_TICKETS = 3;

/** The tickets a deployment brought, as keys; the rest as a count. */
function Tickets({ tickets }: { tickets: EnvironmentSlot["tickets"] }) {
  if (!tickets.length) return null;
  const rest = tickets.length - MAX_TICKETS;
  return (
    <span className="flex flex-wrap gap-1">
      {tickets.slice(0, MAX_TICKETS).map((ticket) => (
        <span key={ticket.id} title={ticket.title} className="rounded-sm border border-border/60 px-1 font-mono text-[11px] leading-4 text-muted-foreground">
          {ticket.key ?? ticket.title.slice(0, 20)}
        </span>
      ))}
      {rest > 0 ? <span className="font-mono text-[11px] leading-4 text-muted-foreground">+{rest}</span> : null}
    </span>
  );
}

/** One environment: its link, how it stands, the commit it runs and the tickets that came with it. */
export function EnvironmentCell({ slot, label }: { slot: EnvironmentSlot | undefined; label?: string }) {
  if (!slot) return <span className="text-sm text-muted-foreground">–</span>;
  const failed = slot.state === "failed";
  return (
    <div className="flex min-w-0 flex-col gap-1">
      <span className="flex min-w-0 items-center gap-2 text-sm">
        <EnvironmentDot state={slot.state} />
        {slot.url ? (
          <a href={slot.url} target="_blank" rel="noreferrer" className={cn("min-w-0 truncate", textLink)} title={slot.url}>
            {label ?? hostOf(slot.url)}
            <ExternalLinkIcon aria-hidden className="ml-1 inline size-3 align-baseline" />
          </a>
        ) : (
          <span className="truncate">{label ?? environmentLabel(slot.state)}</span>
        )}
      </span>
      <span className="flex flex-wrap items-center gap-x-2 gap-y-1 pl-4 text-xs text-muted-foreground">
        {slot.sha ? <span className="font-mono">{short(slot.sha)}</span> : null}
        <time dateTime={new Date(slot.updatedAt * 1000).toISOString()} title={when(slot.updatedAt)}>
          {ago(slot.updatedAt)}
        </time>
        {failed && slot.deployment?.logUrl ? (
          <a href={slot.deployment.logUrl} target="_blank" rel="noreferrer" className={textLink}>
            Log
          </a>
        ) : null}
      </span>
      <span className="pl-4">
        <Tickets tickets={slot.tickets} />
      </span>
    </div>
  );
}
