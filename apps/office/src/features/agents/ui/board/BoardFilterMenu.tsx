"use client";

import { ArrowDownUpIcon, FlagIcon, FolderGit2Icon, ListFilterIcon, SquareKanbanIcon, UsersIcon, XIcon } from "lucide-react";
import type { ReactNode } from "react";
import {
  Badge,
  Button,
  DropdownMenu,
  DropdownMenuCheckboxItem,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuItem,
  DropdownMenuPortal,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuSeparator,
  DropdownMenuSub,
  DropdownMenuSubContent,
  DropdownMenuSubTrigger,
  DropdownMenuTrigger,
} from "@ugur/ui";
import type { AgentSummary, ThreadProject } from "../../types";
import { AgentAvatar } from "../hud/AgentAvatar";
import { COLUMNS, STATUS_LABEL } from "./board";
import { activeChoices, NOBODY, NO_FILTER, PRIORITIES, PRIORITY_LABEL, SORT, toggled, type BoardFilter, type Sort } from "./filter";

interface BoardFilterMenuProps {
  filter: BoardFilter;
  agents: AgentSummary[];
  /** Empty inside of a project: then there is nothing to choose. */
  projects: ThreadProject[];
  onChange: (filter: BoardFilter) => void;
}

/** The menu stays open while one ticks several boxes. */
const keepOpen = (event: Event) => event.preventDefault();

function Choices({ icon, label, hint, children }: { icon: ReactNode; label: string; hint?: ReactNode; children: ReactNode }) {
  return (
    <DropdownMenuSub>
      <DropdownMenuSubTrigger>
        {icon}
        <span className="flex-1">{label}</span>
        {hint ? <span className="text-xs text-muted-foreground">{hint}</span> : null}
      </DropdownMenuSubTrigger>
      <DropdownMenuPortal>
        <DropdownMenuSubContent className="max-h-80 w-56 overflow-y-auto">{children}</DropdownMenuSubContent>
      </DropdownMenuPortal>
    </DropdownMenuSub>
  );
}

/** One kind of choice as boxes to tick. */
function Boxes<T extends string>({ options, chosen, onToggle }: { options: { value: T; label: ReactNode }[]; chosen: readonly T[]; onToggle: (value: T) => void }) {
  return options.map(({ value, label }) => (
    <DropdownMenuCheckboxItem key={value} checked={chosen.includes(value)} onSelect={keepOpen} onCheckedChange={() => onToggle(value)}>
      {label}
    </DropdownMenuCheckboxItem>
  ));
}

export function BoardFilterMenu({ filter, agents, projects, onChange }: BoardFilterMenuProps) {
  const active = activeChoices(filter);
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button type="button" variant="outline" size="sm" aria-label={active ? `Filter, ${active} aktiv` : "Filter"}>
          <ListFilterIcon />
          <span className="hidden @xl:inline">Filter</span>
          {active ? <Badge>{active}</Badge> : null}
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="w-56">
        <DropdownMenuGroup>
          {projects.length > 1 ? (
            <Choices icon={<FolderGit2Icon />} label="Projekt" hint={filter.projects.length || null}>
              <Boxes options={projects.map(({ id, name }) => ({ value: id, label: <span className="truncate">{name}</span> }))} chosen={filter.projects} onToggle={(id) => onChange({ ...filter, projects: toggled(filter.projects, id) })} />
            </Choices>
          ) : null}
          <Choices icon={<UsersIcon />} label="Zuständig" hint={filter.agents.length || null}>
            <Boxes
              options={[
                ...agents.map((agent) => ({
                  value: agent.id,
                  label: (
                    <>
                      <AgentAvatar agent={agent} size="sm" />
                      <span className="truncate">{agent.name}</span>
                    </>
                  ),
                })),
                { value: NOBODY, label: "nicht zugewiesen" },
              ]}
              chosen={filter.agents}
              onToggle={(id) => onChange({ ...filter, agents: toggled(filter.agents, id) })}
            />
          </Choices>
          <Choices icon={<FlagIcon />} label="Priorität" hint={filter.priorities.length || null}>
            <Boxes options={PRIORITIES.map((value) => ({ value, label: PRIORITY_LABEL[value] }))} chosen={filter.priorities} onToggle={(priority) => onChange({ ...filter, priorities: toggled(filter.priorities, priority) })} />
          </Choices>
          <Choices icon={<SquareKanbanIcon />} label="Status" hint={filter.statuses.length || null}>
            <Boxes options={COLUMNS.map(({ status, label }) => ({ value: status, label }))} chosen={filter.statuses} onToggle={(status) => onChange({ ...filter, statuses: toggled(filter.statuses, status) })} />
          </Choices>
        </DropdownMenuGroup>
        <DropdownMenuSeparator />
        <DropdownMenuGroup>
          <Choices icon={<ArrowDownUpIcon />} label="Sortieren" hint={SORT[filter.sort]}>
            <DropdownMenuRadioGroup value={filter.sort} onValueChange={(sort) => onChange({ ...filter, sort: sort as Sort })}>
              {Object.entries(SORT).map(([value, label]) => (
                <DropdownMenuRadioItem key={value} value={value}>
                  {label}
                </DropdownMenuRadioItem>
              ))}
            </DropdownMenuRadioGroup>
          </Choices>
        </DropdownMenuGroup>
        <DropdownMenuSeparator />
        <DropdownMenuGroup>
          <DropdownMenuItem disabled={!active} onSelect={() => onChange({ ...NO_FILTER, text: filter.text, quick: filter.quick, sort: filter.sort })}>
            <XIcon />
            Filter zurücksetzen
          </DropdownMenuItem>
        </DropdownMenuGroup>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

/** The active choices in a row, each with the way to drop it. */
export function ActiveFilters({ filter, agents, projects, onChange }: BoardFilterMenuProps) {
  const chips = [
    ...filter.projects.map((id) => ({ key: id, label: projects.find((project) => project.id === id)?.name ?? id, next: { ...filter, projects: toggled(filter.projects, id) } })),
    ...filter.agents.map((id) => ({ key: id, label: id === NOBODY ? "nicht zugewiesen" : (agents.find((agent) => agent.id === id)?.name ?? id), next: { ...filter, agents: toggled(filter.agents, id) } })),
    ...filter.priorities.map((entry) => ({ key: entry, label: PRIORITY_LABEL[entry], next: { ...filter, priorities: toggled(filter.priorities, entry) } })),
    ...filter.statuses.map((entry) => ({ key: entry, label: STATUS_LABEL[entry], next: { ...filter, statuses: toggled(filter.statuses, entry) } })),
  ];
  if (!chips.length) return null;
  return (
    <ul aria-label="Aktive Filter" className="flex flex-wrap items-center gap-1.5">
      {chips.map(({ key, label, next }) => (
        <li key={key}>
          <Badge asChild variant="secondary">
            <button type="button" onClick={() => onChange(next)} aria-label={`Filter ${label} entfernen`}>
              {label}
              <XIcon />
            </button>
          </Badge>
        </li>
      ))}
    </ul>
  );
}
