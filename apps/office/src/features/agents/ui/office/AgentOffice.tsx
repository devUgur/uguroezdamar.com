"use client";

import { useCallback, useMemo, useRef, useState, type ReactNode } from "react";
import { usePathname, useRouter } from "next/navigation";
import { Empty, EmptyDescription, EmptyHeader, EmptyTitle } from "@ugur/ui";
import type { OfficeBoard, OfficeRoom } from "../../types";
import { BoardDialog } from "../board/BoardDialog";
import { bubblesByPerson, withAsks } from "../bubbles/bubbles";
import { bubbleFilterOf } from "../bubbles/filter";
import { useSpeechBubbles } from "../bubbles/useSpeechBubbles";
import { CommandBar } from "../command/CommandBar";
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
import { useProjectTones } from "../projects/marks";
import type { ProjectAction } from "../projects/ProjectCard";
import { ProjectsDialog } from "../projects/ProjectsDialog";
import { ScopeSwitch } from "../projects/ScopeSwitch";
import { projectStates } from "../projects/summary";
import type { CameraApi } from "../world/CameraRig";
import type { Insets } from "../world/framing";
import { LiveFeedProvider } from "../stream/feed";
import { ApprovalStrip } from "../stream/ApprovalStrip";
import { LivePanel } from "../stream/LivePanel";
import { seatOf } from "./seats";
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
  /** The way to connect repositories; another feature brings it (app/(office)/layout.tsx). */
  connect?: ReactNode;
}

/** The bar with its distance to the edge: the camera keeps this strip free. */
const BAR = 56;

/**
 * The office like a game: the world fills the stage, and bar, board and inspector lie over it. Scope (?project=),
 * selection (?select=) and board (?view=board) live in the address and only filter loaded data in the browser.
 */
