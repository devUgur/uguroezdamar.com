"use client";

import Link from "next/link";
import { cn } from "@ugur/core";
import { BookOpenIcon, HammerIcon, CirclePlusIcon, EllipsisVerticalIcon, ExternalLinkIcon, LockIcon, MessageSquareIcon, SlidersHorizontalIcon, SquareKanbanIcon } from "lucide-react";
import { AvatarGroup, Badge, Button, DropdownMenu, DropdownMenuContent, DropdownMenuGroup, DropdownMenuItem, DropdownMenuLabel, DropdownMenuRadioGroup, DropdownMenuRadioItem, DropdownMenuSeparator, DropdownMenuTrigger } from "@ugur/ui";
import { usd } from "@/src/lib/format";
import { isMode, MODE, MODES, type Mode } from "@/src/lib/mode";
import { projectFile } from "@/src/lib/scope";
import type { AgentSummary, EnvironmentOverview } from "../../types";
import { AgentAvatar } from "../hud/AgentAvatar";
import { EnvironmentChips } from "./EnvironmentChips";
import { LEVEL_LABEL } from "../office/autonomy";
import { ProjectDot } from "./marks";
import type { ProjectState } from "./summary";

/** What one can do with a project besides working in it. */
export type ProjectAction = "board" | "task" | "work" | "chat" | "autonomy";

interface ProjectCardProps {
  state: ProjectState;
  active: boolean;
  people: AgentSummary[];
  /** Its dev and production links (ADR 0063); undefined while unknown. */
  environments?: EnvironmentOverview;
  onChoose: () => void;
  onAction: (action: ProjectAction) => void;
  /** The owner picks how the project runs (structure plan S1). */
  onMode: (mode: Mode) => void;
}

function Count({ label, value, alert = false }: { label: string; value: number; alert?: boolean }) {
  return (
    <div className="flex flex-col">
      <dd className={cn("font-mono text-base leading-tight", alert && value ? "text-destructive" : !value && "text-muted-foreground")}>{value}</dd>
      <dt className="text-xs text-muted-foreground">{label}</dt>
    </div>
  );
}

/** One repository with its work. The card itself makes it the scope of the office; its menu does everything else. */
export function ProjectCard({ state, active, people, environments, onChoose, onAction, onMode }: ProjectCardProps) {
  const { project, level, mode, costUsd } = state;
  return (
    <article
      className={cn(
        "relative flex min-w-0 flex-col gap-3 rounded-lg border bg-card/60 p-4 transition-colors hover:bg-card focus-within:ring-2 focus-within:ring-ring",
        active ? "border-ring bg-card" : "border-border/60",
      )}
    >
      <header className="flex items-start gap-2.5">
        <ProjectDot id={project.id} className="mt-1.5 size-3" />
        <div className="min-w-0 flex-1">
          <h3 className="flex items-center gap-2 font-sans text-sm font-semibold tracking-normal">
            <button type="button" onClick={onChoose} aria-pressed={active} className="truncate text-left outline-none after:absolute after:inset-0 after:rounded-lg">
              {project.name}
            </button>
            {project.visibility === "private" ? <LockIcon aria-label="privat" className="size-3.5 shrink-0 text-muted-foreground" /> : null}
            {active ? <Badge variant="secondary">gewählt</Badge> : null}
          </h3>
          <p className="truncate font-mono text-xs text-muted-foreground">{project.repo ?? "ohne Repository"}</p>
        </div>
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <Button type="button" variant="ghost" size="icon-sm" aria-label={`Mehr zu ${project.name}`} className="relative z-10 -mt-1 -mr-1.5">
              <EllipsisVerticalIcon />
            </Button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end" className="w-56">
            <DropdownMenuGroup>
              <DropdownMenuItem onSelect={() => onAction("board")}>
                <SquareKanbanIcon />
                Tafel
              </DropdownMenuItem>
              <DropdownMenuItem onSelect={() => onAction("task")}>
                <CirclePlusIcon />
                Neue Aufgabe
              </DropdownMenuItem>
              <DropdownMenuItem onSelect={() => onAction("work")}>
                <HammerIcon />
                An die Arbeit schicken
              </DropdownMenuItem>
              <DropdownMenuItem onSelect={() => onAction("chat")}>
                <MessageSquareIcon />
                Mit dem Team sprechen
              </DropdownMenuItem>
            </DropdownMenuGroup>
            <DropdownMenuSeparator />
            {mode ? (
              <>
                <DropdownMenuLabel className="text-xs font-normal text-muted-foreground">Betriebsart</DropdownMenuLabel>
                <DropdownMenuRadioGroup value={mode} onValueChange={(next) => (isMode(next) && next !== mode ? onMode(next) : undefined)}>
                  {MODES.map((option) => (
                    <DropdownMenuRadioItem key={option} value={option}>
                      {MODE[option].label}
                    </DropdownMenuRadioItem>
                  ))}
                </DropdownMenuRadioGroup>
                <DropdownMenuSeparator />
              </>
            ) : null}
            <DropdownMenuGroup>
              <DropdownMenuItem onSelect={() => onAction("autonomy")}>
                <SlidersHorizontalIcon />
                Berechtigungen
              </DropdownMenuItem>
              <DropdownMenuItem asChild>
                <Link href={projectFile(project.id)} prefetch={false}>
                  <BookOpenIcon />
                  Projektakte
                </Link>
              </DropdownMenuItem>
              {project.repo ? (
                <DropdownMenuItem asChild>
                  <a href={`https://github.com/${project.repo}`} target="_blank" rel="noreferrer">
                    <ExternalLinkIcon />
                    Auf GitHub öffnen
                  </a>
                </DropdownMenuItem>
              ) : null}
            </DropdownMenuGroup>
          </DropdownMenuContent>
        </DropdownMenu>
      </header>

      <dl className="grid grid-cols-4 gap-2">
        <Count label="offen" value={state.open} />
        <Count label="läuft" value={state.running} />
        <Count label="blockiert" value={state.blocked} alert />
        <Count label="für dich" value={state.waiting} alert />
      </dl>

      <EnvironmentChips projectId={project.id} overview={environments} />

      <footer className="mt-auto flex min-h-6 items-center gap-2 text-xs text-muted-foreground">
        {people.length ? (
          <>
            <AvatarGroup>
              {people.slice(0, 4).map((person) => (
                <AgentAvatar key={person.id} agent={person} size="sm" className="rounded-full ring-2 ring-card" />
              ))}
            </AvatarGroup>
            <span className="min-w-0 truncate">{people.map((person) => person.name).join(", ")}</span>
          </>
        ) : (
          <span>niemand daran</span>
        )}
        <span className="ml-auto flex shrink-0 items-center gap-2">
          {mode ? <span title="Betriebsart">{MODE[mode].label}</span> : level ? <span title="Stufe">{LEVEL_LABEL[level]}</span> : null}
          {costUsd === null ? null : (
            <span className="font-mono" title="Verbrauch heute">
              {usd(costUsd)}
            </span>
          )}
        </span>
      </footer>
    </article>
  );
}
