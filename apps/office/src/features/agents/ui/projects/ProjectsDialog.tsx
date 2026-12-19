"use client";

import { memo, useDeferredValue, useEffect, useMemo, useState, type ReactNode } from "react";
import { cn } from "@ugur/core";
import { FolderGit2Icon, LayoutGridIcon, LayersIcon, PlugZapIcon, SearchIcon } from "lucide-react";
import { Button, Empty, EmptyContent, EmptyDescription, EmptyHeader, EmptyTitle, Input, ToggleGroup, ToggleGroupItem } from "@ugur/ui";
import { segmentCount, segmentItem, segmentTrack } from "@/src/ui/segmented";
import type { WindowControl } from "@/src/ui/window/control";
import { StageWindow } from "@/src/ui/window/StageWindow";
import { loadEnvironmentOverview } from "../../actions";
import type { AgentSummary, EnvironmentOverview, OfficeScope } from "../../types";
import { QUICK_LOOK } from "../board/quick";
import type { Mode } from "@/src/lib/mode";
import { ProjectCard, type ProjectAction } from "./ProjectCard";
import type { ProjectState } from "./summary";

const QUICK = {
  all: { label: "Alle", matches: () => true },
  running: { label: "Läuft", matches: (state: ProjectState) => state.running > 0 },
  owner: { label: "Braucht dich", matches: (state: ProjectState) => state.waiting > 0 },
  blocked: { label: "Blockiert", matches: (state: ProjectState) => state.blocked > 0 },
} as const;
type Quick = keyof typeof QUICK;

interface ProjectsDialogProps {
  control: WindowControl;
  /** The stage beside the inspector. */
  container: HTMLElement | null;
  states: ProjectState[];
  scope: OfficeScope;
  people: AgentSummary[];
  /** Connecting repositories (feature projects); it is mounted only while it is shown. */
  connect: ReactNode;
  onScope: (scope: OfficeScope) => void;
  onAction: (projectId: string, action: ProjectAction) => void;
  onMode: (projectId: string, mode: Mode) => void;
}

