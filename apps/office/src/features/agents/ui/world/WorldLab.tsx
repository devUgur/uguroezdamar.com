"use client";

import { useCallback, useMemo, useRef, useState } from "react";
import { Button, ThemeToggle, TooltipProvider } from "@ugur/ui";
import { equipmentOf, linksOf, type OfficeOutside } from "../../links";
import { TASK_STATUSES, type AgentEvent, type AgentSummary, type Approval } from "../../types";
import { countByStatus } from "../board/board";
import { bubblesByPerson } from "../bubbles/bubbles";
import { bubbleFilterOf } from "../bubbles/filter";
import { sampleEvents, sampleStream } from "../bubbles/samples";
import { useDoing } from "../bubbles/useDoing";
import { useSpeechBubbles } from "../bubbles/useSpeechBubbles";
import { CommandBar } from "../command/CommandBar";
import { CameraDock } from "../hud/CameraDock";
import { NowList } from "../hud/NowList";
import { OfficeWorld, useCanDraw } from "../hud/OfficeWorld";
import { PlacesMenu } from "../hud/PlacesMenu";
import { useStagePrefs } from "../hud/useStagePrefs";
import { ViewMenu } from "../hud/ViewMenu";
import { ACTIVITY_LABEL, type AgentActivity, type AgentLiveState } from "../office/agentState";
import { PROJECT_TONES } from "../projects/tones";
import type { OfficeEquipment } from "./fixtures/equipment";
import type { CameraApi } from "./CameraRig";
import { NO_INSETS, type Insets } from "./framing";
import { useOfficeSimulation } from "./useOfficeSimulation";

function sample(id: string, name: string, role: string, x: number, y: number): AgentSummary {
  return { id, name, role, summary: "", modelAlias: "", dailyBudgetUsd: 0, desk: { x, y }, lastEvent: null, lastEventAt: null, lastThreadId: null };
}

/** The team as the migrations of the API seed it. */
/** The lab asks for no approvals. */
const NO_ASKS: Readonly<Record<string, readonly Approval[]>> = {};

const TEAM = [
  sample("chef", "Assistent", "ceo", 1, 1),
  sample("product-owner", "Product Owner", "product-analyst", 2, 1),
  sample("tech-lead", "Tech Lead", "tech-lead", 3, 1),
  sample("reviewer", "QA-Reviewer", "qa-reviewer", 4, 1),
  sample("developer", "Entwickler", "coding-agent", 1, 2),
  sample("devops", "DevOps", "devops-release", 2, 2),
  sample("scrum-master", "Scrum Master", "scrum-master", 3, 2),
  sample("designer", "Designer", "designer", 4, 2),
];
const EXTRA = [1, 2, 3, 4].map((number) => sample(`dev-${number}`, `Entwickler ${number + 1}`, "coding-agent", number, 3));

const ACTIVITIES = Object.keys(ACTIVITY_LABEL) as AgentActivity[];
const NO_SIGNS = { byOwner: {}, onOpen: () => undefined };
const NO_WORK = {};
/** A sample of why somebody is free (masterplan R3); the lab gives it to everybody, the label shows it for the idle. */
const SAMPLE_REASON = { code: "owner", label: "Wartet auf dich", text: "„Beispielprojekt“: Ticket abnehmen: „Login“. Wartet auf deinen Merge: QA bestanden." };
const COUNTS = countByStatus([]);
/** Services for the racks of the server room and providers for the model room: enough for an annex each. */
const SAMPLE_OUTSIDE: OfficeOutside = {
  tools: ["Neon", "GitHub", "Linear", "Sentry", "Cloudflare"].map((label, index) => ({ id: `t${index}`, label, url: `https://mcp.${label.toLowerCase()}.example/mcp`, enabled: index !== 3, mode: "read" as const, agents: [], tools: [], lastError: index === 4 ? "401" : null })),
  devices: [{ id: "d1", name: "Claude Desktop", createdAt: 0, lastUsedAt: null }],
  providers: ["Anthropic", "OpenAI", "Workers AI", "Modal", "Mistral", "Groq", "OpenRouter", "DeepSeek"].map((label, index) => ({ id: `m${index}`, label, keySource: "tenant" as const, models: 3, trainsOnData: index === 7, calls: (8 - index) * 50 * (index % 3), costUsd: index, balance: null, problem: index === 5 ? "kein Guthaben mehr" : null })),
};

function everybody(activity: AgentActivity, agents: AgentSummary[], since = 0): Record<string, AgentLiveState> {
  return Object.fromEntries(agents.map(({ id }) => [id, { activity, since, bubble: "" }]));
}

