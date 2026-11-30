"use client";

import { usePathname, useRouter } from "next/navigation";
import { ChevronsUpDownIcon, FolderGit2Icon, LayersIcon, LockIcon, PlusIcon } from "lucide-react";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
  SidebarMenu,
  SidebarMenuButton,
  SidebarMenuItem,
  useSidebar,
} from "@ugur/ui";
import type { ThreadProject } from "../../types";
import { useOfficeScope } from "../office/useOfficeScope";
import { usePortalUrl } from "../portal";

/** The radio group needs a string; this one stands for the company level. */
const COMPANY = "__company";

/** The scope of the office: the whole company or one project as inner layer. Switching it reloads nothing. */
export function ScopeMenu({ projects }: { projects: ThreadProject[] }) {
  const pathname = usePathname();
  const router = useRouter();
  const portalUrl = usePortalUrl();
  const { isMobile } = useSidebar();
  const [scope, setScope] = useOfficeScope(projects);
  const project = projects.find((entry) => entry.id === scope) ?? null;

  function change(value: string) {
    const next = value === COMPANY ? null : value;
    if (pathname.startsWith("/chat")) router.push(next ? `/?project=${encodeURIComponent(next)}` : "/");
    else setScope(next);
  }

  return (
    <SidebarMenu>
      <SidebarMenuItem>
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <SidebarMenuButton size="lg" tooltip={project?.name ?? "Firma"} className="data-[state=open]:bg-sidebar-accent">
              <span className="flex aspect-square size-8 items-center justify-center rounded-lg bg-sidebar-primary text-sidebar-primary-foreground">{project ? <FolderGit2Icon className="size-4" /> : <LayersIcon className="size-4" />}</span>
              <span className="grid flex-1 text-left leading-tight">
                <span className="truncate font-serif text-base">{project?.name ?? "Firma"}</span>
                <span className="truncate text-xs text-muted-foreground">{project ? (project.repo ?? "ohne Repository") : "alle Projekte"}</span>
              </span>
              <ChevronsUpDownIcon className="ml-auto" />
            </SidebarMenuButton>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="start" side={isMobile ? "bottom" : "right"} sideOffset={8} className="w-72">
            <DropdownMenuLabel>Bereich</DropdownMenuLabel>
            <DropdownMenuRadioGroup value={scope ?? COMPANY} onValueChange={change}>
              <DropdownMenuRadioItem value={COMPANY}>
                <LayersIcon />
                Firma
                <span className="ml-auto text-xs text-muted-foreground">alle Projekte</span>
              </DropdownMenuRadioItem>
              {projects.length ? (
                <>
                  <DropdownMenuSeparator />
                  <DropdownMenuLabel className="text-xs font-normal text-muted-foreground">Projekte</DropdownMenuLabel>
                  {projects.map((entry) => (
                    <DropdownMenuRadioItem key={entry.id} value={entry.id}>
                      <span className="min-w-0 flex-1 truncate">{entry.name}</span>
                      {entry.visibility === "private" ? <LockIcon aria-label="privat" /> : null}
                    </DropdownMenuRadioItem>
                  ))}
                </>
              ) : null}
            </DropdownMenuRadioGroup>
            <DropdownMenuSeparator />
            <DropdownMenuGroup>
              <DropdownMenuItem asChild>
                <a href={`${portalUrl}/projects`}>
                  <PlusIcon />
                  Repository hinzufügen
                </a>
              </DropdownMenuItem>
            </DropdownMenuGroup>
          </DropdownMenuContent>
        </DropdownMenu>
      </SidebarMenuItem>
    </SidebarMenu>
  );
}
