"use client";

import { cn } from "@ugur/core";
import type { AgentSummary, OfficeBoard, OfficeScope } from "../../types";
import { AgentAvatar } from "../hud/AgentAvatar";
import { COLUMNS, type StatusCounts } from "../board/board";
import { phaseOf } from "../initiatives/phase";
import { ACTIVITY_LABEL, type AgentLiveState } from "../office/agentState";
import { LEVEL_LABEL } from "../office/autonomy";
import { usePortalUrl } from "../portal";
import { groupTitle, Panel, Tile, textLink } from "./frame";
import type { OwnerItem } from "./needsOwner";
import { RunningNow } from "./RunningNow";
import type { Selection } from "./selection";

interface OverviewProps {
  title: string;
  scope: OfficeScope;
  board: OfficeBoard;
  counts: StatusCounts;
  waiting: OwnerItem[];
  agents: AgentSummary[];
  /** Who is seen in the world, and who of them is away. */
  people: AgentSummary[];
  absent: readonly string[];
  states: Record<string, AgentLiveState>;
  onSelect: (selection: Selection) => void;
  onPick: (personId: string) => void;
}

const SHOWN = 5;

function Waiting({ items, onSelect }: { items: OwnerItem[]; onSelect: (selection: Selection) => void }) {
  if (!items.length) return <p className="rounded-lg border border-dashed border-border p-3 text-sm text-muted-foreground">Nichts wartet auf dich.</p>;
  return (
    <section aria-labelledby="inspector-waiting" className="flex flex-col gap-2 rounded-lg border border-destructive bg-card p-3">
      <h3 id="inspector-waiting" className="flex items-baseline justify-between font-sans text-sm font-medium">
        Wartet auf dich <span className="font-mono text-destructive">{items.length}</span>
      </h3>
      <ul className="flex flex-col divide-y divide-border">
        {items.slice(0, SHOWN).map((item) => (
          <li key={item.key}>
            <button type="button" onClick={() => onSelect(item.target)} className="flex w-full flex-col gap-0.5 rounded-sm py-2 text-left hover:underline hover:underline-offset-4 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">
              <span className="line-clamp-2 text-sm">{item.title}</span>
              <span className="text-xs text-destructive">{item.reason}</span>
            </button>
          </li>
        ))}
      </ul>
      {items.length > SHOWN ? <p className="text-xs text-muted-foreground">und {items.length - SHOWN} weitere</p> : null}
    </section>
  );
}

/** The inspector without a selection: what needs Ugur, then every area of the office as a way in. */
export function Overview({ title, scope, board, counts, waiting, agents, people, absent, states, onSelect, onPick }: OverviewProps) {
  const portalUrl = usePortalUrl();
  const { usage, policies } = board;
  const spend = usage ? (scope ? (usage.byProject[scope] ?? { costUsd: 0, calls: 0 }) : usage) : null;
  const open = COLUMNS.filter((column) => column.status !== "done").reduce((sum, column) => sum + counts[column.status], 0);
  const initiatives = board.initiatives.filter((initiative) => scope === null || initiative.projectId === scope);
  const approvals = waiting.filter((item) => item.target.kind === "approvals").length;
  const level = policies && scope ? (policies.projects.find((project) => project.projectId === scope)?.level ?? policies.defaultLevel) : null;
  const levels = policies && !scope ? policies.levels.map((entry) => ({ level: entry, count: policies.projects.filter((project) => project.level === entry).length })).filter((entry) => entry.count) : [];

  return (
    <Panel title="Überblick" kicker={title}>
      <Waiting items={waiting} onSelect={onSelect} />
      <RunningNow board={board} scope={scope} agents={agents} onSelect={onSelect} />

      <Tile title="Arbeit" value={`${open} offen`} alert={counts.blocked > 0} onOpen={() => onSelect({ kind: "work" })}>
        <ul className="grid grid-cols-3 gap-x-3 gap-y-1">
          {COLUMNS.filter((column) => column.status !== "backlog").map((column) => (
            <li key={column.status} className={cn("flex items-baseline justify-between gap-1 text-xs text-muted-foreground", column.status === "blocked" && counts.blocked && "text-destructive")}>
              <span className="truncate">{column.label}</span>
              <span className="font-mono">{counts[column.status]}</span>
            </li>
          ))}
        </ul>
      </Tile>

      <Tile title="Vorhaben" value={initiatives.length} onOpen={() => onSelect({ kind: "initiatives" })}>
        {initiatives[0] ? (
          <p className="text-xs text-muted-foreground">
            <span className="text-foreground">{initiatives[0].title}</span> · {phaseOf(initiatives[0]).text}
          </p>
        ) : (
          <p className="text-xs text-muted-foreground">Beschreibe, was entstehen soll. Das Team plant und fragt nach.</p>
        )}
        <button type="button" onClick={() => onSelect({ kind: "new-initiative" })} className={cn(textLink, "relative z-10 self-start")}>
          Neues Vorhaben
        </button>
      </Tile>

      <div className="grid grid-cols-2 gap-4">
        <Tile title="Freigaben" value={approvals} alert={approvals > 0} onOpen={() => onSelect({ kind: "approvals" })}>
          <p className="text-xs text-muted-foreground">{approvals ? "warten auf dich" : "keine offen"}</p>
        </Tile>
        <Tile title="Autonomie" onOpen={() => onSelect({ kind: "autonomy" })}>
          <p className="text-xs text-muted-foreground">{!policies ? "nicht lesbar" : level ? LEVEL_LABEL[level] : levels.map((entry) => `${LEVEL_LABEL[entry.level]} ${entry.count}`).join(" · ") || "keine Projekte"}</p>
        </Tile>
      </div>

      <Tile title="Verbrauch heute" value={spend ? `$${spend.costUsd.toFixed(2)}` : "–"} onOpen={() => onSelect({ kind: "usage" })}>
        <p className="text-xs text-muted-foreground">{spend && usage ? `${spend.calls} Modellaufrufe · ${usage.running} Läufe aktiv` : "Verbrauch nicht lesbar."}</p>
      </Tile>

      <section aria-labelledby="inspector-team" className="flex flex-col gap-2">
        <h3 id="inspector-team" className={groupTitle}>
          Team
        </h3>
        <ul className="flex flex-col">
          {people.map((agent) => {
            const activity = states[agent.id]?.activity ?? "idle";
            return (
              <li key={agent.id}>
                <button type="button" onClick={() => onPick(agent.id)} className="flex w-full items-center gap-3 rounded-md px-2 py-1.5 text-left text-sm transition-colors hover:bg-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">
                  <AgentAvatar agent={agent} activity={activity} />
                  <span className="min-w-0 flex-1 truncate">{agent.name}</span>
                  <span className={cn("text-xs text-muted-foreground", activity === "error" && "text-destructive")}>{absent.includes(agent.id) ? "offline" : ACTIVITY_LABEL[activity]}</span>
                </button>
              </li>
            );
          })}
        </ul>
        <a href={`${portalUrl}/settings/machines`} className={cn(textLink, "self-start")}>
          Rechner verbinden
        </a>
      </section>
    </Panel>
  );
}
