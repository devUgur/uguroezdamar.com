import type { ReactNode } from "react";
import { SidebarTrigger } from "@ugur/ui";
import { listProjectsOrNone, listThreads, ThreadList, ThreadSheet, type Thread } from "@/src/features/agents";

/** All conversations of every scope; below md the list is a sheet. */
export default async function ChatLayout({ children }: { children: ReactNode }) {
  const projects = await listProjectsOrNone();
  let threads: Thread[] = [];
  let unavailable: string | null = null;
  try {
    threads = await listThreads();
  } catch (error) {
    unavailable = error instanceof Error ? error.message : "Agenten-API nicht erreichbar.";
  }

  return (
    <div className="flex h-full min-h-0 flex-col">
      <div className="flex h-11 shrink-0 items-center gap-2 border-b border-border px-2">
        <SidebarTrigger />
        <span className="font-serif text-base">Chats</span>
        <div className="ml-auto md:hidden">
          <ThreadSheet threads={threads} projects={projects} />
        </div>
      </div>
      <div className="grid min-h-0 flex-1 grid-cols-1 md:grid-cols-[15rem_1fr] lg:grid-cols-[17rem_1fr]">
        <aside className="hidden min-h-0 border-r border-border md:block">
          <ThreadList threads={threads} projects={projects} />
        </aside>
        <section className="min-h-0 min-w-0">{unavailable ? <p className="p-8 text-sm text-destructive">{unavailable}</p> : children}</section>
      </div>
    </div>
  );
}
