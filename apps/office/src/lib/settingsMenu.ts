import { ActivityIcon, BadgeCheckIcon, BellIcon, BookOpenCheckIcon, ChartColumnIcon, NetworkIcon, PlugIcon, WrenchIcon, CpuIcon, DatabaseIcon, FolderGit2Icon, KeyRoundIcon, LayoutDashboardIcon, MonitorIcon, PaletteIcon, ShieldCheckIcon, UsersIcon, type LucideIcon } from "lucide-react";

export interface SettingsSection {
  path: string;
  /** One word: the thing one sets up there. */
  label: string;
  /** What is inside, for the overview and for whoever looks for something. */
  hint: string;
  icon: LucideIcon;
  /** project: the page narrows to the chosen project; firm: it shows the whole firm whatever is chosen (structure plan 3.5). */
  level: Level;
}

export type Level = "project" | "firm";

export interface SettingsGroup {
  label: string;
  sections: SettingsSection[];
}

export const OVERVIEW: SettingsSection = { path: "/settings", label: "Übersicht", hint: "Alles auf einen Blick", icon: LayoutDashboardIcon, level: "firm" };

/**
 * The menu of the settings, in one place: the window, the overview and the sidebar read it here. Three questions order
 * it: what is worked on and by whom under which rules, what the work runs on and costs, and the office itself.
 */
export const SETTINGS: SettingsGroup[] = [
  {
    label: "Arbeit",
    sections: [
      { path: "/settings/projects", label: "Projekte", hint: "Repositories, die GitHub-Verbindung, Sprints und Wissen je Projekt", icon: FolderGit2Icon, level: "firm" },
      { path: "/settings/organization", label: "Team", hint: "Mitarbeiter, ihre Rollen und was jede Rolle tut", icon: UsersIcon, level: "firm" },
      { path: "/settings/autonomy", label: "Berechtigungen", hint: "Was ohne dich laufen darf, je Projekt und je Mitarbeiter", icon: ShieldCheckIcon, level: "project" },
      { path: "/settings/knowledge", label: "Wissen", hint: "Der Wissensgraph je Projekt: Tickets, Läufe, Commits, Dateien und was sie verbindet", icon: NetworkIcon, level: "project" },
      { path: "/settings/quality", label: "Qualität", hint: "Was aus der Arbeit wurde: je Mitarbeiter und Modell, und was nicht durchging", icon: BadgeCheckIcon, level: "firm" },
    ],
  },
  {
    label: "Ressourcen",
    sections: [
      { path: "/settings/connections", label: "Verbindungen", hint: "Alles, was am Konto hängt, mit Zustand und den Projekten, die es benutzen", icon: PlugIcon, level: "firm" },
      { path: "/settings/models", label: "Modelle", hint: "Anbieter, ihre Schlüssel und das Standardmodell je Rolle", icon: CpuIcon, level: "firm" },
      { path: "/settings/tools", label: "Werkzeuge", hint: "Fremde Werkzeuge über MCP-Server: wer sie bekommt und wann ein Aufruf auf dich wartet", icon: WrenchIcon, level: "firm" },
      { path: "/settings/skills", label: "Skills", hint: "Arbeitsanleitungen aus öffentlichen Quellen: geprüft, eingefroren, je Mitarbeiter und Projekt", icon: BookOpenCheckIcon, level: "project" },
      { path: "/settings/variables", label: "Variablen", hint: "Geteilte Gruppen von Variablen für mehrere Projekte; die eines Projekts stehen in seiner Akte", icon: KeyRoundIcon, level: "firm" },
      { path: "/settings/machines", label: "Rechner", hint: "Arbeitsplätze: deine Computer und die Cloud", icon: MonitorIcon, level: "firm" },
      { path: "/settings/activity", label: "Aktivität", hint: "Was gerade läuft, an welchem Platz, mit welchem Konto, und jeder Lauf davor", icon: ActivityIcon, level: "project" },
      { path: "/settings/usage", label: "Verbrauch", hint: "Kosten, Limits, Kontingente und jeder Lauf", icon: ChartColumnIcon, level: "project" },
    ],
  },
  {
    label: "Office",
    sections: [
      { path: "/settings/notifications", label: "Benachrichtigungen", hint: "Was auf dich wartet, als Postfach und als Push auf deine Geräte, morgens der Tagesbericht", icon: BellIcon, level: "firm" },
      { path: "/settings/data", label: "Daten", hint: "Die Datenbank ansehen, nur lesend", icon: DatabaseIcon, level: "firm" },
      { path: "/settings/appearance", label: "Darstellung", hint: "Farben, Ansicht des Büros und dein Konto", icon: PaletteIcon, level: "firm" },
    ],
  },
];

/** Every section but the overview, in the order of the menu. */
export const SECTIONS: SettingsSection[] = SETTINGS.flatMap((group) => group.sections);

/** Pages beneath a section that show the whole firm although their section narrows to a project. */
const FIRM_PAGES = ["/settings/usage/infrastructure"];

/** What a page of the settings shows: the chosen project, or the whole firm. A project's own file is always its project. */
export function levelOf(pathname: string): Level {
  if (/^\/settings\/projects\/[^/]+/.test(pathname)) return "project";
  if (FIRM_PAGES.some((path) => pathname === path || pathname.startsWith(`${path}/`))) return "firm";
  return [OVERVIEW, ...SECTIONS].find((section) => isCurrent(section, pathname))?.level ?? "firm";
}

/** The overview is exact; every other section keeps its pages beneath it. */
export function isCurrent(section: Pick<SettingsSection, "path">, pathname: string): boolean {
  return pathname === section.path || (section.path !== "/settings" && pathname.startsWith(`${section.path}/`));
}
