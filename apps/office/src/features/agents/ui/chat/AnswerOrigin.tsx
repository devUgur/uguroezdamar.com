import { InfoIcon } from "lucide-react";
import { originLine, originRows, timeText, type Origin } from "@/src/lib/origin";

interface AnswerOriginProps {
  /** When the answer was written (ms); missing for one the event log no longer has. */
  at?: number;
  by?: Origin;
}

/**
 * The small line under an answer: when, at which workplace, with which program and model. Opening it shows everything
 * that was stored with the answer. Without an origin only the time stands there: the platform wrote the answer itself
 * (a limit, a notice), or it is from before origins were stored. Nothing is claimed that was not recorded.
 */
export function AnswerOrigin({ at, by }: AnswerOriginProps) {
  if (!at && !by) return null;
  const time = at ? <time dateTime={new Date(at).toISOString()}>{timeText(at, Date.now())}</time> : null;
  if (!by) return <p className="text-xs text-muted-foreground">{time}</p>;
  return (
    <details className="group text-xs text-muted-foreground">
      <summary className="flex w-fit max-w-full cursor-pointer list-none items-center gap-1.5 rounded-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring [&::-webkit-details-marker]:hidden">
        <span className="min-w-0 truncate">
          {time}
          {time ? " · " : null}
          {originLine(by)}
        </span>
        <InfoIcon aria-hidden className="size-3.5 shrink-0 opacity-70 group-open:opacity-100" />
        <span className="sr-only">Herkunft der Antwort anzeigen</span>
      </summary>
      <dl className="mt-2 grid grid-cols-[auto_1fr] gap-x-4 gap-y-1 rounded-md border border-border/60 p-3">
        {originRows(by).map(([label, value]) => (
          <div key={label} className="contents">
            <dt>{label}</dt>
            <dd className="min-w-0 break-words text-foreground/80">{value}</dd>
          </div>
        ))}
      </dl>
    </details>
  );
}
