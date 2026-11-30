"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { Building2Icon, ChartColumnIcon, CpuIcon, DatabaseIcon, FolderGit2Icon, MessagesSquareIcon, ServerIcon, ShieldCheckIcon, SquareKanbanIcon, UsersIcon, type LucideIcon } from "lucide-react";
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
import { useInspector } from "../inspector/useInspector";
import { useOfficeScope } from "../office/useOfficeScope";
import { AccountMenu } from "./AccountMenu";
import { ScopeMenu } from "./ScopeMenu";

/** The sections of the settings one needs most; the settings themselves have all of them. */
const SETTINGS: { path: string; label: string; icon: LucideIcon }[] = [
  { path: "/settings/projects", label: "Projekte & GitHub", icon: FolderGit2Icon },
  { path: "/settings/models", label: "Modelle & Schlüssel", icon: CpuIcon },
  { path: "/settings/usage", label: "Verbrauch & Limits", icon: ChartColumnIcon },
  { path: "/settings/organization", label: "Mitarbeiter & Rollen", icon: UsersIcon },
  { path: "/settings/autonomy", label: "Autonomie", icon: ShieldCheckIcon },
  { path: "/settings/machines", label: "Server & Rechner", icon: ServerIcon },
  { path: "/settings/data", label: "Datenbank", icon: DatabaseIcon },
];

/** Scope first, then the office's views, then what one sets up. Collapsed it keeps the icons with tooltips. */
export function OfficeSidebar({ projects }: { projects: ThreadProject[] }) {
  const pathname = usePathname();
  const { setOpenMobile } = useSidebar();
  const [scope] = useOfficeScope(projects);
  const { view, setView } = useInspector();
  // The lab shows the same room on another path.
  const inChat = pathname.startsWith("/chat");
  const inSettings = pathname.startsWith("/settings");
  /** Another page than the office: its views are links then. */
  const elsewhere = inChat || inSettings;
  const boardOpen = !elsewhere && view === "board";
  const roomHref = scope ? `/?project=${encodeURIComponent(scope)}` : "/";
  const boardHref = `${roomHref}${scope ? "&" : "?"}view=board`;
  const close = () => setOpenMobile(false);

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
              <SidebarMenuItem>
                <SidebarMenuButton asChild isActive={!elsewhere && !boardOpen} tooltip="Büro">
                  {elsewhere ? (
                    <Link href={roomHref} prefetch={false} onClick={close}>
                      <Building2Icon />
                      <span>Büro</span>
                    </Link>
                  ) : (
                    <button
                      type="button"
                      onClick={() => {
                        setView("world");
                        close();
                      }}
                    >
                      <Building2Icon />
                      <span>Büro</span>
                    </button>
                  )}
                </SidebarMenuButton>
              </SidebarMenuItem>
              <SidebarMenuItem>
                <SidebarMenuButton asChild isActive={boardOpen} tooltip="Tafel">
                  {elsewhere ? (
                    <Link href={boardHref} prefetch={false} onClick={close}>
                      <SquareKanbanIcon />
                      <span>Tafel</span>
                    </Link>
                  ) : (
                    <button
                      type="button"
                      onClick={() => {
                        setView("board");
                        close();
                      }}
                    >
                      <SquareKanbanIcon />
                      <span>Tafel</span>
                    </button>
                  )}
                </SidebarMenuButton>
              </SidebarMenuItem>
              <SidebarMenuItem>
                <SidebarMenuButton asChild isActive={inChat} tooltip="Chats">
                  <Link href="/chat" onClick={close}>
                    <MessagesSquareIcon />
                    <span>Chats</span>
                  </Link>
                </SidebarMenuButton>
              </SidebarMenuItem>
            </SidebarMenu>
          </SidebarGroupContent>
        </SidebarGroup>

        <SidebarGroup>
          <SidebarGroupLabel>Einrichten</SidebarGroupLabel>
          <SidebarGroupContent>
            <SidebarMenu>
              {SETTINGS.map(({ path, label, icon: Icon }) => (
                <SidebarMenuItem key={path}>
                  <SidebarMenuButton asChild isActive={pathname.startsWith(path)} tooltip={label}>
                    <Link href={path} prefetch={false} onClick={close}>
                      <Icon />
                      <span>{label}</span>
                    </Link>
                  </SidebarMenuButton>
                </SidebarMenuItem>
              ))}
            </SidebarMenu>
          </SidebarGroupContent>
        </SidebarGroup>
      </SidebarContent>

      <SidebarFooter>
        <AccountMenu />
      </SidebarFooter>
      <SidebarRail />
    </Sidebar>
  );
}
