"use client";

import { ChevronDownIcon, HouseIcon, ListTodoIcon, MessageSquareIcon, SlidersHorizontalIcon, UserRoundIcon, UsersIcon, type LucideIcon } from "lucide-react";
import {
  AvatarGroup,
  Button,
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuPortal,
  DropdownMenuSeparator,
  DropdownMenuSub,
  DropdownMenuSubContent,
  DropdownMenuSubTrigger,
  DropdownMenuTrigger,
} from "@ugur/ui";
import type { AgentSummary } from "../../types";
import type { OfficeSimulation } from "../../world/simulation";
import type { AgentTab } from "../inspector/selection";
import { ACTIVITY_LABEL, type AgentActivity, type AgentLiveState } from "../office/agentState";
import { CAPTION_LABEL } from "../world/captions";
import { useCaption } from "../world/useOfficeSimulation";
import { AgentAvatar } from "./AgentAvatar";

interface TeamMenuProps {
  agents: AgentSummary[];
  states: Record<string, AgentLiveState>;
  simulation: OfficeSimulation;
  /** Whose machine is off. */
  absent: readonly string[];
  selectedId: string | null;
  /** What each agent works on, by agent id. */
  tickets: Readonly<Record<string, string>>;
  onSelect: (id: string, tab?: AgentTab) => void;
  onClear: () => void;
}

const GROUPS: { label: string; activities: AgentActivity[] }[] = [
  { label: "Braucht dich", activities: ["waiting", "error"] },
  { label: "Arbeitet", activities: ["working"] },
  { label: "Frei", activities: ["idle"] },
];

const VIEWS: { tab: AgentTab; label: string; icon: LucideIcon }[] = [
  { tab: "chat", label: "Gespräch", icon: MessageSquareIcon },
  { tab: "work", label: "Arbeit", icon: ListTodoIcon },
  { tab: "settings", label: "Einstellungen", icon: SlidersHorizontalIcon },
  { tab: "profile", label: "Profil", icon: UserRoundIcon },
];

function Member({ agent, activity, ticket, simulation, onSelect }: { agent: AgentSummary; activity: AgentActivity; ticket: string | undefined; simulation: OfficeSimulation; onSelect: () => void }) {
  const caption = useCaption(simulation, agent.id);
  return (
    <DropdownMenuItem onSelect={onSelect} className="gap-3 py-1.5">
      <AgentAvatar agent={agent} activity={activity} />
      <span className="grid min-w-0 flex-1 leading-tight">
        <span className="truncate font-medium">{agent.name}</span>
        <span className="truncate text-xs text-muted-foreground">{activity === "idle" ? (caption ? CAPTION_LABEL[caption] : ACTIVITY_LABEL.idle) : (ticket ?? ACTIVITY_LABEL[activity])}</span>
      </span>
    </DropdownMenuItem>
  );
}

/** The team with faces: choosing somebody moves the camera there and opens them in the inspector. */
export function TeamMenu({ agents, states, absent, simulation, selectedId, tickets, onSelect, onClear }: TeamMenuProps) {
  const selected = agents.find((agent) => agent.id === selectedId) ?? null;
  const activityOf = (id: string) => states[id]?.activity ?? "idle";
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button type="button" variant="ghost" size="sm" aria-label={selected ? `Team, gewählt: ${selected.name}` : "Team"}>
          {selected ? (
            <AgentAvatar agent={selected} activity={activityOf(selected.id)} size="sm" />
          ) : (
            <AvatarGroup className="hidden @lg:flex">
              {agents.slice(0, 3).map((agent) => (
                <AgentAvatar key={agent.id} agent={agent} size="sm" className="rounded-full ring-2 ring-background" />
              ))}
            </AvatarGroup>
          )}
          {selected ? null : <UsersIcon className="@lg:hidden" />}
          <span className="hidden max-w-32 truncate @xl:inline">{selected?.name ?? "Team"}</span>
          <ChevronDownIcon className="text-muted-foreground" />
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="start" sideOffset={8} className="w-72">
        {GROUPS.map(({ label, activities }) => {
          const members = agents.filter((agent) => !absent.includes(agent.id) && activities.includes(activityOf(agent.id)));
          if (!members.length) return null;
          return (
            <DropdownMenuGroup key={label}>
              <DropdownMenuLabel className="text-xs font-normal text-muted-foreground">{label}</DropdownMenuLabel>
              {members.map((agent) => (
                <Member key={agent.id} agent={agent} activity={activityOf(agent.id)} ticket={tickets[agent.id]} simulation={simulation} onSelect={() => onSelect(agent.id)} />
              ))}
            </DropdownMenuGroup>
          );
        })}
        {absent.length ? (
          <DropdownMenuGroup>
            <DropdownMenuLabel className="text-xs font-normal text-muted-foreground">Offline</DropdownMenuLabel>
            {agents
              .filter((agent) => absent.includes(agent.id))
              .map((agent) => (
                <DropdownMenuItem key={agent.id} onSelect={() => onSelect(agent.id)} className="gap-3 py-1.5 opacity-70">
                  <AgentAvatar agent={agent} />
                  <span className="truncate font-medium">{agent.name}</span>
                </DropdownMenuItem>
              ))}
          </DropdownMenuGroup>
        ) : null}
        <DropdownMenuSeparator />
        <DropdownMenuGroup>
          <DropdownMenuSub>
            <DropdownMenuSubTrigger>
              <SlidersHorizontalIcon />
              Direkt öffnen
            </DropdownMenuSubTrigger>
            <DropdownMenuPortal>
              <DropdownMenuSubContent className="w-56">
                {agents.map((agent) => (
                  <DropdownMenuSub key={agent.id}>
                    <DropdownMenuSubTrigger>
                      <AgentAvatar agent={agent} size="sm" />
                      <span className="truncate">{agent.name}</span>
                    </DropdownMenuSubTrigger>
                    <DropdownMenuPortal>
                      <DropdownMenuSubContent>
                        {VIEWS.map(({ tab, label, icon: Icon }) => (
                          <DropdownMenuItem key={tab} onSelect={() => onSelect(agent.id, tab)}>
                            <Icon />
                            {label}
                          </DropdownMenuItem>
                        ))}
                      </DropdownMenuSubContent>
                    </DropdownMenuPortal>
                  </DropdownMenuSub>
                ))}
              </DropdownMenuSubContent>
            </DropdownMenuPortal>
          </DropdownMenuSub>
          <DropdownMenuItem disabled={!selected} onSelect={onClear}>
            <HouseIcon />
            Auswahl aufheben
          </DropdownMenuItem>
        </DropdownMenuGroup>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
