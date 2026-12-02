"use client";

import { useCallback, useMemo, useRef, useState } from "react";
import { Button, ThemeToggle, TooltipProvider } from "@ugur/ui";
import { linksOf } from "../../links";
import { TASK_STATUSES, type AgentSummary } from "../../types";
import { layCampus } from "../../world/campus";
import { countByStatus } from "../board/board";
import { bubblesByPerson } from "../bubbles/bubbles";
import { bubbleFilterOf } from "../bubbles/filter";
import { sampleEvents } from "../bubbles/samples";
import { useSpeechBubbles } from "../bubbles/useSpeechBubbles";
import { CommandBar } from "../command/CommandBar";
import { CameraDock } from "../hud/CameraDock";
import { OfficeWorld, useCanDraw } from "../hud/OfficeWorld";
import { PlacesMenu } from "../hud/PlacesMenu";
import { useStagePrefs } from "../hud/useStagePrefs";
import { ViewMenu } from "../hud/ViewMenu";
import { ACTIVITY_LABEL, type AgentActivity, type AgentLiveState } from "../office/agentState";
import { PROJECT_TONES } from "../projects/tones";
import type { OfficeYard } from "./campus/Campus";
import type { CameraApi } from "./CameraRig";
import { NO_INSETS, type Insets } from "./framing";
import { useOfficeSimulation } from "./useOfficeSimulation";

function sample(id: string, name: string, role: string, x: number, y: number): AgentSummary {
  return { id, name, role, summary: "", modelAlias: "", dailyBudgetUsd: 0, desk: { x, y }, lastEvent: null, lastEventAt: null, lastThreadId: null };
}

/** The team as the migrations of the API seed it. */
const TEAM = [
  sample("chef", "Chef-Agent", "ceo", 1, 1),
  sample("product-owner", "Product Owner", "product-analyst", 2, 1),
  sample("tech-lead", "Tech Lead", "tech-lead", 3, 1),
  sample("reviewer", "QA-Reviewer", "qa-reviewer", 4, 1),
  sample("developer", "Entwickler", "coding-agent", 1, 2),
  sample("devops", "DevOps", "devops-release", 2, 2),
  sample("scrum-master", "Scrum Master", "scrum-master", 3, 2),
];
const EXTRA = [1, 2, 3, 4].map((number) => sample(`dev-${number}`, `Entwickler ${number + 1}`, "coding-agent", number, 3));

const ACTIVITIES = Object.keys(ACTIVITY_LABEL) as AgentActivity[];
const NO_SIGNS = { byOwner: {}, onOpen: () => undefined };
const NO_WORK = {};
const COUNTS = countByStatus([]);

function everybody(activity: AgentActivity, agents: AgentSummary[], since = 0): Record<string, AgentLiveState> {
  return Object.fromEntries(agents.map(({ id }) => [id, { activity, since, bubble: "" }]));
}

/** Plays events by hand: activities per agent, handoffs, a larger team. */
export function WorldLab() {
  const [large, setLarge] = useState(false);
  const agents = useMemo(() => (large ? [...TEAM, ...EXTRA] : TEAM), [large]);
  const [states, setStates] = useState(() => everybody("idle", [...TEAM, ...EXTRA]));
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [prefs, setPrefs] = useStagePrefs();
  const [canDraw, giveUp] = useCanDraw();
  const camera = useRef<CameraApi | null>(null);
  const insets = useRef<Insets>({ ...NO_INSETS });
  const { simulation, team } = useOfficeSimulation(agents, states);
  const board = useMemo(() => ({ title: `Labor (${TASK_STATUSES.length} Spalten)`, counts: COUNTS, onOpen: () => undefined }), []);
  const projects = useMemo(() => ({ projects: Array.from({ length: 13 }, (_, index) => ({ id: `p${index}`, name: `Beispiel ${index + 1}`, tone: PROJECT_TONES[index % PROJECT_TONES.length] ?? 1, open: index, running: index % 3 })), activeId: null, onOpen: () => undefined }), []);
  const yard = useMemo((): OfficeYard => {
    const links = linksOf({
      projects: projects.projects.slice(0, 6).map(({ id, name }) => ({ id, name, repo: `owner/${id}`, visibility: "private" })),
      loads: Object.fromEntries(projects.projects.map(({ id, open, running }) => [id, { open, running }])),
      tones: Object.fromEntries(projects.projects.map(({ id, tone }) => [id, tone])),
      seats: [],
      outside: { tools: [{ id: "t1", label: "Beispiel-MCP", url: "https://mcp.example.com/mcp", enabled: true, mode: "read", agents: [], tools: [], lastError: null }], devices: [{ id: "d1", name: "Beispiel-Gerät", createdAt: 0, lastUsedAt: null }] },
      now: 0,
    });
    return { campus: layCampus(simulation.plan, links), links: new Map(links.map((link) => [link.id, link])), onOpen: () => undefined };
  }, [projects, simulation.plan]);
  const select = useCallback((id: string) => setSelectedId((current) => (current === id ? null : id)), []);
  const bubbleFilter = useMemo(() => bubbleFilterOf(prefs), [prefs]);
  const speech = useSpeechBubbles(bubbleFilter, selectedId);
  const bubbles = useMemo(() => (bubbleFilter ? bubblesByPerson(speech.bubbles, bubbleFilter, selectedId, speech.writing) : null), [bubbleFilter, speech.bubbles, speech.writing, selectedId]);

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
          <Button variant="secondary" size="sm" disabled={!prefs?.bubbles} title={prefs?.bubbles ? undefined : "Erst unter Ansicht einschalten"} onClick={() => sampleEvents().forEach((event) => speech.push(event))}>
            Sprechblasen-Szene
          </Button>
          {prefs ? <ViewMenu prefs={prefs} canDraw={canDraw !== false} camera={camera} agents={agents} onChange={setPrefs} /> : null}
          <ThemeToggle />
        </div>
        <div className="relative min-h-0 flex-1">
          <OfficeWorld agents={agents} states={states} simulation={simulation} team={team} selectedId={selectedId} onSelect={select} onMenu={({ id }) => select(id)} board={board} projects={projects} yard={yard} work={NO_WORK} scope={null} signs={NO_SIGNS} camera={camera} insets={insets} prefs={prefs} canDraw={canDraw} onFailure={giveUp} bubbles={bubbles} />
          <div className="absolute bottom-3 left-3 flex gap-2">
            <PlacesMenu simulation={simulation} agents={agents} camera={camera} onSelect={select} onAction={() => undefined} />
            <CameraDock camera={camera} />
          </div>
          {/* Only to look at: without sign-in, sending fails. */}
          <CommandBar absent={[]} agents={agents} states={states} scope={null} selectedAgent={selectedId} onOpenChat={() => undefined} className="absolute bottom-3 left-1/2 w-[min(40rem,calc(100%-24rem))] -translate-x-1/2" />
        </div>
      </main>
    </TooltipProvider>
  );
}
