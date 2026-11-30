import { ChartColumnIcon, CpuIcon, DatabaseIcon, FolderGit2Icon, LayoutDashboardIcon, PaletteIcon, ServerIcon, ShieldCheckIcon, UsersIcon, type LucideIcon } from "lucide-react";

export interface SettingsSection {
  path: string;
  label: string;
  icon: LucideIcon;
}

export interface SettingsGroup {
  label: string;
  sections: SettingsSection[];
}

/** The menu of the settings, in one place: the window and the overview read it here. */
export const SETTINGS: SettingsGroup[] = [
  {
    label: "Allgemein",
    sections: [
      { path: "/settings", label: "Übersicht", icon: LayoutDashboardIcon },
      { path: "/settings/appearance", label: "Darstellung & Konto", icon: PaletteIcon },
    ],
  },
  {
    label: "Arbeit",
    sections: [
      { path: "/settings/projects", label: "Projekte & GitHub", icon: FolderGit2Icon },
      { path: "/settings/organization", label: "Mitarbeiter & Rollen", icon: UsersIcon },
      { path: "/settings/autonomy", label: "Autonomie", icon: ShieldCheckIcon },
    ],
  },
  {
    label: "Modelle & Kosten",
    sections: [
      { path: "/settings/models", label: "Modelle & Schlüssel", icon: CpuIcon },
      { path: "/settings/usage", label: "Verbrauch & Limits", icon: ChartColumnIcon },
    ],
  },
  {
    label: "Infrastruktur",
    sections: [
      { path: "/settings/machines", label: "Server & Rechner", icon: ServerIcon },
      { path: "/settings/data", label: "Datenbank", icon: DatabaseIcon },
    ],
  },
];

/** The overview is exact; every other section keeps its pages beneath it. */
export function isCurrent(section: Pick<SettingsSection, "path">, pathname: string): boolean {
  return pathname === section.path || (section.path !== "/settings" && pathname.startsWith(`${section.path}/`));
}
