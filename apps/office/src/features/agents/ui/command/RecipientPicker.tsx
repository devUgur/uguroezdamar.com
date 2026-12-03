"use client";

import { ChevronUpIcon, UsersIcon } from "lucide-react";
import { Button, DropdownMenu, DropdownMenuCheckboxItem, DropdownMenuContent, DropdownMenuLabel, DropdownMenuSeparator, DropdownMenuTrigger } from "@ugur/ui";
import type { AgentSummary } from "../../types";
import { AgentAvatar } from "../hud/AgentAvatar";
import { ACTIVITY_LABEL, type AgentLiveState } from "../office/agentState";
import { recipientIds, recipientLabel, toggleRecipient, type Recipients } from "./recipients";

interface RecipientPickerProps {
  /** Everybody one can talk to: the agents, the developer once per seat. */
  agents: AgentSummary[];
  /** Whose machine is off. They still answer, but nothing runs there. */
  absent: readonly string[];
  states: Record<string, AgentLiveState>;
  value: Recipients;
  onChange: (value: Recipients) => void;
}

/** Keeps the menu open: a group is put together with several clicks. */
const stayOpen = (event: Event) => event.preventDefault();

/** To whom the message goes: one agent, several, or all of them. */
export function RecipientPicker({ agents, absent, states, value, onChange }: RecipientPickerProps) {
  const chosen = recipientIds(value, agents);
  const first = agents.find((agent) => agent.id === chosen[0]);
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button type="button" variant="ghost" size="sm" className="h-9 max-w-44 shrink-0 gap-1.5 rounded-full px-2" aria-label={`Empfänger: ${recipientLabel(value, agents)}`}>
          {value !== "all" && chosen.length === 1 && first ? <AgentAvatar agent={first} size="sm" /> : <UsersIcon />}
          <span className="truncate">{recipientLabel(value, agents)}</span>
          <ChevronUpIcon className="text-muted-foreground" />
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent side="top" align="start" sideOffset={10} className="max-h-[min(28rem,var(--radix-dropdown-menu-content-available-height))] w-72 overflow-y-auto">
        <DropdownMenuLabel className="text-xs font-normal text-muted-foreground">Nachricht geht an</DropdownMenuLabel>
        <DropdownMenuCheckboxItem checked={value === "all"} onSelect={stayOpen} onCheckedChange={(all) => onChange(all ? "all" : agents[0] ? [agents[0].id] : [])}>
          <UsersIcon />
          <span className="grid min-w-0 leading-tight">
            <span>Ganzes Team</span>
            <span className="text-xs text-muted-foreground">Der Assistent verteilt: ein Lauf statt {agents.length}</span>
          </span>
        </DropdownMenuCheckboxItem>
        <DropdownMenuSeparator />
        <DropdownMenuLabel className="text-xs font-normal text-muted-foreground">Gezielt (jeder ein eigener Lauf)</DropdownMenuLabel>
        {agents.map((agent) => (
          <DropdownMenuCheckboxItem key={agent.id} checked={value !== "all" && chosen.includes(agent.id)} onSelect={stayOpen} onCheckedChange={() => onChange(toggleRecipient(value, agent.id, agents))}>
            <AgentAvatar agent={agent} activity={states[agent.id]?.activity} size="sm" />
            <span className="grid min-w-0 leading-tight">
              <span className="truncate">{agent.name}</span>
              <span className="truncate text-xs text-muted-foreground">{absent.includes(agent.id) ? "Rechner offline · antwortet über die Cloud" : ACTIVITY_LABEL[states[agent.id]?.activity ?? "idle"]}</span>
            </span>
          </DropdownMenuCheckboxItem>
        ))}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
