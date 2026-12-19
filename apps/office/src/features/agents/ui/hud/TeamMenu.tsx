"use client";

import { memo, useState } from "react";
import { ChevronDownIcon, HouseIcon, UsersIcon } from "lucide-react";
import { AvatarGroup, Button, DropdownMenu, DropdownMenuContent, DropdownMenuGroup, DropdownMenuItem, DropdownMenuLabel, DropdownMenuPortal, DropdownMenuSeparator, DropdownMenuSub, DropdownMenuSubContent, DropdownMenuSubTrigger, DropdownMenuTrigger } from "@ugur/ui";
import type { OfficeScope } from "../../types";
import type { OfficeSimulation } from "../../world/simulation";
import { ACTIVITY_LABEL, type AgentActivity } from "../office/agentState";
import { ProjectDot } from "../projects/marks";
import { isElsewhere } from "../projects/summary";
import { CAPTION_LABEL } from "../world/captions";
import { useCaption } from "../world/useOfficeSimulation";
import { AgentActions, type AgentAction, type PersonFacts } from "./AgentActions";
import { AgentAvatar } from "./AgentAvatar";

interface TeamMenuProps {
  team: PersonFacts[];
  /** Inside of a project, whoever works in another one is listed apart. */
  scope: OfficeScope;
  simulation: OfficeSimulation;
  /** Choosing somebody: the camera goes there. */
  onPick: (id: string) => void;
  onAction: (id: string, action: AgentAction) => void;
  onOverview: () => void;
}

const GROUPS: { label: string; activities: AgentActivity[] }[] = [
  { label: "Braucht dich", activities: ["waiting", "error"] },
  { label: "Arbeitet", activities: ["working"] },
  { label: "Frei", activities: ["idle"] },
];

/** One person: a click goes there, the submenu offers everything else. */
function Member({ facts, simulation, onPick, onAction }: { facts: PersonFacts } & Pick<TeamMenuProps, "simulation" | "onPick" | "onAction">) {
  const { person, activity, absent, ticket, reason } = facts;
  const caption = useCaption(simulation, person.id);
  const doing = absent ? "offline" : activity === "idle" ? (caption ? CAPTION_LABEL[caption] : (reason?.label ?? ACTIVITY_LABEL.idle)) : (ticket?.title ?? ACTIVITY_LABEL[activity]);
  return (
    <DropdownMenuSub>
      <DropdownMenuSubTrigger onClick={() => onPick(person.id)} className="gap-3 py-1.5">
        <AgentAvatar agent={person} activity={absent ? undefined : activity} className={absent ? "opacity-60" : undefined} />
        <span className="grid min-w-0 flex-1 leading-tight">
          <span className="truncate font-medium">{person.name}</span>
          <span className="flex min-w-0 items-center gap-1.5 text-xs text-muted-foreground">
            {ticket && !absent && activity !== "idle" ? <ProjectDot id={ticket.projectId} className="size-2" /> : null}
            <span className="truncate" title={activity === "idle" && !absent ? reason?.text : undefined}>{doing}</span>
          </span>
        </span>
      </DropdownMenuSubTrigger>
      <DropdownMenuPortal>
        <DropdownMenuSubContent className="w-56">
          <AgentActions facts={facts} onAction={(action) => onAction(person.id, action)} />
        </DropdownMenuSubContent>
      </DropdownMenuPortal>
    </DropdownMenuSub>
  );
}

/** The team with faces, by what matters first. */
export const TeamMenu = memo(function TeamMenu({ team, scope, simulation, onPick, onAction, onOverview }: TeamMenuProps) {
  const [open, setOpen] = useState(false);
  const pick = (id: string) => {
    onPick(id);
    // The entry of a submenu does not close the menu on its own.
    setOpen(false);
  };
  const chosen = team.find((facts) => facts.selected) ?? null;
  const here = team.filter((facts) => !facts.absent && !(facts.activity !== "idle" && isElsewhere(facts.ticket, scope)));
  const groups = [
    ...GROUPS.map(({ label, activities }) => ({ label, members: here.filter((facts) => activities.includes(facts.activity)) })),
    { label: "In einem anderen Projekt", members: team.filter((facts) => !facts.absent && !here.includes(facts)) },
    { label: "Offline", members: team.filter((facts) => facts.absent) },
  ].filter(({ members }) => members.length);
  return (
    <DropdownMenu open={open} onOpenChange={setOpen}>
      <DropdownMenuTrigger asChild>
        <Button type="button" variant="ghost" size="sm" aria-label={chosen ? `Team, gewählt: ${chosen.person.name}` : "Team"}>
          {chosen ? (
            <AgentAvatar agent={chosen.person} activity={chosen.activity} size="sm" />
          ) : (
            <AvatarGroup className="hidden @lg:flex">
              {team.slice(0, 3).map(({ person }) => (
                <AgentAvatar key={person.id} agent={person} size="sm" className="rounded-full ring-2 ring-background" />
              ))}
            </AvatarGroup>
          )}
          {chosen ? null : <UsersIcon className="@lg:hidden" />}
          <span className="hidden max-w-32 truncate @xl:inline">{chosen?.person.name ?? "Team"}</span>
          <ChevronDownIcon className="hidden text-muted-foreground @md:block" />
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="start" sideOffset={8} className="w-72">
        {groups.map(({ label, members }) => (
          <DropdownMenuGroup key={label}>
            <DropdownMenuLabel className="text-xs font-normal text-muted-foreground">{label}</DropdownMenuLabel>
            {members.map((facts) => (
              <Member key={facts.person.id} facts={facts} simulation={simulation} onPick={pick} onAction={onAction} />
            ))}
          </DropdownMenuGroup>
        ))}
        <DropdownMenuSeparator />
        <DropdownMenuGroup>
          <DropdownMenuItem onSelect={onOverview}>
            <HouseIcon />
            Ganzes Büro zeigen
          </DropdownMenuItem>
        </DropdownMenuGroup>
      </DropdownMenuContent>
    </DropdownMenu>
  );
});
