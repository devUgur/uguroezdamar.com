"use client";

import { useCallback, useMemo, useRef, useState } from "react";
import { usePathname } from "next/navigation";
import { Empty, EmptyDescription, EmptyHeader, EmptyTitle } from "@ugur/ui";
import type { OfficeBoard, OfficeRoom } from "../../types";
import { BoardDialog } from "../board/BoardDialog";
import { Portraits } from "../hud/AgentAvatar";
import { NO_FILTER } from "../board/filter";
import { CameraDock } from "../hud/CameraDock";
import { FigureMenu, type FigureClick } from "../hud/FigureMenu";
import { InspectorPill } from "../hud/InspectorPill";
import { OfficeWorld, useCanDraw } from "../hud/OfficeWorld";
import { PlacesMenu, type PlaceAction } from "../hud/PlacesMenu";
import { StageLayout } from "../hud/StageLayout";
import { TeamMenu } from "../hud/TeamMenu";
import { TopBar, type LiveStatus } from "../hud/TopBar";
import { usePortraits } from "../hud/usePortraits";
import { useStagePrefs } from "../hud/useStagePrefs";
import { ViewMenu } from "../hud/ViewMenu";
import { InspectorContent } from "../inspector/InspectorContent";
import { Overview } from "../inspector/Overview";
import type { AgentTab, Selection } from "../inspector/selection";
import { useDesktop } from "../inspector/useDesktop";
import { useInspector } from "../inspector/useInspector";
import type { CameraApi } from "../world/CameraRig";
import type { Insets } from "../world/framing";
import { useCompanion } from "./useCompanion";
import { useOfficeActions } from "./useOfficeActions";
import { useOfficeData } from "./useOfficeData";
import { useOfficeScope } from "./useOfficeScope";

interface AgentOfficeProps {
  room: OfficeRoom;
  initialBoard: OfficeBoard;
  liveOrigin: string | null;
  /** Owner rights from the office session: autonomy and agent settings are editable. */
  canManage: boolean;
}

/** The bar with its distance to the edge: the camera keeps this strip free. */
const BAR = 56;

/**
 * The office like a game: the world fills the stage, and bar, board and inspector lie over it. Scope (?project=),
 * selection (?select=) and board (?view=board) live in the address and only filter loaded data in the browser.
 */
