"use client";

import { memo, useRef } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { EllipsisVerticalIcon, ExternalLinkIcon, LogOutIcon, MonitorIcon, MoonIcon, Settings2Icon, SunIcon, SunMoonIcon } from "lucide-react";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuItem,
  DropdownMenuPortal,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuSeparator,
  DropdownMenuSub,
  DropdownMenuSubContent,
  DropdownMenuSubTrigger,
  DropdownMenuTrigger,
  SidebarMenu,
  SidebarMenuAction,
  SidebarMenuButton,
  SidebarMenuItem,
  useSidebar,
  useThemeChoice,
} from "@ugur/ui";
import { usePortalUrl } from "../portal";

const THEMES = [
  { value: "light", label: "Hell", icon: SunIcon },
  { value: "dark", label: "Dunkel", icon: MoonIcon },
  { value: "system", label: "Wie das System", icon: MonitorIcon },
] as const;

/** The way into the settings, and beside it what one needs quickly: colors, the portal, signing out. */
export const AccountMenu = memo(function AccountMenu() {
  const { theme, setTheme } = useThemeChoice();
  const { isMobile, setOpenMobile } = useSidebar();
  const pathname = usePathname();
  const portalUrl = usePortalUrl();
  const logout = useRef<HTMLFormElement>(null);

  return (
    <SidebarMenu>
      <SidebarMenuItem>
        {/* Outside of the menu: it is gone before the browser could submit a form inside. */}
        <form ref={logout} action="/auth/logout" method="post" />
        <SidebarMenuButton asChild tooltip="Einstellungen (Strg ,)" isActive={pathname === "/settings" || pathname === "/settings/appearance"}>
          <Link href="/settings" prefetch={false} onClick={() => setOpenMobile(false)}>
            <Settings2Icon />
            <span>Einstellungen</span>
          </Link>
        </SidebarMenuButton>
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <SidebarMenuAction aria-label="Schnellzugriff">
              <EllipsisVerticalIcon />
            </SidebarMenuAction>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end" side={isMobile ? "top" : "right"} sideOffset={8} className="w-56">
            <DropdownMenuGroup>
              <DropdownMenuSub>
                <DropdownMenuSubTrigger>
                  <SunMoonIcon />
                  Darstellung
                </DropdownMenuSubTrigger>
                <DropdownMenuPortal>
                  <DropdownMenuSubContent>
                    <DropdownMenuRadioGroup value={theme ?? "system"} onValueChange={setTheme}>
                      {THEMES.map(({ value, label, icon: Icon }) => (
                        <DropdownMenuRadioItem key={value} value={value}>
                          <Icon />
                          {label}
                        </DropdownMenuRadioItem>
                      ))}
                    </DropdownMenuRadioGroup>
                  </DropdownMenuSubContent>
                </DropdownMenuPortal>
              </DropdownMenuSub>
              <DropdownMenuItem asChild>
                <a href={portalUrl || "/"}>
                  <ExternalLinkIcon />
                  Portal öffnen
                </a>
              </DropdownMenuItem>
            </DropdownMenuGroup>
            <DropdownMenuSeparator />
            <DropdownMenuGroup>
              <DropdownMenuItem onSelect={() => logout.current?.requestSubmit()}>
                <LogOutIcon />
                Abmelden
              </DropdownMenuItem>
            </DropdownMenuGroup>
          </DropdownMenuContent>
        </DropdownMenu>
      </SidebarMenuItem>
    </SidebarMenu>
  );
});
