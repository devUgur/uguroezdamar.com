import Link from "next/link";
import { ArrowLeftIcon, MessageSquareIcon } from "lucide-react";
import { cn } from "@ugur/core";
import { Button } from "@ugur/ui";
import { chatHref } from "@/src/lib/place";
import { Notice, Page } from "@/src/ui/parts";
import { ms, RUN_STATUS, time, tokens, usd } from "../format";
import { timeline } from "../timeline";
import type { ModelCallRow, RunTrace, ToolCallRow } from "../types";
import { RunTimeline } from "./RunTimeline";

function Model({ call }: { call: ModelCallRow }) {
  return (
    <>
      <p className={cn(call.status === "error" && "text-destructive")}>
        Modell{" "}
        <span className="font-mono text-xs">
          {call.provider}/{call.model}
        </span>
      </p>
      <p className="text-xs text-muted-foreground">
        {call.status === "error" ? (call.error ?? "Fehler") : `${tokens(call.tokensIn)} ein (${tokens(call.cacheReadTokens)} Cache) · ${tokens(call.tokensOut)} aus · ${usd(call.costUsd)} · ${ms(call.latencyMs)}`}
        {call.attempts && call.attempts.length > 1 ? ` · Versuche: ${call.attempts.join(" | ")}` : ""}
      </p>
    </>
  );
}

function Tool({ call }: { call: ToolCallRow }) {
  return (
    <>
      <p className={cn(!call.ok && "text-destructive")}>
        {call.approvalId ? "Freigabe angefragt: " : "Werkzeug "}
        <span className="font-mono text-xs">{call.tool}</span>
        {call.durationMs === null ? "" : ` · ${ms(call.durationMs)}`}
      </p>
      {call.argsPreview ? <p className="truncate font-mono text-xs text-muted-foreground">{call.argsPreview}</p> : null}
      {call.resultPreview ? <p className="line-clamp-2 text-xs text-muted-foreground">{call.resultPreview}</p> : null}
    </>
  );
}

/** /settings/usage/runs/[id]: one run, model and tool calls in the order they happened. */
export function RunPage({ trace, error }: { trace: RunTrace | null; error: string | null }) {
  const run = trace?.run;
  const entries = trace
    ? [
        ...trace.modelCalls.map((call) => ({ key: `m${call.id}`, ts: call.ts, step: call.step, view: <Model call={call} /> })),
        ...trace.toolCalls.map((call) => ({ key: `t${call.id}`, ts: call.ts, step: call.step, view: <Tool call={call} /> })),
      ].sort((left, right) => left.ts - right.ts)
    : [];
  return (
    <Page
      title={run ? `Lauf von ${run.agent}` : "Lauf"}
      intro={run ? `${time(run.startedAt)} · ${RUN_STATUS[run.status] ?? run.status} · ${run.steps} Schritte · ${tokens(run.tokensIn)} / ${tokens(run.tokensOut)} Tokens · ${usd(run.costUsd)}${run.endedAt ? ` · ${ms(run.endedAt - run.startedAt)}` : ""}` : undefined}
      actions={
        <>
          <Button asChild variant="outline" size="sm">
            <Link href="/settings/usage">
              <ArrowLeftIcon />
              Verbrauch
            </Link>
          </Button>
          {run?.threadId ? (
            <Button asChild variant="outline" size="sm">
              <Link href={chatHref(run.threadId)}>
                <MessageSquareIcon />
                Gespräch
              </Link>
            </Button>
          ) : null}
        </>
      }
    >
      {error ? <Notice tone="error">{error}</Notice> : null}
      {run?.outcome ? <p className="rounded-lg border border-border/60 bg-muted/60 p-3 text-sm whitespace-pre-wrap">{run.outcome}</p> : null}
      {trace ? <RunTimeline timeline={timeline(trace, Date.now())} /> : null}
      <ol aria-label="Ablauf" className="flex flex-col gap-4 border-l border-border pl-4">
        {entries.map((entry) => (
          <li key={entry.key} className="flex min-w-0 flex-col gap-0.5 text-sm">
            <span className="text-xs text-muted-foreground">
              Schritt {entry.step ?? "?"} · {time(entry.ts)}
            </span>
            {entry.view}
          </li>
        ))}
      </ol>
    </Page>
  );
}
