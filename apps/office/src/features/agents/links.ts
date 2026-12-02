import type { ProjectTone } from "./ui/projects/tones";
import type { ThreadProject } from "./types";

/**
 * What the company is connected to besides its workplaces, as things one can see and click in the rooms:
 * repositories stand as binders in the archive, tool servers (MCP) and devices that use the office as an MCP server
 * each have a rack in the server room. Machines and the cloud are no connection here: they are the desks.
 */
export type LinkKind = "repository" | "tool" | "device";

/** How a connection is doing, in the colors of the desk signs. */
export type LinkState = "working" | "ready" | "attention" | "offline";

export interface OfficeLink {
  id: string;
  kind: LinkKind;
  name: string;
  /** One line under the name, e.g. the repository or the computer. */
  detail: string;
  state: LinkState;
  /** Repositories: the project's color. */
  tone?: ProjectTone;
  facts: { label: string; value: string }[];
  /** Where it is managed. */
  href: string;
}

/** Tool servers as GET /api/tool-servers returns them; only what the world shows (features/tools has them all). */
export interface OutsideTool {
  id: string;
  label: string;
  url: string;
  enabled: boolean;
  mode: "ask" | "read";
  agents: string[];
  tools: unknown[];
  lastError: string | null;
}

/** A device that uses the office as an MCP server (GET /api/mcp/devices). */
export interface OutsideDevice {
  id: string;
  name: string;
  createdAt: number;
  lastUsedAt: number | null;
}

/** What only the settings know: loaded once per visit, beside room and board. */
export interface OfficeOutside {
  tools: OutsideTool[];
  devices: OutsideDevice[];
}

export const NO_OUTSIDE: OfficeOutside = { tools: [], devices: [] };

export const LINK_KIND_LABEL: Record<LinkKind, string> = {
  repository: "Repository",
  tool: "Werkzeug-Server (MCP)",
  device: "MCP-Gerät",
};

export const LINK_STATE_LABEL: Record<LinkState, string> = {
  working: "arbeitet",
  ready: "bereit",
  attention: "braucht dich",
  offline: "aus",
};

/** A device that was used this recently counts as active. */
const ACTIVE_MS = 10 * 60_000;

export interface ProjectLoad {
  open: number;
  running: number;
}

function host(url: string): string {
  try {
    return new URL(url).host;
  } catch {
    return url;
  }
}

function projectLink(project: ThreadProject, load: ProjectLoad | undefined, tone: ProjectTone | undefined): OfficeLink {
  const open = load?.open ?? 0;
  const running = load?.running ?? 0;
  return {
    id: `repository:${project.id}`,
    kind: "repository",
    name: project.name,
    detail: project.repo ?? "ohne Repository",
    state: running ? "working" : "ready",
    tone,
    facts: [
      { label: "Repository", value: project.repo ?? "nicht verbunden" },
      { label: "Sichtbarkeit", value: project.visibility === "private" ? "privat" : "öffentlich" },
      { label: "Offene Aufgaben", value: String(open) },
      { label: "Laufend", value: String(running) },
    ],
    href: `/settings/projects/${project.id}`,
  };
}

function toolLink(tool: OutsideTool): OfficeLink {
  return {
    id: `tool:${tool.id}`,
    kind: "tool",
    name: tool.label,
    detail: host(tool.url),
    state: !tool.enabled ? "offline" : tool.lastError ? "attention" : "ready",
    facts: [
      { label: "Adresse", value: host(tool.url) },
      { label: "Werkzeuge", value: String(tool.tools.length) },
      { label: "Modus", value: tool.mode === "read" ? "nur lesen" : "fragt vor dem Schreiben" },
      { label: "Für", value: tool.agents.length ? `${tool.agents.length} Agenten` : "alle Agenten" },
      ...(tool.lastError ? [{ label: "Letzter Fehler", value: tool.lastError }] : []),
    ],
    href: "/settings/tools",
  };
}

function deviceLink(device: OutsideDevice, now: number): OfficeLink {
  const used = device.lastUsedAt;
  return {
    id: `device:${device.id}`,
    kind: "device",
    name: device.name,
    detail: used ? `zuletzt ${new Date(used).toLocaleString("de-DE", { dateStyle: "short", timeStyle: "short" })}` : "noch nie benutzt",
    state: used && now - used < ACTIVE_MS ? "working" : "ready",
    facts: [
      { label: "Verbunden seit", value: new Date(device.createdAt).toLocaleDateString("de-DE") },
      { label: "Zuletzt benutzt", value: used ? new Date(used).toLocaleString("de-DE", { dateStyle: "short", timeStyle: "short" }) : "nie" },
    ],
    href: "/settings/machines",
  };
}

export interface LinkSources {
  projects: readonly ThreadProject[];
  loads: Readonly<Record<string, ProjectLoad>>;
  tones: Readonly<Record<string, ProjectTone>>;
  outside: OfficeOutside;
  now: number;
}

/** The connections by where they stand: binders in the archive, racks in the server room, each in a fixed order. */
export interface OfficeLinks {
  repositories: OfficeLink[];
  services: OfficeLink[];
}

const byName = <T extends { name: string }>(list: readonly T[]) => [...list].sort((a, b) => a.name.localeCompare(b.name, "de"));

/** Every connection, sorted by name, so things keep their place while others come and go. */
export function linksOf({ projects, loads, tones, outside, now }: LinkSources): OfficeLinks {
  return {
    repositories: byName(projects).map((project) => projectLink(project, loads[project.id], tones[project.id])),
    services: [...[...outside.tools].sort((a, b) => a.label.localeCompare(b.label, "de")).map(toolLink), ...byName(outside.devices).map((device) => deviceLink(device, now))],
  };
}

/** How much room the building has to make: known before the board loads, so the rooms stand from the start. */
export function equipmentOf(projects: readonly unknown[], outside: OfficeOutside): { services: number; repositories: number } {
  return { services: outside.tools.length + outside.devices.length, repositories: projects.length };
}
