"use client";

import { memo } from "react";
import { ChevronsUpDownIcon, LayersIcon } from "lucide-react";
import { DropdownMenu, DropdownMenuContent, DropdownMenuTrigger, SidebarMenu, SidebarMenuButton, SidebarMenuItem, useSidebar } from "@ugur/ui";
import type { ThreadProject } from "../../types";
import { ProjectDot } from "../projects/marks";
import { ScopeChoices } from "../projects/ScopeChoices";
import { useScopeSwitch } from "../projects/useScopeSwitch";

/** The scope of the office: the whole company or one project as inner layer. Switching it reloads nothing. */
export const ScopeMenu = memo(function ScopeMenu({ projects }: { projects: ThreadProject[] }) {
  const { isMobile } = useSidebar();
  const { scope, project, change, manage } = useScopeSwitch(projects);

  return (
    <SidebarMenu>
      <SidebarMenuItem>
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <SidebarMenuButton size="lg" tooltip={project?.name ?? "Firma"} className="data-[state=open]:bg-sidebar-accent">
              <span className="flex aspect-square size-8 items-center justify-center rounded-lg bg-sidebar-primary text-sidebar-primary-foreground">{project ? <ProjectDot id={project.id} className="size-3.5" /> : <LayersIcon className="size-4" />}</span>
              <span className="grid flex-1 text-left leading-tight">
                <span className="truncate font-serif text-base">{project?.name ?? "Firma"}</span>
                <span className="truncate text-xs text-muted-foreground">{project ? (project.repo ?? "ohne Repository") : "alle Projekte"}</span>
              </span>
              <ChevronsUpDownIcon className="ml-auto" />
            </SidebarMenuButton>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="start" side={isMobile ? "bottom" : "right"} sideOffset={8} className="w-72">
            <ScopeChoices projects={projects} scope={scope} onChange={change} onManage={manage} />
          </DropdownMenuContent>
        </DropdownMenu>
      </SidebarMenuItem>
    </SidebarMenu>
  );
});
