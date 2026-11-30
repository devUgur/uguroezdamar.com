"use client";

import { useDeferredValue, useMemo, useState } from "react";
import { Columns3Icon, ListIcon, PlusIcon, SearchIcon } from "lucide-react";
import { Button, Input, StageDialog, ToggleGroup, ToggleGroupItem, useIsMobile } from "@ugur/ui";
import type { AgentSummary, OfficeDelivery, OfficeTask, ThreadProject } from "../../types";
import type { Selection } from "../inspector/selection";
import { projectSummaries } from "./board";
import { ActiveFilters, BoardFilterMenu } from "./BoardFilterMenu";
import { filterTasks, NO_FILTER } from "./filter";
import { TaskBoard } from "./TaskBoard";

interface BoardDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** The stage beside the inspector. */
  container: HTMLElement | null;
  title: string;
  tasks: OfficeTask[];
  projects: ThreadProject[];
  agents: AgentSummary[];
  company: boolean;
  deliveries: OfficeDelivery[];
  selectedId: string | null;
  /** Narrows the whole office to one project. */
  onPickProject: (projectId: string) => void;
  onSelect: (selection: Selection) => void;
}

/** The board over the world. It covers only the stage: the inspector beside it shows the ticket one picks. */
export function BoardDialog({ open, onOpenChange, container, title, tasks, projects, agents, company, deliveries, selectedId, onPickProject, onSelect }: BoardDialogProps) {
  const mobile = useIsMobile();
  const [filter, setFilter] = useState(NO_FILTER);
  const [chosen, setChosen] = useState<"columns" | "list" | null>(null);
  const layout = chosen ?? (mobile ? "list" : "columns");
  const applied = useDeferredValue(filter);
  const visible = useMemo(() => filterTasks(tasks, applied), [tasks, applied]);
  const summaries = useMemo(() => (company ? projectSummaries(tasks, projects) : []), [company, tasks, projects]);

  return (
    <StageDialog
      open={open}
      onOpenChange={onOpenChange}
      container={container}
      title={`Tafel · ${title}`}
      description="Alle Aufgaben des Bereichs nach Status"
      className="inset-x-2 top-16 bottom-2 sm:inset-x-3 sm:bottom-3"
      toolbar={
        <div className="order-last flex w-full flex-wrap items-center gap-2 sm:order-none sm:w-auto">
          <div className="relative min-w-32 flex-1 sm:w-52 sm:flex-none">
            <SearchIcon aria-hidden className="pointer-events-none absolute top-1/2 left-2.5 size-4 -translate-y-1/2 text-muted-foreground" />
            <Input type="search" value={filter.text} onChange={(event) => setFilter({ ...filter, text: event.target.value })} placeholder="Suchen …" aria-label="Aufgaben durchsuchen" className="h-8 pl-8" />
          </div>
          <BoardFilterMenu filter={filter} agents={agents} onChange={setFilter} />
          <ToggleGroup type="single" variant="outline" size="sm" value={layout} onValueChange={(value) => value && setChosen(value === "list" ? "list" : "columns")} aria-label="Darstellung">
            <ToggleGroupItem value="columns" aria-label="Spalten">
              <Columns3Icon />
            </ToggleGroupItem>
            <ToggleGroupItem value="list" aria-label="Liste">
              <ListIcon />
            </ToggleGroupItem>
          </ToggleGroup>
          <Button type="button" size="sm" onClick={() => onSelect({ kind: "new-task" })}>
            <PlusIcon />
            <span className="hidden sm:inline">Neue Aufgabe</span>
            <span className="sr-only sm:hidden">Neue Aufgabe</span>
          </Button>
        </div>
      }
    >
      <div className="flex flex-col gap-2 px-4 pt-3 empty:hidden">
        {summaries.length > 1 ? (
          <ul aria-label="Projekte" className="flex gap-2 overflow-x-auto pb-1">
            {summaries.map(({ project, open: count, counts }) => (
              <li key={project.id}>
                <Button type="button" variant="outline" size="sm" onClick={() => onPickProject(project.id)} title={`Nur ${project.name} zeigen`}>
                  {project.name}
                  <span className="font-mono text-xs text-muted-foreground">{count}</span>
                  {counts.blocked ? <span className="text-xs text-destructive">{counts.blocked} blockiert</span> : null}
                </Button>
              </li>
            ))}
          </ul>
        ) : null}
        <ActiveFilters filter={filter} agents={agents} onChange={setFilter} />
      </div>
      <TaskBoard tasks={visible} projects={projects} agents={agents} company={company} layout={layout} selectedId={selectedId} onSelectTask={(task) => onSelect({ kind: "task", id: task.id })} deliveries={deliveries} />
    </StageDialog>
  );
}