/** All repositories over the world, as the board lies over it: what each one does, and the way to connect more. */
export const ProjectsDialog = memo(function ProjectsDialog({ control, container, states, scope, people, connect, onScope, onAction, onMode }: ProjectsDialogProps) {
  const [chosen, setChosen] = useState<"overview" | "connect" | null>(null);
  const [quick, setQuick] = useState<Quick>("all");
  const [environments, setEnvironments] = useState<EnvironmentOverview[]>([]);
  const open = control.state === "open";
  // The links of the cards, read each time the window opens: deployments happen outside the office (ADR 0063).
  useEffect(() => {
    if (!open) return;
    let current = true;
    void loadEnvironmentOverview().then((list) => {
      if (current) setEnvironments(list);
    });
    return () => {
      current = false;
    };
  }, [open]);
  const [text, setText] = useState("");
  const wanted = useDeferredValue(text).trim().toLocaleLowerCase("de");
  const tab = chosen ?? (states.length ? "overview" : "connect");
  const visible = useMemo(() => states.filter((state) => QUICK[quick].matches(state) && `${state.project.name} ${state.project.repo ?? ""}`.toLocaleLowerCase("de").includes(wanted)), [states, quick, wanted]);

  // What it shows depends on its data only: opening and closing the window or drawer renders none of it anew.
  const body = useMemo(
    () => (
      tab === "connect" && connect ? (
        <div className="min-h-0 flex-1 overflow-y-auto p-4 [scrollbar-width:thin] @4xl:p-6">{connect}</div>
      ) : (
        <>
          <div className="flex flex-wrap items-center gap-2 px-4 py-3">
            <ToggleGroup type="single" size="sm" value={quick} onValueChange={(value) => value && setQuick(value as Quick)} aria-label="Schnellfilter" className="max-w-full overflow-x-auto">
              {Object.entries(QUICK).map(([value, { label, matches }]) => {
                const count = states.filter(matches).length;
                const { icon: Icon, tone } = QUICK_LOOK[value as Quick];
                return (
                  <ToggleGroupItem key={value} value={value} disabled={value !== "all" && value !== quick && !count} className="gap-1.5 rounded-md px-2.5">
                    <Icon aria-hidden className={cn(count > 0 && tone)} />
                    {label}
                    <span className="font-mono text-xs text-muted-foreground">{count}</span>
                  </ToggleGroupItem>
                );
              })}
            </ToggleGroup>
            <div className="ml-auto flex flex-1 items-center justify-end gap-2 @3xl:flex-none">
              <div className="relative min-w-24 flex-1 @3xl:w-48 @3xl:flex-none">
                <SearchIcon aria-hidden className="pointer-events-none absolute top-1/2 left-2.5 size-4 -translate-y-1/2 text-muted-foreground" />
                <Input type="search" value={text} onChange={(event) => setText(event.target.value)} placeholder="Suchen …" aria-label="Projekte durchsuchen" className="h-8 pl-8" />
              </div>
              <Button type="button" variant="outline" size="sm" disabled={scope === null} onClick={() => onScope(null)}>
                <LayersIcon />
                Alle zeigen
              </Button>
            </div>
          </div>
          {visible.length ? (
            <ul className="grid min-h-0 flex-1 auto-rows-max grid-cols-1 gap-3 overflow-y-auto px-4 pt-1 pb-4 [scrollbar-width:thin] @2xl:grid-cols-2 @5xl:grid-cols-3">
              {visible.map((state) => (
                <li key={state.project.id} className="flex min-w-0 *:flex-1">
                  <ProjectCard
                    state={state}
                    active={state.project.id === scope}
                    people={people.filter((person) => state.people.includes(person.id))}
                    environments={environments.find((entry) => entry.projectId === state.project.id)}
                    onChoose={() => onScope(state.project.id)}
                    onAction={(action) => onAction(state.project.id, action)}
                    onMode={(mode) => onMode(state.project.id, mode)}
                  />
                </li>
              ))}
            </ul>
          ) : (
            <Empty className="flex-1">
              <EmptyHeader>
                <EmptyTitle>{states.length ? "Kein Projekt passt" : "Noch kein Projekt"}</EmptyTitle>
                <EmptyDescription>{states.length ? "Zur Auswahl passt gerade kein Projekt." : "Verbinde ein Repository, damit das Team daran arbeiten kann."}</EmptyDescription>
              </EmptyHeader>
              <EmptyContent>
                {states.length ? (
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    onClick={() => {
                      setQuick("all");
                      setText("");
                    }}
                  >
                    Alles zeigen
                  </Button>
                ) : null}
              </EmptyContent>
            </Empty>
          )}
        </>
      )
    ),
    [tab, connect, quick, states, visible, text, scope, people, environments, onScope, onAction, onMode],
  );

  return (
    <StageWindow
      id="projects"
      control={control}
      container={container}
      icon={FolderGit2Icon}
      title="Projekte"
      description="Alle Repositories, an denen das Team arbeitet"
      toolbar={
        connect ? (
          <ToggleGroup type="single" size="sm" value={tab} onValueChange={(value) => value && setChosen(value === "connect" ? "connect" : "overview")} aria-label="Ansicht" className={segmentTrack}>
            <ToggleGroupItem value="overview" aria-label="Übersicht" title="Übersicht" className={segmentItem}>
              <LayoutGridIcon />
              <span className="hidden @xl:inline">Übersicht</span>
              <span className={segmentCount}>{states.length}</span>
            </ToggleGroupItem>
            <ToggleGroupItem value="connect" aria-label="Repository verbinden" title="Repository verbinden" className={segmentItem}>
              <PlugZapIcon />
              <span className="hidden @xl:inline">Verbinden</span>
            </ToggleGroupItem>
          </ToggleGroup>
        ) : null
      }
    >
      {body}
    </StageWindow>
  );
});
