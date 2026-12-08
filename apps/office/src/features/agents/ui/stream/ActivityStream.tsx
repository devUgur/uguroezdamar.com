"use client";

import { useMemo, useState } from "react";
import { BellDotIcon, LayersIcon, MessageSquareIcon, TicketIcon, type LucideIcon } from "lucide-react";
import { cn } from "@ugur/core";
import { Button, Empty, EmptyDescription, EmptyHeader, EmptyTitle, Select, SelectContent, SelectItem, SelectTrigger, SelectValue, toast, ToggleGroup, ToggleGroupItem } from "@ugur/ui";
import { segmentCount, segmentItem, segmentTrack } from "@/src/ui/segmented";
import type { AgentSummary, OfficeTask, Seat } from "../../types";
import { addressOf } from "../../person";
import { useNow } from "../board/useNow";
import { useDecisions } from "../chat/decided";
import { openThread } from "../chat/ThreadLink";
import { personOfThread } from "../office/seats";
import { TokenMeter } from "../transcript/TokenMeter";
import { autopilotMoves } from "./autopilot";
import { AutopilotLog } from "./AutopilotLog";
import { RunCard } from "./RunCard";
import { filterRuns, RUN_FILTERS, runsOf, sumTotals, type RunFilter, type StreamRun } from "./runs";
import { useActivity, type ActivityOf } from "./useActivity";
import { useThreadIndex } from "./useThreadIndex";

interface ActivityStreamProps extends ActivityOf {
  tasks: OfficeTask[];
  /** Whose names and faces are known; with more than one, the list can be narrowed to one of them. */
  people: AgentSummary[];
  seats?: Seat[];
  /** The office's project by name; null: the company level, every project. */
  scopeName?: string | null;
  /** Opens a conversation where it is read and answered; without it, in the office's chats. */
  onOpen?: (run: StreamRun) => void;
}

const EVERYBODY = "all";
const FILTER: Record<RunFilter, { label: string; icon: LucideIcon }> = {
  all: { label: "Alle", icon: LayersIcon },
  talk: { label: "Gespräche", icon: MessageSquareIcon },
  ticket: { label: "Tickets", icon: TicketIcon },
  open: { label: "Offen", icon: BellDotIcon },
};

/**
 * What agents did and do, conversation by conversation, in the office's project or across the company; live as long as
 * it is open. The history reads and points: it is answered in the conversation, so nothing is decided twice.
 */
export function ActivityStream({ tasks, people, seats, scopeName = null, onOpen, ...of }: ActivityStreamProps) {
  const [who, setWho] = useState(EVERYBODY);
  // Narrowed to one person the stored pages are that person's too, not what is left of everybody's.
  const narrowed: ActivityOf = who === EVERYBODY ? of : { ...addressOfStream(who), projectId: of.projectId };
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
      {/* Another project or person is another history: nothing of the one before stays. */}
      <Stream key={`${who}|${of.projectId ?? ""}`} of={narrowed} tasks={tasks} people={people} seats={seats ?? []} scopeName={scopeName} onOpen={onOpen ?? ((run) => openThread(run.threadId))} />
    </div>
  );
}

function addressOfStream(personId: string): ActivityOf {
  if (!personId.includes("@")) return { agentId: personId };
  return { seatId: addressOf(personId).seatId ?? "cloud", personId };
}

interface StreamProps {
  of: ActivityOf;
  tasks: OfficeTask[];
  people: AgentSummary[];
  seats: Seat[];
  scopeName: string | null;
  onOpen: (run: StreamRun) => void;
}

function Stream({ of, tasks, people, seats, scopeName, onOpen }: StreamProps) {
  const { events, writing, status, more, loadOlder } = useActivity(of);
  const threads = useThreadIndex(useMemo(() => events.flatMap((event) => (event.threadId ? [event.threadId] : [])), [events]));
  const decisions = useDecisions();
  const [filter, setFilter] = useState<RunFilter>("all");
  const [loading, setLoading] = useState(false);
  const now = useNow(true, 60_000);
  const runs = useMemo(() => runsOf(events, { tasks, threads }, now ?? 0), [events, tasks, threads, now]);
  const moves = useMemo(() => autopilotMoves(events), [events]);
  const decided = (key: string) => decisions.has(key);
  const counts = Object.fromEntries(RUN_FILTERS.map((entry) => [entry, filterRuns(runs, entry, decided).length])) as Record<RunFilter, number>;
  const shown = filterRuns(runs, filter, decided);
  const company = !of.projectId;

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

  if (status === "loading" && !runs.length && !moves.length) return <p className="p-4 text-sm text-muted-foreground">Verlauf wird geladen …</p>;
  if (status === "failed" && !runs.length && !moves.length) return <p className="p-4 text-sm text-destructive">Der Verlauf konnte nicht geladen werden.</p>;
  return (
    <>
      <div className="@container flex shrink-0 flex-col gap-1.5 border-b border-border px-3 py-2">
        <ToggleGroup type="single" size="sm" value={filter} onValueChange={(value) => setFilter(RUN_FILTERS.find((entry) => entry === value) ?? filter)} aria-label="Was zeigen" className={cn(segmentTrack, "w-full")}>
          {RUN_FILTERS.map((entry) => {
            const { label, icon: Icon } = FILTER[entry];
            return (
              <ToggleGroupItem key={entry} value={entry} aria-label={label} title={label} className={cn(segmentItem, "flex-1", entry === "open" && counts.open > 0 && "text-destructive data-[state=on]:text-destructive")}>
                <Icon />
                <span className="hidden @[22rem]:inline">{label}</span>
                <span className={segmentCount}>{counts[entry]}</span>
              </ToggleGroupItem>
            );
          })}
        </ToggleGroup>
        <p className="flex items-center gap-2 text-xs text-muted-foreground">
          <span className="truncate">{company ? "Alle Projekte" : `Projekt ${scopeName ?? of.projectId}`}</span>
          <TokenMeter totals={sumTotals(shown)} className="ml-auto shrink-0" />
        </p>
      </div>
      <div className="flex min-h-0 flex-1 flex-col overflow-y-auto">
        {filter === "all" || filter === "ticket" ? <AutopilotLog moves={moves} now={now} showProject={company} /> : null}
        {shown.length ? (
          shown.map((run, index) => (
            <RunCard
              key={run.threadId}
              run={run}
              person={people.find((person) => person.id === personOfThread(seats, run.agentId, run.threadId)) ?? (people.length === 1 ? people[0] : undefined)}
              showPerson={people.length > 1}
              showProject={company}
              streaming={writing[run.threadId] ?? ""}
              choiceOpen={run.choice !== null && !decided(run.choice.key)}
              open={index === 0 && filter !== "open"}
              now={now}
              onOpen={onOpen}
            />
          ))
        ) : moves.length && filter !== "open" ? null : (
          <Empty className="p-4">
            <EmptyHeader>
              <EmptyTitle className="text-sm">{filter === "open" ? "Nichts wartet auf dich" : company ? "Noch nichts passiert" : `Noch nichts in ${scopeName ?? "diesem Projekt"}`}</EmptyTitle>
              <EmptyDescription className="text-xs">Sobald hier jemand arbeitet, erscheint jeder Schritt live.</EmptyDescription>
            </EmptyHeader>
          </Empty>
        )}
        {more ? (
          <Button type="button" variant="ghost" size="sm" className="m-3 self-center" disabled={loading} onClick={() => void older()}>
            {loading ? "lädt …" : "Ältere Läufe laden"}
          </Button>
        ) : null}
      </div>
    </>
  );
}
