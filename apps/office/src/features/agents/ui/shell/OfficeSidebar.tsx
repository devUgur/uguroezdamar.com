"use client";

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
import { useInspector } from "../inspector/useInspector";
import { useOfficeScope } from "../office/useOfficeScope";
import { AccountMenu } from "./AccountMenu";
import { ScopeMenu } from "./ScopeMenu";

const VIEWS: { view: MainView; label: string; icon: LucideIcon }[] = [
  { view: "world", label: "Büro", icon: Building2Icon },
  { view: "board", label: "Tafel", icon: SquareKanbanIcon },
  { view: "projects", label: "Projekte", icon: FolderGit2Icon },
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
  const inProject = scope ? `project=${encodeURIComponent(scope)}` : "";
  const hrefOf = (target: MainView) => {
    const query = [inProject, target === "world" ? "" : `view=${target}`].filter(Boolean).join("&");
    return query ? `/?${query}` : "/";
  };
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
              {VIEWS.map(({ view: target, label, icon: Icon }) => (
                <SidebarMenuItem key={target}>
                  <SidebarMenuButton asChild isActive={!elsewhere && view === target} tooltip={label}>
                    {elsewhere ? (
                      <Link href={hrefOf(target)} prefetch={false} onClick={close}>
                        <Icon />
                        <span>{label}</span>
                      </Link>
                    ) : (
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
                    )}
                  </SidebarMenuButton>
                </SidebarMenuItem>
              ))}
              <SidebarMenuItem>
                <SidebarMenuButton asChild isActive={inChat} tooltip="Chats">
                  <Link href={inProject ? `/chat?${inProject}` : "/chat"} onClick={close}>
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
