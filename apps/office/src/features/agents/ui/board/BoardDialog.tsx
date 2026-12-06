"use client";

import { memo, useDeferredValue, useMemo, useState } from "react";
import { Columns3Icon, ListIcon, PlusIcon, SearchIcon, SquareKanbanIcon } from "lucide-react";
import { cn } from "@ugur/core";
import { Button, Input, ToggleGroup, ToggleGroupItem, useIsMobile } from "@ugur/ui";
import { segmentItem, segmentTrack } from "@/src/ui/segmented";
import type { WindowControl } from "@/src/ui/window/control";
import { StageWindow } from "@/src/ui/window/StageWindow";
import type { AgentSummary, OfficeDelivery, OfficeTask, ThreadProject } from "../../types";
import type { Selection } from "../inspector/selection";
import { ActiveFilters, BoardFilterMenu } from "./BoardFilterMenu";
import { activeChoices, filterTasks, NO_FILTER, QUICK, quickCounts, type BoardFilter, type Quick } from "./filter";
import { ProjectDot } from "../projects/marks";
import { QUICK_LOOK } from "./quick";
import { TaskBoard } from "./TaskBoard";

type Layout = "columns" | "list";

interface BoardDialogProps {
  control: WindowControl;
  /** The stage beside the inspector. */
  container: HTMLElement | null;
  title: string;
  tasks: OfficeTask[];
  projects: ThreadProject[];
  agents: AgentSummary[];
  company: boolean;
  deliveries: OfficeDelivery[];
  selectedId: string | null;
  filter: BoardFilter;
  onFilter: (filter: BoardFilter) => void;
  onSelect: (selection: Selection) => void;
}

/** The board as a window over the world. It lies only on the stage: the inspector beside it shows the ticket one picks. */
export const BoardDialog = memo(function BoardDialog({ control, container, title, tasks, projects, agents, company, deliveries, selectedId, filter, onFilter, onSelect }: BoardDialogProps) {
  const [chosen, setChosen] = useState<Layout | null>(null);

  return (
    <StageWindow
      id="board"
      control={control}
      container={container}
      icon={SquareKanbanIcon}
      title="Tafel"
      subtitle={title}
      description="Alle Aufgaben des Bereichs nach Status"
      toolbar={
        <Button type="button" size="sm" onClick={() => onSelect({ kind: "new-task" })}>
          <PlusIcon data-icon="inline-start" />
          Neue Aufgabe
        </Button>
      }
    >
      <BoardContent tasks={tasks} projects={projects} agents={agents} company={company} deliveries={deliveries} selectedId={selectedId} filter={filter} onFilter={onFilter} onSelect={onSelect} chosen={chosen} onChoose={setChosen} />
    </StageWindow>
  );
});

type BoardContentProps = Pick<BoardDialogProps, "tasks" | "projects" | "agents" | "company" | "deliveries" | "selectedId" | "filter" | "onFilter" | "onSelect"> & { chosen: Layout | null; onChoose: (layout: Layout) => void };

/** Filters and tickets; a part of its own, so a closed board costs nothing, and opening or closing renders none of it anew. */
const BoardContent = memo(function BoardContent({ tasks, projects, agents, company, deliveries, selectedId, filter, onFilter, onSelect, chosen, onChoose }: BoardContentProps) {
  const mobile = useIsMobile();
  const layout = chosen ?? (mobile ? "list" : "columns");
  const applied = useDeferredValue(filter);
  const visible = useMemo(() => filterTasks(tasks, applied, deliveries), [tasks, applied, deliveries]);
  const counts = useMemo(() => quickCounts(tasks, applied, deliveries), [tasks, applied, deliveries]);
  const offered = useMemo(() => (company ? projects.filter((project) => tasks.some((task) => task.projectId === project.id)) : []), [company, projects, tasks]);
  const filtered = filter.quick !== "all" || filter.text.trim() !== "" || activeChoices(filter) > 0;

  return (
    <>
      <div className="flex flex-wrap items-center gap-2 px-4 py-3">
        <ToggleGroup type="single" size="sm" value={filter.quick} onValueChange={(value) => value && onFilter({ ...filter, quick: value as Quick })} aria-label="Schnellfilter" className="max-w-full overflow-x-auto">
          {Object.entries(QUICK).map(([value, label]) => {
            const { icon: Icon, tone } = QUICK_LOOK[value as Quick];
            return (
            <ToggleGroupItem key={value} value={value} disabled={value !== "all" && value !== filter.quick && !counts[value as Quick]} className="gap-1.5 rounded-md px-2.5">
              <Icon aria-hidden className={cn(counts[value as Quick] > 0 && tone)} />
              {label}
              <span className="font-mono text-xs text-muted-foreground">{counts[value as Quick]}</span>
            </ToggleGroupItem>
            );
          })}
        </ToggleGroup>
        <div className="ml-auto flex flex-1 items-center justify-end gap-2 @3xl:flex-none">
          <div className="relative min-w-24 flex-1 @3xl:w-48 @3xl:flex-none">
            <SearchIcon aria-hidden className="pointer-events-none absolute top-1/2 left-2.5 size-4 -translate-y-1/2 text-muted-foreground" />
            <Input type="search" value={filter.text} onChange={(event) => onFilter({ ...filter, text: event.target.value })} placeholder="Suchen …" aria-label="Aufgaben durchsuchen" className="h-8 pl-8" />
          </div>
          <BoardFilterMenu filter={filter} agents={agents} onChange={onFilter} />
          <ToggleGroup type="single" size="sm" value={layout} onValueChange={(value) => value && onChoose(value === "list" ? "list" : "columns")} aria-label="Darstellung" className={segmentTrack}>
            <ToggleGroupItem value="columns" aria-label="Spalten" title="Spalten" className={segmentItem}>
              <Columns3Icon />
            </ToggleGroupItem>
            <ToggleGroupItem value="list" aria-label="Liste" title="Liste" className={segmentItem}>
              <ListIcon />
            </ToggleGroupItem>
          </ToggleGroup>
        </div>
        {offered.length > 1 ? (
          <ToggleGroup type="multiple" variant="outline" size="sm" spacing={1} value={[...filter.projects]} onValueChange={(chosen) => onFilter({ ...filter, projects: chosen })} aria-label="Projekte" className="w-full flex-wrap">
            {offered.map((project) => (
              <ToggleGroupItem key={project.id} value={project.id} className="h-7 gap-1.5 rounded-full px-2.5 text-xs">
                <ProjectDot id={project.id} className="size-2" />
                {project.name}
              </ToggleGroupItem>
            ))}
          </ToggleGroup>
        ) : null}
        <ActiveFilters filter={filter} agents={agents} onChange={onFilter} />
      </div>
      <TaskBoard
        tasks={visible}
        agents={agents}
        company={company}
        layout={layout}
        selectedId={selectedId}
        onSelectTask={(task) => onSelect({ kind: "task", id: task.id })}
        deliveries={deliveries}
        onReset={filtered ? () => onFilter({ ...NO_FILTER, sort: filter.sort }) : undefined}
      />
    </>
  );
});
