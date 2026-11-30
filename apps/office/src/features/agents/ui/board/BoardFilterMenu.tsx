"use client";

import { FlagIcon, ListFilterIcon, SquareKanbanIcon, UsersIcon, XIcon } from "lucide-react";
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
  DropdownMenuSeparator,
  DropdownMenuSub,
  DropdownMenuSubContent,
  DropdownMenuSubTrigger,
  DropdownMenuTrigger,
} from "@ugur/ui";
import type { AgentSummary } from "../../types";
import { AgentAvatar } from "../hud/AgentAvatar";
import { COLUMNS, STATUS_LABEL } from "./board";
import { activeChoices, NOBODY, NO_FILTER, PRIORITIES, PRIORITY_LABEL, toggled, type BoardFilter } from "./filter";

interface BoardFilterMenuProps {
  filter: BoardFilter;
  agents: AgentSummary[];
  onChange: (filter: BoardFilter) => void;
}

/** The menu stays open while one ticks several boxes. */
const keepOpen = (event: Event) => event.preventDefault();

function Choices({ icon, label, count, children }: { icon: ReactNode; label: string; count: number; children: ReactNode }) {
  return (
    <DropdownMenuSub>
      <DropdownMenuSubTrigger>
        {icon}
        <span className="flex-1">{label}</span>
        {count ? <span className="font-mono text-xs text-muted-foreground">{count}</span> : null}
      </DropdownMenuSubTrigger>
      <DropdownMenuPortal>
        <DropdownMenuSubContent className="w-52">{children}</DropdownMenuSubContent>
      </DropdownMenuPortal>
    </DropdownMenuSub>
  );
}

export function BoardFilterMenu({ filter, agents, onChange }: BoardFilterMenuProps) {
  const active = activeChoices(filter);
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button type="button" variant="outline" size="sm" aria-label={active ? `Filter, ${active} aktiv` : "Filter"}>
          <ListFilterIcon />
          <span className="hidden sm:inline">Filter</span>
          {active ? <Badge>{active}</Badge> : null}
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="w-52">
        <DropdownMenuGroup>
          <Choices icon={<UsersIcon />} label="Zuständig" count={filter.agents.length}>
            {agents.map((agent) => (
              <DropdownMenuCheckboxItem key={agent.id} checked={filter.agents.includes(agent.id)} onSelect={keepOpen} onCheckedChange={() => onChange({ ...filter, agents: toggled(filter.agents, agent.id) })}>
                <AgentAvatar agent={agent} size="sm" />
                <span className="truncate">{agent.name}</span>
              </DropdownMenuCheckboxItem>
            ))}
            <DropdownMenuSeparator />
            <DropdownMenuCheckboxItem checked={filter.agents.includes(NOBODY)} onSelect={keepOpen} onCheckedChange={() => onChange({ ...filter, agents: toggled(filter.agents, NOBODY) })}>
              nicht zugewiesen
            </DropdownMenuCheckboxItem>
          </Choices>
          <Choices icon={<FlagIcon />} label="Priorität" count={filter.priorities.length}>
            {PRIORITIES.map((priority) => (
              <DropdownMenuCheckboxItem key={priority} checked={filter.priorities.includes(priority)} onSelect={keepOpen} onCheckedChange={() => onChange({ ...filter, priorities: toggled(filter.priorities, priority) })}>
                {PRIORITY_LABEL[priority]}
              </DropdownMenuCheckboxItem>
            ))}
          </Choices>
          <Choices icon={<SquareKanbanIcon />} label="Status" count={filter.statuses.length}>
            {COLUMNS.map(({ status, label }) => (
              <DropdownMenuCheckboxItem key={status} checked={filter.statuses.includes(status)} onSelect={keepOpen} onCheckedChange={() => onChange({ ...filter, statuses: toggled(filter.statuses, status) })}>
                {label}
              </DropdownMenuCheckboxItem>
            ))}
          </Choices>
        </DropdownMenuGroup>
        <DropdownMenuSeparator />
        <DropdownMenuGroup>
          <DropdownMenuItem disabled={!active} onSelect={() => onChange({ ...NO_FILTER, text: filter.text })}>
            <XIcon />
            Filter zurücksetzen
          </DropdownMenuItem>
        </DropdownMenuGroup>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

/** The active choices in a row, each with the way to drop it. */
export function ActiveFilters({ filter, agents, onChange }: BoardFilterMenuProps) {
  const chips = [
    ...filter.agents.map((id) => ({ key: id, label: id === NOBODY ? "nicht zugewiesen" : (agents.find((agent) => agent.id === id)?.name ?? id), next: { ...filter, agents: toggled(filter.agents, id) } })),
    ...filter.priorities.map((entry) => ({ key: entry, label: PRIORITY_LABEL[entry], next: { ...filter, priorities: toggled(filter.priorities, entry) } })),
    ...filter.statuses.map((entry) => ({ key: entry, label: STATUS_LABEL[entry], next: { ...filter, statuses: toggled(filter.statuses, entry) } })),
  ];
  if (!chips.length) return null;
  return (
    <ul aria-label="Aktive Filter" className="flex flex-wrap gap-1.5">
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
