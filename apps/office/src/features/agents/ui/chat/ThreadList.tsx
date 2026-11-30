"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { cn } from "@ugur/core";
import { PlusIcon } from "lucide-react";
import { Button } from "@ugur/ui";
import { createThread } from "../../actions";
import type { Thread, ThreadProject } from "../../types";
import { useOfficeScope } from "../office/useOfficeScope";
import { ProjectDot } from "../projects/marks";

const WORKING = new Set(["user_message", "thinking", "model_result", "tool_call", "tool_result", "stage_paused", "approval_decided"]);

function state(lastEvent: string | null): { label: string; className: string } | null {
  if (!lastEvent) return null;
  if (lastEvent === "approval_requested") return { label: "wartet auf Freigabe", className: "bg-room-planning" };
  if (lastEvent === "error" || lastEvent === "budget_blocked") return { label: "Fehler", className: "bg-destructive" };
  if (WORKING.has(lastEvent)) return { label: "arbeitet", className: "bg-room-dev motion-safe:animate-pulse" };
  return null;
}

/** The open threads of the scope, newest first; the company level shows all of them with their project. */
export function ThreadList({ threads, projects }: { threads: Thread[]; projects: ThreadProject[] }) {
  const pathname = usePathname();
  const [scope] = useOfficeScope(projects);
  const shown = scope ? threads.filter((thread) => thread.projectId === scope) : threads;
  return (
    <nav aria-label="Chats" className="flex h-full min-h-0 flex-col">
      <form action={createThread} className="p-2">
        {scope ? <input type="hidden" name="projectId" value={scope} /> : null}
        <Button type="submit" variant="outline" size="sm" className="w-full">
          <PlusIcon data-icon="inline-start" />
          Neuer Chat
        </Button>
      </form>
      <ol className="flex min-h-0 flex-1 flex-col gap-0.5 overflow-y-auto px-2 pb-2">
        {shown.length === 0 ? <li className="p-2 text-sm text-muted-foreground">{scope ? "In diesem Projekt noch keine Chats." : "Noch keine Chats."}</li> : null}
        {shown.map((thread) => {
          const href = `/chat/${thread.id}`;
          const marker = state(thread.lastEvent);
          return (
            <li key={thread.id}>
              <Link
                href={scope ? `${href}?project=${encodeURIComponent(scope)}` : href}
                aria-current={pathname === href ? "page" : undefined}
                className={cn("flex items-center gap-2 rounded-md px-2 py-1.5 text-sm transition-colors hover:bg-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring", pathname === href && "bg-accent font-medium")}
              >
                {scope ? null : <ProjectDot id={thread.projectId} className="size-2" />}
                <span className="min-w-0 flex-1 truncate">{thread.title ?? "Neuer Chat"}</span>
                {marker ? (
                  <span className="flex shrink-0 items-center" title={marker.label}>
                    <span aria-hidden className={cn("size-2 rounded-full", marker.className)} />
                    <span className="sr-only">{marker.label}</span>
                  </span>
                ) : null}
                <span className="shrink-0 text-xs text-muted-foreground">{new Date(thread.updatedAt * 1000).toLocaleDateString("de-DE", { day: "2-digit", month: "2-digit" })}</span>
              </Link>
            </li>
          );
        })}
      </ol>
    </nav>
  );
}