export function AgentOffice({ room, initialBoard, liveOrigin, canManage, connect = null }: AgentOfficeProps) {
  const { agents, projects } = room;
  // The office stays while one is in the chats, so that coming back loads nothing.
  const pathname = usePathname();
  const router = useRouter();
  const active = !/^\/(chat|settings)/.test(pathname);
  const [scope, setScope] = useOfficeScope(projects);
  const { selection, tab, view, select, setTab, setView } = useInspector();
  const [prefs, setPrefs] = useStagePrefs();
  const bubbleFilter = useMemo(() => bubbleFilterOf(prefs), [prefs]);
  // Known only with the seats, which come with the data; the bubbles ask at the moment somebody speaks.
  const [chosen, setChosen] = useState<string | null>(null);
  const speech = useSpeechBubbles(bubbleFilter, chosen);
  const { board, tasks, counts, waiting, tickets, approvals, people, states, absent, signs, simulation, team, live, feed, asks, reload, decide } = useOfficeData(room, initialBoard, liveOrigin, scope, speech.push, (delta, speaker) => speech.write(speaker, delta.text, delta.threadId));
  const [canDraw, giveUp] = useCanDraw();
  const [worldReady, setWorldReady] = useState(false);
  const markReady = useCallback(() => setWorldReady(true), []);
  // Behind the frosted board or settings the last frame stands still, so the blur costs nothing.
  const covered = view !== "world" || pathname.startsWith("/settings");
  const paused = pathname.startsWith("/chat") || (covered && worldReady);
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
  if (chosen !== selectedId) setChosen(selectedId);
  const bubbles = useMemo(
    () => (bubbleFilter ? withAsks(bubblesByPerson(speech.bubbles, bubbleFilter, selectedId, speech.writing), asks) : null),
    [bubbleFilter, speech.bubbles, speech.writing, selectedId, asks],
  );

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
  const openSeat = useCallback((id: string) => show({ kind: "seat", id }, "work"), [show]);
  const deskSigns = useMemo(() => ({ byOwner: signs, onOpen: openSeat }), [signs, openSeat]);
  const follow = selected && !absent.includes(selected.id) ? selected.id : null;
  const openBoard = useCallback(() => setView("board"), [setView]);
  const openServers = useCallback(() => router.push("/settings/machines"), [router]);
  const openProjects = useCallback(() => setView("projects"), [setView]);
  const tones = useProjectTones();
  const projectList = useMemo(() => projectStates(board, projects, tickets), [board, projects, tickets]);
  const projectWall = useMemo(
    () => ({ projects: projectList.map(({ project: { id, name }, open: count, running }) => ({ id, name, tone: tones[id] ?? 1, open: count, running })), activeId: scope, onOpen: openProjects }),
    [projectList, tones, scope, openProjects],
  );
  const work = useMemo(() => Object.fromEntries(Object.entries(tickets).map(([id, ticket]) => [id, ticket.projectId])), [tickets]);
  const wallBoard = useMemo(() => ({ title, counts, onOpen: openBoard }), [title, counts, openBoard]);
  const cover = useCallback((next: Partial<Insets>) => void Object.assign(insets.current, next), []);

  function act(action: PlaceAction) {
    if (action === "board") openBoard();
    else if (action === "projects") openProjects();
    else if (action === "machines" || action === "data") router.push(`/settings/${action}`);
    else show({ kind: action });
  }

  /** Something to do in one project: it becomes the scope, so everything that opens belongs to it. */
  function actIn(projectId: string, action: ProjectAction) {
    setScope(projectId);
    if (action === "board") return openBoard();
    if (action === "task") return show({ kind: "new-task" });
    if (action === "autonomy") return show({ kind: "autonomy" });
    setView("world");
    const lead = agents.find((agent) => agent.role === "ceo") ?? agents[0];
    if (lead) show({ kind: "agent", id: lead.id }, "chat");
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
      <LiveFeedProvider value={feed}>
      <StageLayout
        desktop={prefs ? desktop : null}
        open={open}
        width={prefs?.inspectorWidth ?? 0}
        onOpenChange={setOpen}
        onWidth={(inspectorWidth) => setPrefs({ inspectorWidth })}
        onCover={cover}
        world={
          agents.length ? (
            <OfficeWorld agents={people} states={states} simulation={simulation} team={team} selectedId={follow} onSelect={pick} onMenu={setClick} board={wallBoard} projects={projectWall} work={work} scope={scope} onServers={openServers} signs={deskSigns} camera={camera} insets={insets} prefs={prefs} canDraw={canDraw} paused={paused} onReady={markReady} onFailure={giveUp} bubbles={bubbles} />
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
              scope={<ScopeSwitch projects={projects} look="title" />}
              live={status}
              waiting={waiting.length}
              view={view}
              inspectorOpen={open}
              onView={setView}
              onInspector={() => setOpen(!open)}
              onWaiting={() => show(waiting.length === 1 ? (waiting[0]?.target ?? null) : null)}
            >
              <TeamMenu team={crew} scope={scope} simulation={simulation} onPick={pick} onAction={actOn} onOverview={() => {
                select(null);
                camera.current?.overview();
              }} />
              {prefs ? <ViewMenu prefs={prefs} canDraw={canDraw !== false} camera={camera} agents={people} onChange={setPrefs} /> : null}
            </TopBar>
          </div>
          {/* Bottom: places and camera left, the central input in the middle, the selection right. With the inspector open,
              its conversation is the input; on narrow screens the input takes a row of its own. */}
          <div className="absolute inset-x-3 bottom-3 flex flex-col gap-2 lg:grid lg:grid-cols-[1fr_minmax(0,40rem)_1fr] lg:items-end">
            <div className="pointer-events-auto order-2 flex flex-wrap items-end gap-2 lg:order-none">
              <PlacesMenu simulation={simulation} agents={people} camera={camera} onSelect={pick} onAction={act} />
              {prefs?.mode === "2d" || canDraw === false ? null : <CameraDock camera={camera} />}
            </div>
            {open || !agents.length ? (
              <span className="hidden lg:block" />
            ) : (
              <div className="order-1 flex w-full flex-col gap-2 lg:order-none">
                <ApprovalStrip asks={asks} people={people} selectedId={selectedId} onOpen={() => show({ kind: "approvals" })} />
                {selected && prefs?.stream ? <LivePanel key={selected.id} person={selected} seat={seatOf(board.seats, selected.id)} state={states[selected.id]} tasks={board.tasks} onOpen={() => actOn(selected.id, { kind: "open", tab: "log" })} onHide={() => setPrefs({ stream: false })} /> : null}
                <CommandBar agents={people} absent={absent} states={states} scope={scope} scopeSwitch={<ScopeSwitch projects={projects} look="chip" />} selectedAgent={selectedId} onOpenChat={(id) => actOn(id, { kind: "open", tab: "chat" })} onSent={reload} />
              </div>
            )}
            <div className="order-3 flex justify-end empty:hidden lg:order-none">
              {open ? null : <InspectorPill agent={selected} state={selected ? states[selected.id] : undefined} ticket={selected ? tickets[selected.id]?.title : undefined} onOpen={() => setOpen(true)} />}
            </div>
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
        <ProjectsDialog
          open={view === "projects"}
          onOpenChange={(next) => setView(next ? "projects" : "world")}
          container={stage}
          states={projectList}
          scope={scope}
          people={people}
          connect={connect}
          onScope={(next) => {
            setScope(next);
            setView("world");
          }}
          onAction={actIn}
        />
      </StageLayout>
      </LiveFeedProvider>
    </Portraits>
  );
}
