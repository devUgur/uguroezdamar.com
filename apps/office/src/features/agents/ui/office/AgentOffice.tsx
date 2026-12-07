"use client";

import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { usePathname, useRouter } from "next/navigation";
import { cn } from "@ugur/core";
import { Empty, EmptyDescription, EmptyHeader, EmptyTitle, StageBackdrop, toast, useIsMobile } from "@ugur/ui";
import { MODE, type Mode } from "@/src/lib/mode";
import { useSettingsShown } from "@/src/lib/settingsShown";
import { DRAWER_MS } from "@/src/ui/menuFrame";
import { useStage } from "@/src/ui/stage";
import { equipmentOf, type OfficeOutside } from "../../links";
import type { AgentEvent, OfficeBoard, OfficeRoom } from "../../types";
import { BoardDialog } from "../board/BoardDialog";
import { bubblesByPerson, goalOf, withAsks, type ShownBubble } from "../bubbles/bubbles";
import { useDoing } from "../bubbles/useDoing";
import { NowList, type NowTarget } from "../hud/NowList";
import { bubbleFilterOf } from "../bubbles/filter";
import { useSettle } from "../bubbles/useSettle";
import { useSpeechBubbles } from "../bubbles/useSpeechBubbles";
import { ChatsDialog } from "../chat/ChatsDialog";
import { openThread } from "../chat/ThreadLink";
import { Portraits } from "../hud/AgentAvatar";
import { NO_FILTER } from "../board/filter";
import { CameraDock } from "../hud/CameraDock";
import { FigureMenu, type FigureClick } from "../hud/FigureMenu";
import type { AgentAction } from "../hud/AgentActions";
import { InspectorPill } from "../hud/InspectorPill";
import { LinkMenu } from "../hud/LinkMenu";
import { OfficeWorld, useCanDraw } from "../hud/OfficeWorld";
import { PlacesMenu, type PlaceAction } from "../hud/PlacesMenu";
import { StageLayout } from "../hud/StageLayout";
import { TeamMenu } from "../hud/TeamMenu";
import { TopBar, type LiveStatus } from "../hud/TopBar";
import { usePortraits } from "../hud/usePortraits";
import { useStagePrefs } from "../hud/useStagePrefs";
import { ViewMenu } from "../hud/ViewMenu";
import { CommandDock } from "../work/CommandDock";
import { InspectorContent } from "../inspector/InspectorContent";
import { Overview } from "../inspector/Overview";
import { parseSelection, type AgentTab, type Selection } from "../inspector/selection";
import { useDesktop } from "../inspector/useDesktop";
import { setView, useInspector } from "../inspector/useInspector";
import { useProjectTones } from "../projects/marks";
import { setProjectMode } from "../../actions";
import type { ProjectAction } from "../projects/ProjectCard";
import { ProjectsDialog } from "../projects/ProjectsDialog";
import { ScopeSwitch } from "../projects/ScopeSwitch";
import { projectStates } from "../projects/summary";
import type { CameraApi } from "../world/CameraRig";
import type { Insets } from "../world/framing";
import { holdWorld } from "../world/hold";
import { LiveFeedProvider } from "../stream/feed";
import { ApprovalStrip } from "../stream/ApprovalStrip";
import { LivePanel } from "../stream/LivePanel";
import { seatOf } from "./seats";
import { useEvent } from "./useEvent";
import { useCompanion } from "./useCompanion";
import { useDesk } from "./useDesk";
import { useLinger } from "./useLinger";
import { reasonsOf } from "./reasons";
import { useOfficeActions } from "./useOfficeActions";
import { useTalkInWorld } from "../talk/presence";
import { useOfficeData } from "./useOfficeData";
import { useOfficeScope } from "./useOfficeScope";
import { useOfficeEquipment } from "./useOfficeEquipment";

interface AgentOfficeProps {
  room: OfficeRoom;
  initialBoard: OfficeBoard;
  /** Tool servers and MCP devices: they stand in the yards around the building. */
  outside: OfficeOutside;
  liveOrigin: string | null;
  /** Owner rights from the office session: autonomy and agent settings are editable. */
  canManage: boolean;
  /** The way to connect repositories; another feature brings it (app/(office)/layout.tsx). */
  connect?: ReactNode;
}

