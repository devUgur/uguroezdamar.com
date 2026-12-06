import { ActivityIcon, BadgeCheckIcon, BookOpenCheckIcon, ChartColumnIcon, NetworkIcon, WrenchIcon, CpuIcon, DatabaseIcon, FolderGit2Icon, LayoutDashboardIcon, MonitorIcon, PaletteIcon, ShieldCheckIcon, UsersIcon, type LucideIcon } from "lucide-react";

export interface SettingsSection {
  path: string;
  /** One word: the thing one sets up there. */
  label: string;
  /** What is inside, for the overview and for whoever looks for something. */
  hint: string;
  icon: LucideIcon;
}

export interface SettingsGroup {
  label: string;
  sections: SettingsSection[];
}

export const OVERVIEW: SettingsSection = { path: "/settings", label: "Übersicht", hint: "Alles auf einen Blick", icon: LayoutDashboardIcon };

/**
 * The menu of the settings, in one place: the window, the overview and the sidebar read it here. Three questions order
 * it: what is worked on and by whom under which rules, what the work runs on and costs, and the office itself.
 */
export const SETTINGS: SettingsGroup[] = [
  {
    label: "Arbeit",
    sections: [
      { path: "/settings/projects", label: "Projekte", hint: "Repositories, die GitHub-Verbindung, Sprints und Wissen je Projekt", icon: FolderGit2Icon },
      { path: "/settings/organization", label: "Team", hint: "Mitarbeiter, ihre Rollen und was jede Rolle tut", icon: UsersIcon },
      { path: "/settings/autonomy", label: "Berechtigungen", hint: "Was ohne dich laufen darf, je Projekt und je Mitarbeiter", icon: ShieldCheckIcon },
      { path: "/settings/knowledge", label: "Wissen", hint: "Der Wissensgraph je Projekt: Tickets, Läufe, Commits, Dateien und was sie verbindet", icon: NetworkIcon },
      { path: "/settings/quality", label: "Qualität", hint: "Was aus der Arbeit wurde: je Mitarbeiter und Modell, und was nicht durchging", icon: BadgeCheckIcon },
    ],
  },
  {
    label: "Ressourcen",
    sections: [
      { path: "/settings/models", label: "Modelle", hint: "Anbieter, ihre Schlüssel und das Standardmodell je Rolle", icon: CpuIcon },
      { path: "/settings/tools", label: "Werkzeuge", hint: "Fremde Werkzeuge über MCP-Server: wer sie bekommt und wann ein Aufruf auf dich wartet", icon: WrenchIcon },
      { path: "/settings/skills", label: "Skills", hint: "Arbeitsanleitungen aus öffentlichen Quellen: geprüft, eingefroren, je Mitarbeiter und Projekt", icon: BookOpenCheckIcon },
      { path: "/settings/machines", label: "Rechner", hint: "Arbeitsplätze: deine Computer und die Cloud", icon: MonitorIcon },
      { path: "/settings/activity", label: "Aktivität", hint: "Was gerade läuft, an welchem Platz, mit welchem Konto, und jeder Lauf davor", icon: ActivityIcon },
      { path: "/settings/usage", label: "Verbrauch", hint: "Kosten, Limits, Kontingente und jeder Lauf", icon: ChartColumnIcon },
    ],
  },
  {
    label: "Office",
    sections: [
      { path: "/settings/data", label: "Daten", hint: "Die Datenbank ansehen, nur lesend", icon: DatabaseIcon },
      { path: "/settings/appearance", label: "Darstellung", hint: "Farben, Ansicht des Büros und dein Konto", icon: PaletteIcon },
    ],
  },
];

/** Every section but the overview, in the order of the menu. */
export const SECTIONS: SettingsSection[] = SETTINGS.flatMap((group) => group.sections);

/** The overview is exact; every other section keeps its pages beneath it. */
export function isCurrent(section: Pick<SettingsSection, "path">, pathname: string): boolean {
  return pathname === section.path || (section.path !== "/settings" && pathname.startsWith(`${section.path}/`));
}
