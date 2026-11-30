"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { cn } from "@ugur/core";
import { refreshOfficeBoard } from "../../actions";
import type { AgentEvent, OfficeBoard, OfficeRoom } from "../../types";
import { countByStatus, tasksInScope } from "../board/board";
import { TaskBoard } from "../board/TaskBoard";
import { Inspector } from "../inspector/Inspector";
import { InspectorContent } from "../inspector/InspectorContent";
import { needsOwner } from "../inspector/needsOwner";
import { Overview } from "../inspector/Overview";
import { useInspector } from "../inspector/useInspector";
import { PortalUrlProvider } from "../portal";
import { useOfficeSimulation } from "../world/useOfficeSimulation";
import { OfficeSidebar } from "./OfficeSidebar";
import { OfficeStage } from "./OfficeStage";
import { useOfficeLive } from "./useOfficeLive";
import { useOfficeScope } from "./useOfficeScope";

interface AgentOfficeProps {
  room: OfficeRoom;
  initialBoard: OfficeBoard;
  liveOrigin: string | null;
  portalUrl: string;
  /** Owner rights from the office session: autonomy and agent settings are editable. */
  canManage: boolean;
}

/** Live events after which the board data is stale. */
const WORK_EVENT = /^(task_|approval_|policy_|workflow_|agent_handoff$|local_implementation$|project_policy_changed$|message$|stopped$|error$)/;

/**
 * The office: scope menu, the world or the board in the middle, and the inspector beside it. Room and board data are
 * loaded once; scope (?project=) and selection (?select=) live in the address and only filter them in the browser.
 * Live work events refresh the board data in the background.
 */