/** The bar with its distance to the edge: the camera keeps this strip free. */
const BAR = 56;
/**
 * How a part of the bottom row comes and goes: in with a long, soft glide from its own edge, out quickly towards it.
 * Only opacity and translate change, which the browser moves without the main thread. Reduced motion only fades.
 */
function glide(away: boolean, from: "right" | "below", delay: "delay-0" | "delay-75"): string {
  const off = from === "right" ? "translate-x-[calc(100%+var(--stage-edge))]" : "translate-y-[calc(100%+var(--stage-edge))]";
  return cn(
    "transition-[opacity,translate] motion-reduce:translate-none motion-reduce:transition-opacity",
    away ? cn(off, "opacity-0 duration-200 ease-in") : cn("duration-500 ease-glide", delay),
  );
}
/** As long as a drawer from below takes to slide away, and the moment after it in which its content goes. */
const DRAWER_GONE_MS = DRAWER_MS + 60;

/**
 * The office like a game: the world fills the stage, and bar, board and inspector lie over it. Scope (?project=),
 * selection (?select=) and board (?view=board) live in the address and only filter loaded data in the browser.
 */
export function AgentOffice({ room, initialBoard, outside, liveOrigin, canManage, connect = null }: AgentOfficeProps) {
  const { agents, projects } = room;
  // The office stays while one is in the settings, so that coming back loads nothing.
  const pathname = usePathname();
  const router = useRouter();
  const active = !pathname.startsWith("/settings");
  const [scope, setScope] = useOfficeScope(projects);
  const { selection, tab, view, threadId, select, setTab, setThread } = useInspector();
  const [prefs, setPrefs] = useStagePrefs();
  // Written anew only when the filter says something else: every other preference leaves the world alone.
  const bubbleKey = JSON.stringify(bubbleFilterOf(prefs));
  const bubbleFilter = useMemo(() => JSON.parse(bubbleKey) as ReturnType<typeof bubbleFilterOf>, [bubbleKey]);
  // Known only with the seats, which come with the data; the bubbles ask at the moment somebody speaks.
  const [chosen, setChosen] = useState<string | null>(null);
  const speech = useSpeechBubbles(bubbleFilter, chosen);
  // What everybody does now, for the list "Gerade aktiv": fed by the same events, whatever the bubbles show.
  const now = useDoing();
  const { push: pushSpeech, write: writeSpeech } = speech;
  const { push: pushDoing, write: writeDoing } = now;
  const onEvent = useCallback((event: AgentEvent, speaker: string | null) => {
    pushSpeech(event, speaker);
    pushDoing(event, speaker);
  }, [pushSpeech, pushDoing]);
  const onDelta = useCallback((delta: { text: string; threadId?: string }, speaker: string) => {
    writeSpeech(speaker, delta.text, delta.threadId);
    writeDoing(speaker, delta.threadId);
  }, [writeSpeech, writeDoing]);
  const { board, tasks, counts, waiting, tickets, approvals, people, states, absent, signs, simulation, team, live, feed, asks, reload, decide } = useOfficeData(room, initialBoard, liveOrigin, scope, onEvent, onDelta, equipmentOf(projects, outside));
  // Somebody who stopped working no longer does what its last lines say.
  useSettle(states, speech.rest);
  const [canDraw, giveUp] = useCanDraw();
  const [worldReady, setWorldReady] = useState(false);
  const markReady = useCallback(() => setWorldReady(true), []);
  // Windows lie over the world, side by side; on a phone one menu at a time. The world goes on beneath them.
  const phone = useIsMobile();
  const desk = useDesk({ windowed: !phone, active, view });
  // On a phone a menu is a drawer from below, the settings too; closing it, it still slides away. Only once it has gone
  // does what lay beneath come back, one after the other and not into the moving drawer: the world goes on, the row
  // fades in.
  const settings = useSettingsShown();
  const drawer = useLinger(phone && (desk.visible || settings), DRAWER_GONE_MS);
  // Wider, the settings are a window and the address says when they are gone.
  const covered = desk.visible || drawer || (!active && !phone);
  // It covers the world from the bar to the edge: the world stands still beneath, and the drawer moves alone.
  useEffect(() => {
    holdWorld("menu", drawer);
    return () => holdWorld("menu", false);
  }, [drawer]);
  const desktop = useDesktop();
  // The developer behind the seats is no figure, but the author of tickets: his face is needed too.
  const everybody = useMemo(() => [...people, ...agents.filter((agent) => !people.includes(agent))], [people, agents]);
  const portraits = usePortraits(everybody, worldReady);
  const camera = useRef<CameraApi | null>(null);
  const insets = useRef<Insets>({ top: BAR, left: 0, right: 0 });
  const [filter, setFilter] = useState(NO_FILTER);
  const [click, setClick] = useState<FigureClick | null>(null);
  // The settings lie on it too (features/settings).
  const { element: stage, setElement: setStage } = useStage();
  // A link to something opens it; on the phone the sheet otherwise waits until it is asked for.
  const [sheet, setSheet] = useState(false);
  useEffect(() => {
    // The address is known only in the browser.
    if (parseSelection(new URLSearchParams(window.location.search))) setSheet(true);
  }, []);

  const project = projects.find((entry) => entry.id === scope) ?? null;
  const title = project?.name ?? "Firma";
  const open = desktop ? (prefs?.inspectorOpen ?? false) : sheet && active && view !== "chats";
  // The drawer from below lies over the whole bottom row: what would show beside it only gets in the way, and comes
  // back once the drawer has gone.
  const sheetShown = useLinger(open && !desktop, DRAWER_GONE_MS);
  const docked = covered || sheetShown;
  const selectedId = useCompanion(selection, board.seats);
  const selected = people.find((person) => person.id === selectedId) ?? null;
  if (chosen !== selectedId) setChosen(selectedId);
  const bubbles = useMemo(
    () => (bubbleFilter ? withAsks(bubblesByPerson(speech.bubbles, bubbleFilter, selectedId), asks, bubbleFilter.compact) : null),
    [bubbleFilter, speech.bubbles, selectedId, asks],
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
    [],
  );
  // Why whoever is free has no work (masterplan R3): at the figure under the pointer, in the team menu and the inspector.
  const reasons = useMemo(() => reasonsOf(people, board.seats, board.waits ?? null, scope), [people, board.seats, board.waits, scope]);
  const { team: crew, pick, act: actOn } = useOfficeActions({ people, states, seats: board.seats, absent, tickets, reasons, selectedId, simulation, camera, follow: prefs?.cameraFollow ?? true, select, show, showTickets });
  useTalkInWorld(simulation, pick);
  const openSeat = useCallback((id: string) => show({ kind: "seat", id }, "work"), [show]);
  const deskSigns = useMemo(() => ({ byOwner: signs, onOpen: openSeat }), [signs, openSeat]);
  const follow = selected && !absent.includes(selected.id) ? selected.id : null;
  const openBoard = useCallback(() => setView("board"), []);
  // A free rack: the place to connect a service.
  const openServers = useCallback(() => router.push("/settings/tools"), [router]);
  const openProjects = useCallback(() => setView("projects"), []);
  const tones = useProjectTones();
  const projectList = useMemo(() => projectStates(board, projects, tickets), [board, projects, tickets]);
  const projectWall = useMemo(
    () => ({ projects: projectList.map(({ project: { id, name }, open: count, running }) => ({ id, name, tone: tones[id] ?? 1, open: count, running })), activeId: scope, onOpen: openProjects }),
    [projectList, tones, scope, openProjects],
  );
  const loads = useMemo(() => Object.fromEntries(projectList.map(({ project, open: count, running }) => [project.id, { open: count, running }])), [projectList]);
  const { equipment, menu: linkMenu } = useOfficeEquipment({ plan: simulation.plan, projects, loads, tones, outside, seats: board.seats, camera, onInspect: openSeat });
  const work = useMemo(() => Object.fromEntries(Object.entries(tickets).map(([id, ticket]) => [id, ticket.projectId])), [tickets]);
  const wallBoard = useMemo(() => ({ title, counts, onOpen: openBoard }), [title, counts, openBoard]);
  const cover = useCallback((next: Partial<Insets>) => void Object.assign(insets.current, next), []);

  const act = useEvent((action: PlaceAction) => {
    if (action === "board") openBoard();
    else if (action === "projects") openProjects();
    else if (action === "machines" || action === "tools" || action === "models" || action === "data") router.push(`/settings/${action}`);
    else show({ kind: action });
  });

  /** Something to do in one project: it becomes the scope, so everything that opens belongs to it. */
  const actIn = useEvent((projectId: string, action: ProjectAction) => {
    setScope(projectId);
    if (action === "board") return openBoard();
    if (action === "task") return show({ kind: "new-task" });
    if (action === "work") return show({ kind: "send-work" });
    if (action === "autonomy") return show({ kind: "autonomy" });
    setView("world");
    const lead = agents.find((agent) => agent.role === "ceo") ?? agents[0];
    if (lead) show({ kind: "agent", id: lead.id }, "chat");
  });
  /** How a project runs, picked at its card; the board hears of the change by itself (useOfficeData). */
  const setMode = useEvent(async (projectId: string, mode: Mode) => {
    const result = await setProjectMode(projectId, mode);
    if (result.ok) toast.success(`Betriebsart: ${MODE[mode].label}.`);
    else toast.error(result.error ?? "Die Betriebsart konnte nicht gespeichert werden.");
    reload();
  });
  const enter = useEvent((next: string | null) => {
    setScope(next);
    setView("world");
  });
  const seeAll = useEvent(() => {
    select(null);
    camera.current?.overview();
  });
  const openInspector = useEvent(() => setOpen(true));
  const openApprovals = useEvent(() => show({ kind: "approvals" }));
  const openInitiative = useEvent((id: string) => show({ kind: "initiative", id }));
  const openLogOf = useEvent((id: string) => actOn(id, { kind: "open", tab: "log" }));
  const openLog = useEvent(() => selected && actOn(selected.id, { kind: "open", tab: "log" }));
  const hideStream = useEvent(() => setPrefs({ stream: false }));
  const hideNow = useEvent(() => setPrefs({ nowList: false }));
  /** A bubble or a row of "Gerade aktiv" leads where it is about: the approvals, the conversation, or the history. */
  const openTarget = useEvent(({ personId, goal, threadId }: NowTarget) => {
    if (goal === "approvals") openApprovals();
    else if (goal === "thread" && threadId) openThread(threadId);
    else openLogOf(personId);
  });
  const openBubble = useEvent((bubble: ShownBubble) => openTarget({ personId: bubble.agentId, goal: goalOf(bubble), threadId: bubble.threadId ?? null }));
  const closeFigure = useEvent(() => setClick(null));
  const actOnFigure = useEvent((action: AgentAction) => click && actOn(click.id, action));
  const here = useMemo(() => <ScopeSwitch projects={projects} look="title" />, [projects]);
  const chip = useMemo(() => <ScopeSwitch projects={projects} look="chip" />, [projects]);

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
            <OfficeWorld agents={people} states={states} simulation={simulation} team={team} selectedId={follow} onSelect={pick} onMenu={setClick} board={wallBoard} projects={projectWall} work={work} reasons={reasons} scope={scope} onServers={openServers} equipment={equipment} signs={deskSigns} camera={camera} insets={insets} prefs={prefs} canDraw={canDraw} onReady={markReady} onFailure={giveUp} bubbles={bubbles} onBubble={openBubble} />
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
        <div ref={setStage} className="@container/stage absolute inset-0 overflow-hidden">
          <div className="relative z-10 p-(--stage-edge)">
            <TopBar
              scope={here}
              live={status}
              waiting={waiting.length}
              windows={desk.docks}
              inspectorOpen={open}
              onWindow={desk.dock}
              onInspector={() => setOpen(!open)}
              onWaiting={() => {
                const only = waiting.length === 1 ? waiting[0]?.target : undefined;
                if (only?.kind === "thread") openThread(only.id);
                else show(only ?? null);
              }}
            >
              <TeamMenu team={crew} scope={scope} simulation={simulation} onPick={pick} onAction={actOn} onOverview={seeAll} />
              {prefs ? <ViewMenu prefs={prefs} canDraw={canDraw !== false} camera={camera} agents={people} onChange={setPrefs} /> : null}
            </TopBar>
            {/* Under the bar: on the left who works on what right now, on the right who is selected, the way to the
                inspector, where it opens. Both step aside while a window is to be seen, as the row at the bottom does:
                they would lie over the window. */}
            {sheetShown ? null : (
              <div
                inert={covered}
                className={cn(
                  "pointer-events-none mt-2 flex items-start gap-2 transition-[opacity,translate] duration-300 ease-out motion-reduce:transition-none",
                  covered && "-translate-y-2 opacity-0 *:pointer-events-none!",
                )}
              >
                {prefs?.nowList && !phone ? <NowList people={people} states={states} doing={now.doing} asks={asks} onOpen={openTarget} onHide={hideNow} /> : null}
                {open ? null : (
                  <div className="ml-auto flex">
                    <InspectorPill agent={selected} state={selected ? states[selected.id] : undefined} ticket={selected ? tickets[selected.id]?.title : undefined} onOpen={openInspector} />
                  </div>
                )}
              </div>
            )}
          </div>
          {/* A menu takes the place of this row for as long as it is open. Bottom: places and camera upright on the right
              edge, the central input below them across the bottom; where the stage is wide, both share one row. With the
              inspector open beside the world its conversation is the input; as a drawer from below it covers this row,
              which then steps aside. */}
          <div
            inert={docked}
            className={cn(
              "absolute inset-x-(--stage-edge) bottom-(--stage-edge) grid grid-cols-[auto_minmax(0,1fr)_auto] items-end gap-2 @5xl/stage:grid-cols-[1fr_minmax(0,42rem)_1fr]",
              docked && "pointer-events-none",
            )}
          >
            {/* Each part comes from its own edge: places and camera from the right, the input from below, a moment later. */}
            <div className={cn("pointer-events-auto col-start-3 row-start-1 flex flex-col items-end gap-2 justify-self-end", glide(docked, "right", "delay-0"))}>
              <PlacesMenu simulation={simulation} agents={people} camera={camera} onSelect={pick} onAction={act} />
              {prefs?.mode === "2d" || canDraw === false ? null : <CameraDock camera={camera} />}
            </div>
            {/* Beside the world the inspector's conversation is the input. As a drawer from below it only covers this row,
                which stays: closing it brings the row back as it was, without building it anew while the drawer moves. */}
            {(open && desktop !== false) || !agents.length ? null : (
              <div className={cn("col-span-3 row-start-2 flex w-full min-w-0 flex-col gap-2 justify-self-center @5xl/stage:col-span-1 @5xl/stage:col-start-2 @5xl/stage:row-start-1", glide(docked, "below", "delay-75"))}>
                <ApprovalStrip asks={asks} people={people} selectedId={selectedId} onOpen={openApprovals} />
                {selected && prefs?.stream ? <LivePanel key={selected.id} person={selected} seat={seatOf(board.seats, selected.id)} state={states[selected.id]} tasks={board.tasks} onOpen={openLog} onHide={hideStream} /> : null}
                <CommandDock agents={people} absent={absent} states={states} scope={scope} scopeSwitch={chip} selectedAgent={selectedId} onSent={reload} initiatives={board.initiatives} onInitiative={openInitiative} />
              </div>
            )}
          </div>
          {/* Only the phone's drawer darkens the world; windows lie on it as on a desktop. */}
          <StageBackdrop open={phone && view !== "world"} onClose={() => setView("world")} />
        </div>
        <FigureMenu click={click} facts={crew.find(({ person }) => person.id === click?.id) ?? null} onAction={actOnFigure} onClose={closeFigure} />
        <LinkMenu {...linkMenu} />
        <BoardDialog
          control={desk.controls.board}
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
        <ChatsDialog
          control={desk.controls.chats}
          container={stage}
          title={title}
          scope={scope}
          threadId={threadId}
          onThread={setThread}
        />
        <ProjectsDialog
          control={desk.controls.projects}
          container={stage}
          states={projectList}
          scope={scope}
          people={people}
          connect={connect}
          onScope={enter}
          onAction={actIn}
          onMode={setMode}
        />
      </StageLayout>
      </LiveFeedProvider>
    </Portraits>
  );
}