export function AgentOffice({ room, initialBoard, liveOrigin, canManage }: AgentOfficeProps) {
  const { agents, projects } = room;
  // The office stays while one is in the chats, so that coming back loads nothing.
  const active = !usePathname().startsWith("/chat");
  const [scope] = useOfficeScope(projects);
  const { selection, tab, view, select, setTab, setView } = useInspector();
  const { board, tasks, counts, waiting, tickets, approvals, people, states, absent, signs, simulation, team, live, reload, decide } = useOfficeData(room, initialBoard, liveOrigin, scope);
  const [prefs, setPrefs] = useStagePrefs();
  const [canDraw, giveUp] = useCanDraw();
  const [worldReady, setWorldReady] = useState(false);
  const markReady = useCallback(() => setWorldReady(true), []);
  const desktop = useDesktop();
  // The developer behind the seats is no figure, but the author of tickets: his face is needed too.
  const everybody = useMemo(() => [...people, ...agents.filter((agent) => !people.includes(agent))], [people, agents]);
  const portraits = usePortraits(everybody, worldReady);
  const camera = useRef<CameraApi | null>(null);
  const insets = useRef<Insets>({ top: BAR, left: 0, right: 0 });
  const [filter, setFilter] = useState(NO_FILTER);
  const [click, setClick] = useState<FigureClick | null>(null);
  const [stage, setStage] = useState<HTMLElement | null>(null);
  // A link to something opens it; on the phone the sheet otherwise waits until it is asked for.
  const [sheet, setSheet] = useState(selection !== null);

  const project = projects.find((entry) => entry.id === scope) ?? null;
  const title = project?.name ?? "Firma";
  const open = desktop ? (prefs?.inspectorOpen ?? false) : sheet && active;
  const selectedId = useCompanion(selection, board.seats);
  const selected = people.find((person) => person.id === selectedId) ?? null;

  const setOpen = useCallback((next: boolean) => (desktop ? setPrefs({ inspectorOpen: next }) : setSheet(next)), [desktop, setPrefs]);
  /** Something to read: the inspector shows it. Choosing somebody in the world only moves the camera there. */
  const show = useCallback(
    (next: Selection | null, nextTab?: AgentTab) => {
      select(next, nextTab);
      setOpen(true);
    },
    [select, setOpen],
  );
  const showTickets = useCallback(
    (agentId: string) => {
      setFilter({ ...NO_FILTER, agents: [agentId] });
      setView("board");
    },
    [setView],
  );
  const { team: crew, pick, act: actOn } = useOfficeActions({ people, states, seats: board.seats, absent, tickets, selectedId, simulation, camera, select, show, showTickets });
  const openSeat = useCallback((id: string) => show({ kind: "seat", id }), [show]);
  const deskSigns = useMemo(() => ({ byOwner: signs, onOpen: openSeat }), [signs, openSeat]);
  const follow = selected && !absent.includes(selected.id) ? selected.id : null;
  const openBoard = useCallback(() => setView("board"), [setView]);
  const wallBoard = useMemo(() => ({ title, counts, onOpen: openBoard }), [title, counts, openBoard]);
  const cover = useCallback((next: Partial<Insets>) => void Object.assign(insets.current, next), []);

  function act(action: PlaceAction) {
    if (action === "board") openBoard();
    else show({ kind: action });
  }

  const status: LiveStatus = !liveOrigin
    ? { tone: "quiet", label: "API nicht konfiguriert" }
    : live.presenceError
      ? { tone: "error", label: live.presenceError }
      : live.loaded && live.connected
        ? { tone: "live", label: "Live verbunden" }
        : { tone: "quiet", label: live.loaded ? "Live-Verbindung getrennt" : "Verbindet …" };

  return (
    <Portraits value={portraits}>
      <StageLayout
        desktop={prefs ? desktop : null}
        open={open}
        width={prefs?.inspectorWidth ?? 0}
        onOpenChange={setOpen}
        onWidth={(inspectorWidth) => setPrefs({ inspectorWidth })}
        onCover={cover}
        world={
          agents.length ? (
            <OfficeWorld agents={people} states={states} simulation={simulation} team={team} selectedId={follow} onSelect={pick} onMenu={setClick} board={wallBoard} signs={deskSigns} camera={camera} insets={insets} prefs={prefs} canDraw={canDraw} paused={!active} onReady={markReady} onFailure={giveUp} />
          ) : (
            <Empty className="h-full">
              <EmptyHeader>
                <EmptyTitle>Noch niemand da</EmptyTitle>
                <EmptyDescription>Noch keine Agenten konfiguriert.</EmptyDescription>
              </EmptyHeader>
            </Empty>
          )
        }
        inspector={
          selection ? (
            <InspectorContent
              selection={selection}
              tab={tab}
              title={title}
              scope={scope}
              board={board}
              tasks={tasks}
              approvals={approvals}
              projects={projects}
              agents={agents}
              people={people}
              team={crew}
              states={live.states}
              canManage={canManage}
              onSelect={show}
              onTab={setTab}
              onBoard={openBoard}
              onAction={actOn}
              onDecided={decide}
              onChanged={reload}
            />
          ) : (
            <Overview title={title} scope={scope} board={board} counts={counts} waiting={waiting} agents={agents} people={people} states={states} absent={absent} onSelect={show} onPick={pick} />
          )
        }
      >
        <div ref={setStage} className="absolute inset-0">
          <div className="relative z-10 p-3">
            <TopBar
              title={title}
              subtitle={project ? (project.repo ?? "Projekt ohne Repository") : "Alle Projekte. Für Arbeit am Code ein Projekt wählen."}
              live={status}
              waiting={waiting.length}
              boardOpen={view === "board"}
              inspectorOpen={open}
              onBoard={() => setView(view === "board" ? "world" : "board")}
              onInspector={() => setOpen(!open)}
              onWaiting={() => show(waiting.length === 1 ? (waiting[0]?.target ?? null) : null)}
            >
              <TeamMenu team={crew} simulation={simulation} onPick={pick} onAction={actOn} onOverview={() => {
                select(null);
                camera.current?.overview();
              }} />
              {prefs ? <ViewMenu prefs={prefs} canDraw={canDraw !== false} camera={camera} onChange={setPrefs} /> : null}
            </TopBar>
          </div>
          <div className="absolute inset-x-3 bottom-3 flex flex-wrap items-end justify-between gap-2">
            <div className="pointer-events-auto flex flex-wrap gap-2">
              <PlacesMenu simulation={simulation} agents={people} camera={camera} onSelect={pick} onAction={act} />
              {prefs?.mode === "2d" || canDraw === false ? null : <CameraDock camera={camera} />}
            </div>
            {open ? null : <InspectorPill agent={selected} state={selected ? states[selected.id] : undefined} ticket={selected ? tickets[selected.id]?.title : undefined} onOpen={() => setOpen(true)} />}
          </div>
        </div>
        <FigureMenu click={click} facts={crew.find(({ person }) => person.id === click?.id) ?? null} onAction={(action) => click && actOn(click.id, action)} onClose={() => setClick(null)} />
        <BoardDialog
          open={view === "board"}
          onOpenChange={(next) => setView(next ? "board" : "world")}
          container={stage}
          title={title}
          tasks={tasks}
          projects={projects}
          agents={agents}
          company={scope === null}
          deliveries={board.deliveries}
          selectedId={selection?.kind === "task" ? selection.id : null}
          filter={filter}
          onFilter={setFilter}
          onSelect={show}
        />
      </StageLayout>
    </Portraits>
  );
}
