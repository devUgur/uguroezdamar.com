"use client";

import { useCallback, useMemo, useRef, useState } from "react";
import { Button, ThemeToggle, TooltipProvider } from "@ugur/ui";
import { TASK_STATUSES, type AgentSummary } from "../../types";
import { countByStatus } from "../board/board";
import { bubblesByPerson, type BubbleFilter } from "../bubbles/bubbles";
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
  const projects = useMemo(() => ({ projects: (["Beispiel A", "Beispiel B", "Beispiel C"] as const).map((name, index) => ({ id: name, name, tone: PROJECT_TONES[index] ?? 1, open: index * 2, running: index })), activeId: null, onOpen: () => undefined }), []);
  const select = useCallback((id: string) => setSelectedId((current) => (current === id ? null : id)), []);
  const bubbleFilter = useMemo<BubbleFilter | null>(
    () => (prefs?.bubbles ? { kinds: prefs.bubbleKinds, muted: prefs.bubbleMuted, onlySelected: prefs.bubbleOnlySelected } : null),
    [prefs?.bubbles, prefs?.bubbleKinds, prefs?.bubbleMuted, prefs?.bubbleOnlySelected],
  );
  const speech = useSpeechBubbles(bubbleFilter, selectedId);
  const bubbles = useMemo(() => (bubbleFilter ? bubblesByPerson(speech.bubbles, bubbleFilter, selectedId, (id) => id) : null), [bubbleFilter, speech.bubbles, selectedId]);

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
          <Button variant="secondary" size="sm" disabled={!prefs?.bubbles} title={prefs?.bubbles ? undefined : "Erst unter Ansicht einschalten"} onClick={() => sampleEvents().forEach(speech.push)}>
            Sprechblasen-Szene
          </Button>
          {prefs ? <ViewMenu prefs={prefs} canDraw={canDraw !== false} camera={camera} agents={agents} onChange={setPrefs} /> : null}
          <ThemeToggle />
        </div>
        <div className="relative min-h-0 flex-1">
          <OfficeWorld agents={agents} states={states} simulation={simulation} team={team} selectedId={selectedId} onSelect={select} onMenu={({ id }) => select(id)} board={board} projects={projects} work={NO_WORK} scope={null} signs={NO_SIGNS} camera={camera} insets={insets} prefs={prefs} canDraw={canDraw} paused={false} onFailure={giveUp} bubbles={bubbles} />
          <div className="absolute bottom-3 left-3 flex gap-2">
            <PlacesMenu simulation={simulation} agents={agents} camera={camera} onSelect={select} onAction={() => undefined} />
            <CameraDock camera={camera} />
          </div>
          {/* Only to look at: without sign-in, sending fails. */}
          <CommandBar agents={agents} states={states} scope={null} selectedAgent={selectedId} onOpenChat={() => undefined} className="absolute bottom-3 left-1/2 w-[min(40rem,calc(100%-24rem))] -translate-x-1/2" />
        </div>
      </main>
    </TooltipProvider>
  );
}
