"use client";

import { ActivityIcon, CirclePlusIcon, EyeIcon, HammerIcon, ListTodoIcon, MessageSquareIcon, MonitorIcon, PanelRightIcon, ShieldCheckIcon, SlidersHorizontalIcon, SquareKanbanIcon, TicketIcon, UserRoundIcon, XIcon, type LucideIcon } from "lucide-react";
import { DropdownMenuGroup, DropdownMenuItem, DropdownMenuLabel, DropdownMenuPortal, DropdownMenuSeparator, DropdownMenuSub, DropdownMenuSubContent, DropdownMenuSubTrigger } from "@ugur/ui";
import type { WaitReason } from "../../../../lib/wait";
import type { AgentSummary, Seat } from "../../types";
import type { Ticket } from "../board/tickets";
import type { AgentTab } from "../inspector/selection";
import { ACTIVITY_LABEL, type AgentActivity } from "../office/agentState";
import { AgentAvatar } from "./AgentAvatar";

/** What one can do with somebody of the office, wherever it is offered. */
export type AgentAction = { kind: "face" | "seat" | "tickets" | "new-task" | "work" | "release" } | { kind: "open"; tab: AgentTab } | { kind: "task"; id: string };

/** Somebody of the office with what the menus need to know. */
export interface PersonFacts {
  person: AgentSummary;
  activity: AgentActivity;
  /** Nobody is there to look at: their machine is off. */
  absent: boolean;
  ticket: Ticket | null;
  seat: Seat | null;
  selected: boolean;
  /** Why they have no work, while they are free (masterplan R3); null when not known or not free. */
  reason?: WaitReason | null;
}

interface AgentActionsProps {
  facts: PersonFacts;
  onAction: (action: AgentAction) => void;
  /** Names the person on top; left out where the menu already belongs to them. */
  titled?: boolean;
}

const VIEWS: { tab: AgentTab; label: string; icon: LucideIcon }[] = [
  { tab: "log", label: "Verlauf", icon: ActivityIcon },
  { tab: "work", label: "Arbeit", icon: ListTodoIcon },
  { tab: "settings", label: "Einstellungen", icon: SlidersHorizontalIcon },
  { tab: "profile", label: "Profil", icon: UserRoundIcon },
];

/** The menu of one person: for a right click in the world, the team menu and the inspector. */
export function AgentActions({ facts, onAction, titled = false }: AgentActionsProps) {
  const { person, activity, absent, ticket, seat, selected } = facts;
  return (
    <>
      {titled ? (
        <>
          <DropdownMenuLabel className="flex items-center gap-2.5 font-normal">
            <AgentAvatar agent={person} activity={activity} />
            <span className="grid min-w-0 leading-tight">
              <span className="truncate font-medium">{person.name}</span>
              <span className="truncate text-xs text-muted-foreground">{absent ? "offline" : ACTIVITY_LABEL[activity]}</span>
            </span>
          </DropdownMenuLabel>
          <DropdownMenuSeparator />
        </>
      ) : null}
      <DropdownMenuGroup>
        <DropdownMenuItem onSelect={() => onAction({ kind: "open", tab: "chat" })}>
          <MessageSquareIcon />
          Gespräch öffnen
        </DropdownMenuItem>
        <DropdownMenuItem onSelect={() => onAction({ kind: "open", tab: "permissions" })}>
          <ShieldCheckIcon />
          Berechtigungen
        </DropdownMenuItem>
        <DropdownMenuItem onSelect={() => onAction({ kind: "face" })}>
          <EyeIcon />
          {absent ? "Zum Platz" : "Hinsehen und folgen"}
        </DropdownMenuItem>
        <DropdownMenuSub>
          <DropdownMenuSubTrigger>
            <PanelRightIcon />
            Ansicht
          </DropdownMenuSubTrigger>
          <DropdownMenuPortal>
            <DropdownMenuSubContent>
              {VIEWS.map(({ tab, label, icon: Icon }) => (
                <DropdownMenuItem key={tab} onSelect={() => onAction({ kind: "open", tab })}>
                  <Icon />
                  {label}
                </DropdownMenuItem>
              ))}
            </DropdownMenuSubContent>
          </DropdownMenuPortal>
        </DropdownMenuSub>
        {seat ? (
          <DropdownMenuItem onSelect={() => onAction({ kind: "seat" })}>
            <MonitorIcon />
            {seat.kind === "cloud" ? "Arbeitsplatz ansehen" : "Rechner ansehen"}
          </DropdownMenuItem>
        ) : null}
      </DropdownMenuGroup>
      <DropdownMenuSeparator />
      <DropdownMenuGroup>
        {ticket ? (
          <DropdownMenuItem onSelect={() => onAction({ kind: "task", id: ticket.id })}>
            <TicketIcon />
            Aktuelles Ticket
          </DropdownMenuItem>
        ) : null}
        <DropdownMenuItem onSelect={() => onAction({ kind: "tickets" })}>
          <SquareKanbanIcon />
          Tickets auf der Tafel
        </DropdownMenuItem>
        <DropdownMenuItem onSelect={() => onAction({ kind: "new-task" })}>
          <CirclePlusIcon />
          Neue Aufgabe
        </DropdownMenuItem>
        <DropdownMenuItem onSelect={() => onAction({ kind: "work" })}>
          <HammerIcon />
          An die Arbeit schicken
        </DropdownMenuItem>
      </DropdownMenuGroup>
      {selected ? (
        <>
          <DropdownMenuSeparator />
          <DropdownMenuGroup>
            <DropdownMenuItem onSelect={() => onAction({ kind: "release" })}>
              <XIcon />
              Auswahl aufheben
            </DropdownMenuItem>
          </DropdownMenuGroup>
        </>
      ) : null}
    </>
  );
}
