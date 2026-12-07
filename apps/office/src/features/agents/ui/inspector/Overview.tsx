"use client";

import Link from "next/link";
import { memo, type ReactNode } from "react";
import { cn } from "@ugur/core";
import { ActivityIcon, ChartColumnIcon, ChevronRightIcon, LightbulbIcon, ListTodoIcon, MonitorIcon, ShieldCheckIcon, SlidersHorizontalIcon, type LucideIcon } from "lucide-react";
import { usd } from "@/src/lib/format";
import type { AgentSummary, OfficeBoard, OfficeScope } from "../../types";
import { COLUMNS, type StatusCounts } from "../board/board";
import { AgentAvatar } from "../hud/AgentAvatar";
import { phaseOf } from "../initiatives/phase";
import { ACTIVITY_LABEL, type AgentLiveState } from "../office/agentState";
import { LEVEL_LABEL } from "../office/autonomy";
import { groupTitle, Panel, rowButton, rowList } from "./frame";
import type { OwnerItem } from "./needsOwner";
import { RunningNow } from "./RunningNow";
import { WaitingList } from "./WaitingList";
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

interface AreaProps {
  icon: LucideIcon;
  title: string;
  text: ReactNode;
  value?: ReactNode;
  alert?: boolean;
  onOpen: () => void;
}

/** One area of the office as a row: what it is, how it stands, and the way in. */
function Area({ icon: Icon, title, text, value, alert = false, onOpen }: AreaProps) {
  return (
    <li>
      <button type="button" onClick={onOpen} className={cn(rowButton, "flex-row items-center gap-3 py-2")}>
        <Icon aria-hidden className="size-4 shrink-0 text-muted-foreground" />
        <span className="grid min-w-0 flex-1">
          <span className="text-sm">{title}</span>
          <span className="truncate text-xs text-muted-foreground">{text}</span>
        </span>
        {value !== undefined ? <span className={cn("shrink-0 font-mono text-xs", alert ? "text-destructive" : "text-muted-foreground")}>{value}</span> : null}
        <ChevronRightIcon aria-hidden className="size-4 shrink-0 text-muted-foreground" />
      </button>
    </li>
  );
}

/** The inspector without a selection: what needs Ugur, what runs, then every area of the office as a way in. */
export const Overview = memo(function Overview({ title, scope, board, counts, waiting, agents, people, absent, states, onSelect, onPick }: OverviewProps) {
  const { usage, policies, seats } = board;
  const spend = usage ? (scope ? (usage.byProject[scope] ?? { costUsd: 0, calls: 0 }) : usage) : null;
  const open = COLUMNS.filter((column) => column.status !== "done").reduce((sum, column) => sum + counts[column.status], 0);
  const initiatives = board.initiatives.filter((initiative) => scope === null || initiative.projectId === scope);
  const approvals = waiting.filter((item) => item.target.kind === "approvals").length;
  const level = policies && scope ? (policies.projects.find((project) => project.projectId === scope)?.level ?? policies.defaultLevel) : null;
  const levels = policies && !scope ? policies.levels.map((entry) => ({ level: entry, count: policies.projects.filter((project) => project.level === entry).length })).filter((entry) => entry.count) : [];
  const online = seats.filter((seat) => seat.status === "online").length;

  return (
    <Panel title="Überblick" kicker={title}>
      <WaitingList items={waiting} scope={scope} agents={agents} onSelect={onSelect} />
      <RunningNow board={board} scope={scope} agents={agents} onSelect={onSelect} />

      <section aria-labelledby="inspector-areas" className="flex flex-col gap-2">
        <div className="flex flex-col gap-0.5">
          <h3 id="inspector-areas" className={groupTitle}>
            Bereiche
          </h3>
          {/* How the office hangs together, so every notice above has a place to come from. */}
          <p className="text-xs text-muted-foreground">Ein Projekt hat Vorhaben, ein Vorhaben wird zu Tickets, Agenten arbeiten die Tickets ab. Was sie nicht allein dürfen oder wissen, landet oben bei dir.</p>
        </div>
      <ul className={rowList}>
        <Area
          icon={ListTodoIcon}
          title="Arbeit"
          text={COLUMNS.filter((column) => counts[column.status] && column.status !== "done").map((column) => `${column.label} ${counts[column.status]}`).join(" · ") || "nichts offen"}
          value={open}
          alert={counts.blocked > 0}
          onOpen={() => onSelect({ kind: "work" })}
        />
        <Area icon={LightbulbIcon} title="Vorhaben" text={initiatives[0] ? `${initiatives[0].title} · ${phaseOf(initiatives[0]).text}` : "Beschreibe, was entstehen soll"} value={initiatives.length} onOpen={() => onSelect({ kind: "initiatives" })} />
        <Area icon={ShieldCheckIcon} title="Freigaben" text={approvals ? "warten auf dich" : "keine offen"} value={approvals} alert={approvals > 0} onOpen={() => onSelect({ kind: "approvals" })} />
        <Area icon={SlidersHorizontalIcon} title="Berechtigungen" text={!policies ? "nicht lesbar" : level ? LEVEL_LABEL[level] : levels.map((entry) => `${LEVEL_LABEL[entry.level]} ${entry.count}`).join(" · ") || "keine Projekte"} onOpen={() => onSelect({ kind: "autonomy" })} />
        <Area icon={ActivityIcon} title="Verlauf" text="Jeder Schritt aller Agenten, live, mit Tokens" onOpen={() => onSelect({ kind: "activity" })} />
        <Area icon={ChartColumnIcon} title="Verbrauch heute" text={spend && usage ? `${spend.calls} Aufrufe · ${usage.running} Läufe aktiv` : "nicht lesbar"} value={spend ? usd(spend.costUsd) : "–"} onOpen={() => onSelect({ kind: "usage" })} />
      </ul>
      </section>

      <section aria-labelledby="inspector-team" className="flex flex-col gap-2">
        <h3 id="inspector-team" className={groupTitle}>
          Team
        </h3>
        <ul className={rowList}>
          {people.map((person) => {
            const activity = states[person.id]?.activity ?? "idle";
            const away = absent.includes(person.id);
            return (
              <li key={person.id}>
                <button type="button" onClick={() => onPick(person.id)} className={cn(rowButton, "flex-row items-center gap-3 py-1.5")}>
                  <AgentAvatar agent={person} activity={away ? undefined : activity} className={cn(away && "opacity-60")} />
                  <span className="min-w-0 flex-1 truncate text-sm">{person.name}</span>
                  <span className={cn("text-xs text-muted-foreground", activity === "error" && "text-destructive")}>{away ? "offline" : ACTIVITY_LABEL[activity]}</span>
                </button>
              </li>
            );
          })}
        </ul>
        <Link href="/settings/machines" className="flex items-center gap-2 self-start rounded-sm text-xs text-muted-foreground hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">
          <MonitorIcon aria-hidden className="size-3.5" />
          {seats.length ? `${online} von ${seats.length} Plätzen online` : "Rechner"} · verbinden
        </Link>
      </section>
    </Panel>
  );
});