export function AgentOffice({ room, initialBoard, liveOrigin, portalUrl, canManage }: AgentOfficeProps) {
  const { agents, projects } = room;
  const [scope, setScope] = useOfficeScope(projects);
  const { selection, tab, view, select, setTab, setView } = useInspector();
  const project = projects.find((entry) => entry.id === scope) ?? null;
  const title = project?.name ?? "Firma";

  const [board, setBoard] = useState(initialBoard);
  const [decided, setDecided] = useState<ReadonlySet<string>>(new Set());
  const refreshTimer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const reloadBoard = useCallback(() => {
    refreshOfficeBoard().then(setBoard, (error: unknown) => console.error("office board refresh failed", error));
  }, []);
  const handOff = useRef<(from: string, to: string) => void>(undefined);
  const onLiveEvent = useCallback(
    (event: AgentEvent) => {
      if (event.type === "agent_handoff" && typeof event.data?.from === "string" && typeof event.data.to === "string") handOff.current?.(event.data.from, event.data.to);
      if (!WORK_EVENT.test(event.type)) return;
      clearTimeout(refreshTimer.current);
      refreshTimer.current = setTimeout(reloadBoard, 1_200);
    },
    [reloadBoard],
  );
  useEffect(() => () => clearTimeout(refreshTimer.current), []);

  const { states, connected, loaded, presenceError } = useOfficeLive(agents, liveOrigin, room.presence, room.presenceError, onLiveEvent);
  const { simulation, team } = useOfficeSimulation(agents, states);
  useEffect(() => {
    handOff.current = (from, to) => simulation.handOff(from, to);
  }, [simulation]);

  // A decided approval leaves at once, not only with the next refresh.
  const current = useMemo(() => ({ ...board, approvals: board.approvals.filter((approval) => !decided.has(approval.id)) }), [board, decided]);
  const tasks = useMemo(() => tasksInScope(current.tasks, scope), [current.tasks, scope]);
  const counts = useMemo(() => countByStatus(tasks), [tasks]);
  const waiting = useMemo(() => needsOwner(current, scope), [current, scope]);
  const approvals = current.approvals.filter((approval) => !scope || !approval.projectId || approval.projectId === scope);

  const openBoard = useCallback(() => setView("board"), [setView]);
  const wallBoard = useMemo(() => ({ title, counts, onOpen: openBoard }), [title, counts, openBoard]);
  const selectAgent = useCallback((id: string) => select({ kind: "agent", id }), [select]);
  const selectedAgent = selection?.kind === "agent" ? selection.id : null;

  return (
    <PortalUrlProvider value={portalUrl}>
      <div className="flex h-dvh flex-col overflow-hidden md:flex-row">
        <OfficeSidebar projects={projects} portalUrl={portalUrl} scope={scope} onScopeChange={setScope} />

        <main className="flex min-h-0 min-w-0 flex-1 flex-col gap-4 overflow-y-auto p-3 sm:p-4 lg:flex-row lg:overflow-hidden">
          <section aria-label={view === "board" ? "Tafel" : "Büro"} className="flex min-w-0 shrink-0 flex-col gap-3 lg:min-h-0 lg:flex-1 lg:shrink">
            <div className="flex flex-wrap items-end justify-between gap-2">
              <div className="flex min-w-0 flex-col gap-0.5">
                <h1 className="truncate font-serif text-2xl">{title}</h1>
                <p className="text-xs text-muted-foreground">{project ? (project.repo ?? "Projekt ohne Repository") : "Alle Projekte. Für Arbeit am Code ein Projekt wählen."}</p>
              </div>
              <div className="flex items-center gap-3">
                <span role="status" aria-live="polite" className={cn("max-w-xs text-right text-xs", presenceError ? "text-destructive" : "text-muted-foreground")}>
                  {!liveOrigin ? "API nicht konfiguriert" : loaded ? (connected ? "live" : "Live-Verbindung getrennt") : (presenceError ?? "verbindet …")}
                </span>
                <div role="group" aria-label="Mitte" className="flex overflow-hidden rounded-md border border-border text-xs">
                  {(["world", "board"] as const).map((option) => (
                    <button key={option} type="button" aria-pressed={view === option} onClick={() => setView(option)} className={cn("px-3 py-1.5 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring", view === option ? "bg-primary text-primary-foreground" : "hover:bg-card")}>
                      {option === "world" ? "Büro" : "Tafel"}
                    </button>
                  ))}
                </div>
              </div>
            </div>

            {view === "board" ? (
              <div className="flex h-[70dvh] min-h-0 flex-col lg:h-auto lg:flex-1">
                <TaskBoard
                  tasks={tasks}
                  projects={projects}
                  company={scope === null}
                  onPickProject={setScope}
                  selectedId={selection?.kind === "task" ? selection.id : null}
                  deliveries={current.deliveries}
                  onSelectTask={(task) => select({ kind: "task", id: task.id })}
                />
              </div>
            ) : agents.length ? (
              <div className="h-[36rem] min-h-0 lg:h-auto lg:flex-1">
                <OfficeStage agents={agents} states={states} simulation={simulation} team={team} selectedId={selectedAgent} onSelect={selectAgent} fill board={wallBoard} />
              </div>
            ) : (
              <p className="text-sm text-muted-foreground">Noch keine Agenten konfiguriert.</p>
            )}
          </section>

          <Inspector
            selected={selection !== null}
            waiting={waiting.length}
            onClose={() => select(null)}
            overview={<Overview title={title} scope={scope} board={current} counts={counts} waiting={waiting} agents={agents} states={states} onSelect={select} />}
          >
            {selection ? (
              <InspectorContent
                selection={selection}
                tab={tab}
                view={view}
                title={title}
                scope={scope}
                board={current}
                tasks={tasks}
                approvals={approvals}
                projects={projects}
                agents={agents}
                states={states}
                canManage={canManage}
                onSelect={select}
                onTab={setTab}
                onView={setView}
                onDecided={(id) => setDecided((ids) => new Set(ids).add(id))}
                onChanged={reloadBoard}
              />
            ) : null}
          </Inspector>
        </main>
      </div>
    </PortalUrlProvider>
  );
}
