"use client";

import { memo, useCallback } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { Building2Icon, ChartColumnIcon, CpuIcon, DatabaseIcon, FolderGit2Icon, GitBranchIcon, MessagesSquareIcon, ServerIcon, ShieldCheckIcon, SquareKanbanIcon, UsersIcon, type LucideIcon } from "lucide-react";
import {
  Sidebar,
  SidebarContent,
  SidebarFooter,
  SidebarGroup,
  SidebarGroupContent,
  SidebarGroupLabel,
  SidebarHeader,
  SidebarMenu,
  SidebarMenuButton,
  SidebarMenuItem,
  SidebarRail,
  useSidebar,
} from "@ugur/ui";
import type { ThreadProject } from "../../types";
import type { MainView } from "../inspector/selection";
import { setView, useView } from "../inspector/useInspector";
import { AccountMenu } from "./AccountMenu";
import { ScopeMenu } from "./ScopeMenu";

const VIEWS: { view: MainView; label: string; icon: LucideIcon }[] = [
  { view: "world", label: "Büro", icon: Building2Icon },
  { view: "board", label: "Tafel", icon: SquareKanbanIcon },
  { view: "projects", label: "Projekte", icon: FolderGit2Icon },
  { view: "chats", label: "Chats", icon: MessagesSquareIcon },
];

/** The sections of the settings one needs most; the settings themselves have all of them. */
const SETTINGS: { path: string; label: string; icon: LucideIcon }[] = [
  { path: "/settings/projects", label: "GitHub & Repositories", icon: GitBranchIcon },
  { path: "/settings/models", label: "Modelle & Schlüssel", icon: CpuIcon },
  { path: "/settings/usage", label: "Verbrauch & Limits", icon: ChartColumnIcon },
  { path: "/settings/organization", label: "Mitarbeiter & Rollen", icon: UsersIcon },
  { path: "/settings/autonomy", label: "Autonomie", icon: ShieldCheckIcon },
  { path: "/settings/machines", label: "Server & Rechner", icon: ServerIcon },
  { path: "/settings/data", label: "Datenbank", icon: DatabaseIcon },
];

const SettingsLinks = memo(function SettingsLinks({ pathname, onOpen }: { pathname: string; onOpen: () => void }) {
  return (
    <SidebarGroup>
      <SidebarGroupLabel>Einrichten</SidebarGroupLabel>
      <SidebarGroupContent>
        <SidebarMenu>
          {SETTINGS.map(({ path, label, icon: Icon }) => (
            <SidebarMenuItem key={path}>
              <SidebarMenuButton asChild isActive={pathname.startsWith(path)} tooltip={label}>
                <Link href={path} prefetch={false} onClick={onOpen}>
                  <Icon />
                  <span>{label}</span>
                </Link>
              </SidebarMenuButton>
            </SidebarMenuItem>
          ))}
        </SidebarMenu>
      </SidebarGroupContent>
    </SidebarGroup>
  );
});

/** Scope first, then the office's views, then what one sets up. Collapsed it keeps the icons with tooltips. */
export function OfficeSidebar({ projects }: { projects: ThreadProject[] }) {
  const pathname = usePathname();
  const { setOpenMobile } = useSidebar();
  const view = useView();
  const inSettings = pathname.startsWith("/settings");
  const close = useCallback(() => setOpenMobile(false), [setOpenMobile]);

  return (
    <Sidebar collapsible="icon" aria-label="Office">
      <SidebarHeader>
        <ScopeMenu projects={projects} />
      </SidebarHeader>

      <SidebarContent>
        <SidebarGroup>
          <SidebarGroupLabel>Office</SidebarGroupLabel>
          <SidebarGroupContent>
            <SidebarMenu>
              {VIEWS.map(({ view: target, label, icon: Icon }) => (
                <SidebarMenuItem key={target}>
                  <SidebarMenuButton asChild isActive={!inSettings && view === target} tooltip={label}>
                    <button
                      type="button"
                      onClick={() => {
                        setView(target);
                        close();
                      }}
                    >
                      <Icon />
                      <span>{label}</span>
                    </button>
                  </SidebarMenuButton>
                </SidebarMenuItem>
              ))}
            </SidebarMenu>
          </SidebarGroupContent>
        </SidebarGroup>

        <SettingsLinks pathname={pathname} onOpen={close} />
      </SidebarContent>

      <SidebarFooter>
        <AccountMenu />
      </SidebarFooter>
      <SidebarRail />
    </Sidebar>
  );
}
