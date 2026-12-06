"use client";

import { memo, useCallback } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { Building2Icon, FolderGit2Icon, MessagesSquareIcon, SquareKanbanIcon, type LucideIcon } from "lucide-react";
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
import { withScope } from "@/src/lib/scope";
import { SETTINGS } from "@/src/lib/settingsMenu";
import type { ThreadProject } from "../../types";
import type { MainView } from "../inspector/selection";
import { setView, useView } from "../inspector/useInspector";
import { useOfficeScope } from "../office/useOfficeScope";
import { AccountMenu } from "./AccountMenu";
import { ScopeMenu } from "./ScopeMenu";

const VIEWS: { view: MainView; label: string; icon: LucideIcon }[] = [
  { view: "world", label: "Büro", icon: Building2Icon },
  { view: "board", label: "Tafel", icon: SquareKanbanIcon },
  { view: "projects", label: "Projekte", icon: FolderGit2Icon },
  { view: "chats", label: "Chats", icon: MessagesSquareIcon },
];

/** The settings one sets work up with, as their own menu orders and names them; the office itself is in the account menu. */
const SET_UP = SETTINGS.filter((group) => group.label !== "Office");

const SettingsLinks = memo(function SettingsLinks({ pathname, scope, onOpen }: { pathname: string; scope: string | null; onOpen: () => void }) {
  return (
    <>
      {SET_UP.map((group) => (
        <SidebarGroup key={group.label}>
          <SidebarGroupLabel>{group.label}</SidebarGroupLabel>
          <SidebarGroupContent>
            <SidebarMenu>
              {group.sections.map(({ path, label, hint, icon: Icon }) => (
                <SidebarMenuItem key={path}>
                  <SidebarMenuButton asChild isActive={pathname.startsWith(path)} tooltip={label} title={hint}>
                    <Link href={withScope(path, scope)} prefetch={false} onClick={onOpen}>
                      <Icon />
                      <span>{label}</span>
                    </Link>
                  </SidebarMenuButton>
                </SidebarMenuItem>
              ))}
            </SidebarMenu>
          </SidebarGroupContent>
        </SidebarGroup>
      ))}
    </>
  );
});

/** Scope first, then the office's views, then what one sets up. Collapsed it keeps the icons with tooltips. */
export function OfficeSidebar({ projects }: { projects: ThreadProject[] }) {
  const pathname = usePathname();
  const { setOpenMobile } = useSidebar();
  const view = useView();
  // The settings open inside of the chosen scope (structure plan 3.5).
  const [scope] = useOfficeScope(projects);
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

        <SettingsLinks pathname={pathname} scope={scope} onOpen={close} />
      </SidebarContent>

      <SidebarFooter>
        <AccountMenu />
      </SidebarFooter>
      <SidebarRail />
    </Sidebar>
  );
}
