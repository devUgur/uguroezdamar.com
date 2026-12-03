"use client";

import { useMemo, useState } from "react";
import { cn } from "@ugur/core";
import { Button, Empty, EmptyDescription, EmptyHeader, EmptyTitle, Select, SelectContent, SelectItem, SelectTrigger, SelectValue, toast } from "@ugur/ui";
import { ThreadChoice } from "../chat/LatestChoice";
import { ThreadLink } from "../chat/ThreadLink";
import type { AgentSummary, OfficeTask, Seat } from "../../types";
import { addressOf } from "../../person";
import { AgentAvatar } from "../hud/AgentAvatar";
import { useNow } from "../board/useNow";
import { personOfThread } from "../office/seats";
import { RunTranscript } from "../transcript/RunTranscript";
import { TokenMeter } from "../transcript/TokenMeter";
import { runsOf, sumTotals, type StreamRun } from "./runs";
import { useActivity, type ActivityOf } from "./useActivity";

interface ActivityStreamProps extends ActivityOf {
  tasks: OfficeTask[];
  /** Whose names and faces are known; with more than one, the list can be narrowed to one of them. */
  people: AgentSummary[];
  seats?: Seat[];
}

const EVERYBODY = "all";
/** The end of a run says where it stands; the rest is one click away. */
const SHOWN_ENTRIES = 40;
const ACTIVITY: Record<StreamRun["activity"], string> = { idle: "beendet", working: "läuft", waiting: "wartet auf dich", error: "Fehler" };

/** What agents did and do, run by run, with every step and its tokens; live as long as it is open. */
export function ActivityStream({ tasks, people, seats, ...of }: ActivityStreamProps) {
  const [who, setWho] = useState(EVERYBODY);
  // Narrowed to one person the stored pages are that person's too, not what is left of everybody's.
  const narrowed: ActivityOf = who === EVERYBODY ? of : addressOfStream(who);
  return (
    <div className="flex h-full min-h-0 flex-col">
      {people.length > 1 ? (
        <div className="shrink-0 border-b border-border px-3 py-1.5">
          <Select value={who} onValueChange={setWho}>
            <SelectTrigger aria-label="Von wem" className="w-full">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value={EVERYBODY}>Alle Agenten</SelectItem>
              {people.map((person) => (
                <SelectItem key={person.id} value={person.id}>
                  {person.name}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
      ) : null}
      <Stream key={who} of={narrowed} tasks={tasks} people={people} seats={seats ?? []} />
    </div>
  );
}

function addressOfStream(personId: string): ActivityOf {
  if (!personId.includes("@")) return { agentId: personId };
  return { seatId: addressOf(personId).seatId ?? "cloud", personId };
}

function Stream({ of, tasks, people, seats }: { of: ActivityOf; tasks: OfficeTask[]; people: AgentSummary[]; seats: Seat[] }) {
  const { events, writing, status, more, loadOlder } = useActivity(of);
  const [loading, setLoading] = useState(false);
  const now = useNow(true, 60_000);
  const runs = useMemo(() => runsOf(events, tasks, now ?? 0), [events, tasks, now]);

  async function older() {
    setLoading(true);
    try {
      await loadOlder();
    } catch {
      toast.error("Ältere Schritte konnten nicht geladen werden.");
    } finally {
      setLoading(false);
    }
  }

  if (status === "loading" && !runs.length) return <p className="p-4 text-sm text-muted-foreground">Verlauf wird geladen …</p>;
  if (status === "failed" && !runs.length) return <p className="p-4 text-sm text-destructive">Der Verlauf konnte nicht geladen werden.</p>;
  if (!runs.length) {
    return (
      <Empty className="p-4">
        <EmptyHeader>
          <EmptyTitle className="text-sm">Noch nichts passiert</EmptyTitle>
          <EmptyDescription className="text-xs">Sobald hier jemand arbeitet, erscheint jeder Schritt live.</EmptyDescription>
        </EmptyHeader>
      </Empty>
    );
  }
  return (
    <>
      <div className="flex shrink-0 items-center gap-2 border-b border-border px-3 py-1.5 text-xs text-muted-foreground">
        <span>{runs.length === 1 ? "1 Lauf" : `${runs.length} Läufe`}</span>
        <TokenMeter totals={sumTotals(runs)} className="ml-auto" />
      </div>
      <div className="flex min-h-0 flex-1 flex-col overflow-y-auto">
        {runs.map((run, index) => (
          <Run key={run.threadId} run={run} person={people.find((person) => person.id === personOfThread(seats, run.agentId, run.threadId)) ?? (people.length === 1 ? people[0] : undefined)} streaming={writing[run.threadId] ?? ""} open={index === 0} newest={index === 0} />
        ))}
        {more ? (
          <Button type="button" variant="ghost" size="sm" className="m-3 self-center" disabled={loading} onClick={() => void older()}>
            {loading ? "lädt …" : "Ältere Läufe laden"}
          </Button>
        ) : null}
      </div>
    </>
  );
}

/** The choice under the run's answer, while that answer is the last thing that happened in it (flow-plan K4). */
function RunChoice({ run, keys, recipient }: { run: StreamRun; keys: boolean; recipient: string }) {
  const last = run.entries.at(-1);
  if (last?.kind !== "text" || !last.final || !last.next?.length) return null;
  return <ThreadChoice threadId={run.threadId} options={last.next} question={last.nextQuestion} recipient={recipient} keys={keys} />;
}

function Run({ run, person, streaming, open, newest }: { run: StreamRun; person: AgentSummary | undefined; streaming: string; open: boolean; newest: boolean }) {
  // What is closed is not drawn: a long history stays light.
  const [shown, setShown] = useState(open);
  const working = run.activity === "working" || streaming !== "";
  const time = new Date(run.lastAt).toLocaleString("de-DE", { dateStyle: "short", timeStyle: "short" });
  return (
    <details open={shown} onToggle={(event) => setShown(event.currentTarget.open)} className="border-b border-border">
      <summary className="flex cursor-pointer list-none items-center gap-2.5 px-3 py-2.5 hover:bg-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring">
        {person ? <AgentAvatar agent={person} activity={working ? "working" : run.activity} size="sm" /> : null}
        <span className="grid min-w-0 flex-1 leading-tight">
          <span className="truncate text-sm">{run.title}</span>
          <span className={cn("truncate text-xs text-muted-foreground", (run.activity === "waiting" || run.activity === "error") && "text-destructive")}>
            {person?.name ?? run.agentId} · {working ? ACTIVITY.working : ACTIVITY[run.activity]} · {time}
          </span>
          <TokenMeter totals={run.totals} />
        </span>
      </summary>
      {shown ? (
        <div className="flex flex-col gap-3 px-3 pb-4">
          {run.entries.length > SHOWN_ENTRIES ? <p className="text-xs text-muted-foreground">Die letzten {SHOWN_ENTRIES} Einträge.</p> : null}
          <RunTranscript entries={run.entries.slice(-SHOWN_ENTRIES)} streaming={streaming} running={working} status="" />
          {!working ? <RunChoice run={run} keys={newest} recipient={person?.name ?? "den Agenten"} /> : null}
          <ThreadLink threadId={run.threadId} className="self-start text-xs text-muted-foreground underline underline-offset-4 hover:text-foreground">
            Ganzes Protokoll und Gespräch
          </ThreadLink>
        </div>
      ) : null}
    </details>
  );
}
