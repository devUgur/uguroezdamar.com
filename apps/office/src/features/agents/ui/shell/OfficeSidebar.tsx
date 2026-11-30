"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { Building2Icon, ChartColumnIcon, CpuIcon, ExternalLinkIcon, FolderGit2Icon, ListTodoIcon, MessagesSquareIcon, SquareKanbanIcon, UsersIcon, type LucideIcon } from "lucide-react";
import {
  Sidebar,
  SidebarContent,
  SidebarFooter,
  SidebarGroup,
  SidebarGroupContent,
  SidebarGroupLabel,
  SidebarHeader,
  SidebarMenu,
  SidebarMenuAction,
  SidebarMenuButton,
  SidebarMenuItem,
  SidebarRail,
  useSidebar,
} from "@ugur/ui";
import type { ThreadProject } from "../../types";
import { useInspector } from "../inspector/useInspector";
import { useOfficeScope } from "../office/useOfficeScope";
import { usePortalUrl } from "../portal";
import { AccountMenu } from "./AccountMenu";
import { ScopeMenu } from "./ScopeMenu";

const PORTAL_LINKS: { path: string; label: string; icon: LucideIcon }[] = [
  { path: "/work", label: "Aufgaben", icon: ListTodoIcon },
  { path: "/usage", label: "Verbrauch & Kosten", icon: ChartColumnIcon },
  { path: "/projects", label: "Repositories", icon: FolderGit2Icon },
  { path: "/models", label: "Modelle", icon: CpuIcon },
  { path: "/organization", label: "Organisation", icon: UsersIcon },
];

/** Scope first, then the office's views, then the way into the portal. Collapsed it keeps the icons with tooltips. */
export function OfficeSidebar({ projects }: { projects: ThreadProject[] }) {
  const pathname = usePathname();
  const portalUrl = usePortalUrl();
  const { setOpenMobile } = useSidebar();
  const [scope] = useOfficeScope(projects);
  const { view, setView } = useInspector();
  // The lab shows the same room on another path.
  const inChat = pathname.startsWith("/chat");
  const boardOpen = !inChat && view === "board";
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
                <SidebarMenuButton asChild isActive={!inChat && !boardOpen} tooltip="Büro">
                  {inChat ? (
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
                  {inChat ? (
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
          <SidebarGroupLabel>Portal</SidebarGroupLabel>
          <SidebarGroupContent>
            <SidebarMenu>
              {PORTAL_LINKS.map(({ path, label, icon: Icon }) => (
                <SidebarMenuItem key={path}>
                  <SidebarMenuButton asChild tooltip={`${label} (Portal)`}>
                    <a href={`${portalUrl}${path}`}>
                      <Icon />
                      <span>{label}</span>
                    </a>
                  </SidebarMenuButton>
                  <SidebarMenuAction asChild showOnHover>
                    <a href={`${portalUrl}${path}`} target="_blank" rel="noreferrer" aria-label={`${label} in neuem Tab`}>
                      <ExternalLinkIcon />
                    </a>
                  </SidebarMenuAction>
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