/** Plays events by hand: activities per agent, handoffs, a larger team. */
export function WorldLab() {
  const [large, setLarge] = useState(false);
  const agents = useMemo(() => (large ? [...TEAM, ...EXTRA] : TEAM), [large]);
  const reasons = useMemo(() => Object.fromEntries(agents.map(({ id }) => [id, SAMPLE_REASON])), [agents]);
  const [states, setStates] = useState(() => everybody("idle", [...TEAM, ...EXTRA]));
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [prefs, setPrefs] = useStagePrefs();
  const [canDraw, giveUp] = useCanDraw();
  const camera = useRef<CameraApi | null>(null);
  const insets = useRef<Insets>({ ...NO_INSETS });
  const board = useMemo(() => ({ title: `Labor (${TASK_STATUSES.length} Spalten)`, counts: COUNTS, onOpen: () => undefined }), []);
  const projects = useMemo(() => ({ projects: Array.from({ length: 13 }, (_, index) => ({ id: `p${index}`, name: `Beispiel ${index + 1}`, tone: PROJECT_TONES[index % PROJECT_TONES.length] ?? 1, open: index, running: index % 3 })), activeId: null, onOpen: () => undefined }), []);
  const equipment = useMemo((): OfficeEquipment => {
    const links = linksOf({
      projects: projects.projects.map(({ id, name }) => ({ id, name, repo: `owner/${id}`, visibility: "private" })),
      loads: Object.fromEntries(projects.projects.map(({ id, open, running }) => [id, { open, running }])),
      tones: Object.fromEntries(projects.projects.map(({ id, tone }) => [id, tone])),
      outside: SAMPLE_OUTSIDE,
      now: 0,
    });
    return { ...links, onOpen: () => undefined };
  }, [projects]);
  const { simulation, team } = useOfficeSimulation(agents, states, undefined, equipmentOf(projects.projects, SAMPLE_OUTSIDE));
  const select = useCallback((id: string) => setSelectedId((current) => (current === id ? null : id)), []);
  const bubbleFilter = useMemo(() => bubbleFilterOf(prefs), [prefs]);
  const speech = useSpeechBubbles(bubbleFilter, selectedId);
  const bubbles = useMemo(() => (bubbleFilter ? bubblesByPerson(speech.bubbles, bubbleFilter, selectedId) : null), [bubbleFilter, speech.bubbles, selectedId]);
  /** An answer as a real run sends it: text in bursts, then the events that store it. */
  const { doing, push: pushDoing, write: writeDoing } = useDoing();
  const { push: pushSpeech, write: writeSpeech } = speech;
  const push = useCallback((event: AgentEvent) => {
    pushSpeech(event);
    pushDoing(event);
  }, [pushSpeech, pushDoing]);
  const write = useCallback((agentId: string, text: string) => {
    writeSpeech(agentId, text);
    writeDoing(agentId);
  }, [writeSpeech, writeDoing]);
  const writeAnswer = useCallback(() => {
    const { agentId, steps } = sampleStream(selectedId ?? undefined);
    for (const { after, event, text } of steps) setTimeout(() => (event ? push(event) : write(agentId, text ?? "")), after);
  }, [selectedId, push, write]);

  return (
    <TooltipProvider>
      <main className="flex h-dvh flex-col">
        <div className="flex flex-wrap items-center gap-2 p-3">
          {ACTIVITIES.map((activity) => (
            <Button key={activity} variant="secondary" size="sm" onClick={() => setStates((current) => (selectedId ? { ...current, [selectedId]: { activity, since: Date.now(), bubble: "" } } : everybody(activity, [...TEAM, ...EXTRA], Date.now())))}>
              {selectedId ?? "alle"}: {ACTIVITY_LABEL[activity]}
            </Button>
          ))}
          <Button variant="secondary" size="sm" onClick={() => simulation.handOff("developer", "reviewer")}>
            Übergabe Entwickler → QA
          </Button>
          <Button variant="secondary" size="sm" onClick={() => setLarge((value) => !value)}>
            {large ? "kleines Team" : "großes Team"}
          </Button>
          <Button variant="secondary" size="sm" disabled={!prefs?.bubbles} title={prefs?.bubbles ? undefined : "Erst unter Ansicht einschalten"} onClick={() => sampleEvents().forEach(push)}>
            Sprechblasen-Szene
          </Button>
          <Button variant="secondary" size="sm" disabled={!prefs?.bubbles} title={prefs?.bubbles ? "Eine Antwort, live geschrieben wie von einem Modell" : "Erst unter Ansicht einschalten"} onClick={writeAnswer}>
            Antwort schreiben
          </Button>
          {prefs ? <ViewMenu prefs={prefs} canDraw={canDraw !== false} camera={camera} agents={agents} onChange={setPrefs} /> : null}
          <ThemeToggle />
        </div>
        <div className="relative min-h-0 flex-1">
          <OfficeWorld agents={agents} states={states} simulation={simulation} team={team} selectedId={selectedId} onSelect={select} onMenu={({ id }) => select(id)} board={board} projects={projects} equipment={equipment} work={NO_WORK} reasons={reasons} scope={null} signs={NO_SIGNS} camera={camera} insets={insets} prefs={prefs} canDraw={canDraw} onFailure={giveUp} bubbles={bubbles} />
          {prefs?.nowList ? (
            <div className="absolute top-3 left-3">
              <NowList people={agents} states={states} doing={doing} asks={NO_ASKS} onOpen={() => undefined} onHide={() => setPrefs({ nowList: false })} />
            </div>
          ) : null}
          <div className="absolute bottom-3 left-3 flex gap-2">
            <PlacesMenu simulation={simulation} agents={agents} camera={camera} onSelect={select} onAction={() => undefined} />
            <CameraDock camera={camera} />
          </div>
          {/* Only to look at: without sign-in, sending fails. */}
          <CommandBar absent={[]} agents={agents} states={states} scope={null} selectedAgent={selectedId} className="absolute bottom-3 left-1/2 w-[min(40rem,calc(100%-24rem))] -translate-x-1/2" />
        </div>
      </main>
    </TooltipProvider>
  );
}
