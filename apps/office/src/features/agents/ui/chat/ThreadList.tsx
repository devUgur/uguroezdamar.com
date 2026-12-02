"use client";

import { cn } from "@ugur/core";
import { PlusIcon } from "lucide-react";
import { Button, Skeleton } from "@ugur/ui";
import type { OfficeScope, Thread } from "../../types";
import { ProjectDot, useProjectNames } from "../projects/marks";

const WORKING = new Set(["user_message", "thinking", "model_result", "tool_call", "tool_result", "stage_paused", "approval_decided"]);

function state(lastEvent: string | null): { label: string; className: string } | null {
  if (!lastEvent) return null;
  if (lastEvent === "approval_requested") return { label: "wartet auf Freigabe", className: "bg-room-planning" };
  if (lastEvent === "error" || lastEvent === "budget_blocked") return { label: "Fehler", className: "bg-destructive" };
  if (WORKING.has(lastEvent)) return { label: "arbeitet", className: "bg-room-dev motion-safe:animate-pulse" };
  return null;
}

interface ThreadListProps {
  /** Those of the scope, newest first; null while they load. */
  threads: Thread[] | null;
  scope: OfficeScope;
  selectedId: string | null;
  starting: boolean;
  onSelect: (threadId: string) => void;
  onStart: () => void;
}

/** The open conversations; the company level shows the project of each. */
export function ThreadList({ threads, scope, selectedId, starting, onSelect, onStart }: ThreadListProps) {
  const names = useProjectNames();
  return (
    <nav aria-label="Chats" className="flex h-full min-h-0 flex-col">
      <div className="p-2">
        <Button type="button" variant="outline" size="sm" className="w-full" onClick={onStart} disabled={starting}>
          <PlusIcon data-icon="inline-start" />
          Neuer Chat
        </Button>
      </div>
      <ol className="flex min-h-0 flex-1 flex-col gap-0.5 overflow-y-auto px-2 pb-2 [scrollbar-width:thin]">
        {threads === null ? [1, 2, 3, 4, 5].map((row) => <Skeleton key={row} className="h-8 shrink-0" />) : null}
        {threads?.length === 0 ? <li className="p-2 text-sm text-muted-foreground">{scope ? "In diesem Projekt noch keine Chats." : "Noch keine Chats."}</li> : null}
        {threads?.map((thread) => {
          const marker = state(thread.lastEvent);
          const selected = thread.id === selectedId;
          return (
            <li key={thread.id}>
              <button
                type="button"
                onClick={() => onSelect(thread.id)}
                aria-current={selected ? "true" : undefined}
                className={cn("flex w-full items-center gap-2 rounded-md px-2 py-1.5 text-left text-sm transition-colors hover:bg-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring", selected && "bg-accent font-medium")}
              >
                {scope ? null : <ProjectDot id={thread.projectId} className="size-2" />}
                <span className="flex min-w-0 flex-1 flex-col">
                  <span className="truncate">{thread.title ?? "Neuer Chat"}</span>
                  {/* Across projects every chat says where it belongs: the dot alone is a color, not a name. */}
                  {scope ? null : <span className="truncate text-xs font-normal text-muted-foreground">{thread.projectId ? (names[thread.projectId] ?? thread.projectId) : "Firma, ohne Projekt"}</span>}
                </span>
                {marker ? (
                  <span className="flex shrink-0 items-center" title={marker.label}>
                    <span aria-hidden className={cn("size-2 rounded-full", marker.className)} />
                    <span className="sr-only">{marker.label}</span>
                  </span>
                ) : null}
                <span className="shrink-0 text-xs text-muted-foreground">{new Date(thread.updatedAt * 1000).toLocaleDateString("de-DE", { day: "2-digit", month: "2-digit" })}</span>
              </button>
            </li>
          );
        })}
      </ol>
    </nav>
  );
}
