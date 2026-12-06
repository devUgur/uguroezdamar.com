"use client";

import { cn } from "@ugur/core";
import { ChevronsUpDownIcon, Maximize2Icon, MessageSquarePlusIcon } from "lucide-react";
import {
  Button,
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@ugur/ui";
import type { OfficeScope, Thread } from "../../types";
import { useNow } from "../board/useNow";
import { threadMarker } from "../chat/threadState";
import { ThreadLink } from "../chat/ThreadLink";
import { ProjectDot, useProjectNames } from "../projects/marks";
import { KIND_ICON, KIND_LABEL, threadKind } from "../chat/threadKind";
import { groupThreads, whenText } from "./agentThreads";

const UNTITLED = "Ohne Titel";

interface ThreadSwitcherProps {
  agentName: string;
  /** The agent's conversations, newest first. */
  threads: Thread[];
  /** The one in sight; null while a new one is being written. */
  shown: Thread | null;
  scope: OfficeScope;
  /** Where a new conversation begins: the project of the office, or the company level. */
  newPlace: string;
  onPick: (threadId: string) => void;
  onNew: () => void;
}

/**
 * The head of the agent's conversation in the inspector: which one is in sight, and every other one a click away. On
 * the company level they are grouped by project, so it is clear where each was held.
 */
export function ThreadSwitcher({ agentName, threads, shown, scope, newPlace, onPick, onNew }: ThreadSwitcherProps) {
  const now = useNow(true, 30_000);
  const names = useProjectNames();
  const groups = groupThreads(threads);
  const kind = shown ? threadKind(shown) : null;
  const Icon = kind ? KIND_ICON[kind] : MessageSquarePlusIcon;
  const marker = shown ? threadMarker(shown.lastEvent) : null;
  const place = shown && scope === null ? (shown.projectId ? (names[shown.projectId] ?? shown.projectId) : "Firma") : null;
  const meta = shown && kind ? [place, KIND_LABEL[kind], now === null ? null : whenText(shown.updatedAt, now)].filter(Boolean).join(" · ") : newPlace;

  return (
    <div className="flex h-12 shrink-0 items-center gap-1 border-b border-border/60 pr-2 pl-1.5">
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <button
            type="button"
            aria-label={`Gespräche mit ${agentName}`}
            className="flex min-w-0 flex-1 items-center gap-2.5 rounded-md px-2 py-1 text-left transition-colors hover:bg-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring data-[state=open]:bg-accent"
          >
            <span className="relative flex size-7 shrink-0 items-center justify-center rounded-md bg-muted text-muted-foreground">
              <Icon className="size-3.5" />
              {marker ? <span aria-hidden className={cn("absolute -top-0.5 -right-0.5 size-2 rounded-full ring-2 ring-background", marker.className)} /> : null}
            </span>
            <span className="flex min-w-0 flex-1 flex-col gap-0.5 leading-tight">
              <span className="truncate text-sm font-medium">{shown ? (shown.title ?? UNTITLED) : "Neues Gespräch"}</span>
              <span className="truncate text-xs text-muted-foreground">
                {meta}
                {marker ? <span className="sr-only">, {marker.label}</span> : null}
              </span>
            </span>
            <span className="shrink-0 rounded-full bg-muted px-1.5 py-0.5 text-xs leading-none text-muted-foreground tabular-nums" title={`${threads.length} offene Gespräche`}>
              {threads.length}
            </span>
            <ChevronsUpDownIcon aria-hidden className="size-4 shrink-0 text-muted-foreground" />
          </button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="start" className="max-h-(--radix-dropdown-menu-content-available-height) w-(--radix-dropdown-menu-trigger-width) min-w-72 overflow-y-auto">
          <DropdownMenuItem onSelect={onNew}>
            <MessageSquarePlusIcon />
            <span className="flex min-w-0 flex-col">
              <span>Neues Gespräch</span>
              <span className="truncate text-xs text-muted-foreground">{newPlace}</span>
            </span>
          </DropdownMenuItem>
          <DropdownMenuSeparator />
          <DropdownMenuRadioGroup value={shown?.id ?? ""} onValueChange={onPick}>
            {groups.map((group) => (
              <DropdownMenuGroup key={group.projectId ?? ""}>
                {scope === null ? (
                  <DropdownMenuLabel className="flex items-center gap-1.5 text-xs font-normal text-muted-foreground">
                    <ProjectDot id={group.projectId} className="size-2" />
                    <span className="truncate">{group.projectId ? (names[group.projectId] ?? group.projectId) : "Firma, ohne Projekt"}</span>
                  </DropdownMenuLabel>
                ) : null}
                {group.threads.map((thread) => (
                  <ThreadItem key={thread.id} thread={thread} now={now} />
                ))}
              </DropdownMenuGroup>
            ))}
          </DropdownMenuRadioGroup>
        </DropdownMenuContent>
      </DropdownMenu>
      <Button type="button" variant="ghost" size="icon-sm" aria-label="Neues Gespräch" title="Neues Gespräch" onClick={onNew}>
        <MessageSquarePlusIcon />
      </Button>
      {shown ? (
        <Button asChild variant="ghost" size="icon-sm">
          <ThreadLink threadId={shown.id} aria-label="Gespräch in voller Breite" title="Gespräch in voller Breite">
            <Maximize2Icon />
          </ThreadLink>
        </Button>
      ) : null}
    </div>
  );
}

/** One conversation in the list: what it is about, how it came about, when it last moved, and whether it runs. */
function ThreadItem({ thread, now }: { thread: Thread; now: number | null }) {
  const kind = threadKind(thread);
  const Icon = KIND_ICON[kind];
  const marker = threadMarker(thread.lastEvent);
  return (
    <DropdownMenuRadioItem value={thread.id} className="items-start">
      <Icon className="mt-0.5 text-muted-foreground" />
      <span className="flex min-w-0 flex-1 flex-col">
        <span className="truncate">{thread.title ?? UNTITLED}</span>
        <span className="truncate text-xs text-muted-foreground">
          {KIND_LABEL[kind]}
          {now === null ? null : ` · ${whenText(thread.updatedAt, now)}`}
        </span>
      </span>
      {marker ? (
        <span className="mt-1.5 flex shrink-0 items-center" title={marker.label}>
          <span aria-hidden className={cn("size-2 rounded-full", marker.className)} />
          <span className="sr-only">{marker.label}</span>
        </span>
      ) : null}
    </DropdownMenuRadioItem>
  );
}
