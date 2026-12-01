"use client";

import { useState, useTransition } from "react";
import Link from "next/link";
import { cn } from "@ugur/core";
import { Badge, Skeleton } from "@ugur/ui";
import { Foldout } from "@/src/ui/Foldout";
import { textLink } from "@/src/ui/parts";
import { loadRun } from "../../actions";
import { ms, RUN_KIND, RUN_STATUS, time, tokens, usd } from "../../format";
import type { RunRow as Run, RunTrace } from "../../types";

/** Model calls and tools of a run in the order they happened, a line each. */
function Steps({ trace }: { trace: RunTrace }) {
  const steps = [
    ...trace.modelCalls.map((call) => ({ key: `m${call.id}`, ts: call.ts, step: call.step, bad: call.status === "error", name: call.model, detail: call.status === "error" ? (call.error ?? "Fehler") : `${tokens(call.tokensIn)} ein, ${tokens(call.cacheReadTokens)} aus dem Cache, ${tokens(call.tokensOut)} aus`, right: usd(call.costUsd) })),
    ...trace.toolCalls.map((call) => ({ key: `t${call.id}`, ts: call.ts, step: call.step, bad: !call.ok, name: call.tool, detail: call.argsPreview ?? "", right: ms(call.durationMs) })),
  ].sort((left, right) => left.ts - right.ts);
  return (
    <ol aria-label="Ablauf" className="flex flex-col divide-y divide-border/40 text-xs">
      {steps.map((entry) => (
        <li key={entry.key} className="flex items-baseline gap-3 py-1.5">
          <span className="w-6 shrink-0 text-right tabular-nums text-muted-foreground">{entry.step ?? ""}</span>
          <span className={cn("w-40 shrink-0 truncate font-mono", entry.bad && "text-destructive")}>{entry.name}</span>
          <span className="min-w-0 flex-1 truncate text-muted-foreground">{entry.detail}</span>
          <span className="shrink-0 font-mono tabular-nums">{entry.right}</span>
        </li>
      ))}
    </ol>
  );
}

/** One run: folded who did what for how much, unfolded its steps, loaded when they are wanted. */
export function RunRow({ run }: { run: Run }) {
  const [trace, setTrace] = useState<{ trace: RunTrace | null; error: string | null } | null>(null);
  const [pending, start] = useTransition();
  return (
    <Foldout
      onFirstOpen={() => start(async () => setTrace(await loadRun(run.id)))}
      summary={
        <span className="flex flex-wrap items-center gap-x-3 gap-y-1 text-sm">
          <span className="min-w-0 flex-1 basis-40">
            <span className="block truncate">{run.agent}</span>
            <span className="block truncate text-xs text-muted-foreground">
              {time(run.startedAt)} · {RUN_KIND[run.kind] ?? run.kind}
              {run.projectId ? ` · ${run.projectId}` : ""}
            </span>
          </span>
          <Badge variant={run.status === "failed" ? "destructive" : "outline"}>{RUN_STATUS[run.status] ?? run.status}</Badge>
          <span className="w-20 shrink-0 text-right text-xs tabular-nums text-muted-foreground">
            {run.steps} Schritte
            <span className="block">{run.endedAt ? ms(run.endedAt - run.startedAt) : "läuft"}</span>
          </span>
          <span className="w-32 shrink-0 text-right font-mono text-xs whitespace-nowrap tabular-nums">
            {usd(run.costUsd)}
            <span className="block text-muted-foreground">
              {tokens(run.tokensIn)} / {tokens(run.tokensOut)}
            </span>
          </span>
        </span>
      }
    >
      <div className="flex flex-col gap-3">
        {run.outcome ? <p className="line-clamp-4 text-xs text-muted-foreground">{run.outcome}</p> : null}
        {trace?.trace ? <Steps trace={trace.trace} /> : pending || !trace ? <Skeleton className="h-16 w-full" /> : <p className="text-xs text-destructive">{trace.error ?? "Der Ablauf ist nicht mehr da."}</p>}
        <Link href={`/settings/usage/runs/${run.id}`} prefetch={false} className={`self-start text-xs ${textLink}`}>
          Ganzen Ablauf öffnen
        </Link>
      </div>
    </Foldout>
  );
}
