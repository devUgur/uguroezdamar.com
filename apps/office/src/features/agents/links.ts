import { PROJECT_TONES, type ProjectTone } from "./ui/projects/tones";
import { hash } from "./world/random";
import { codersText, deviceText, platformText, READY_LABEL, readinessOf, seenText } from "../../lib/seat";
import type { Seat, ThreadProject } from "./types";

/**
 * What the company is connected to besides its workplaces, as things one can see and click in the rooms:
 * repositories stand as binders in the archive, tool servers (MCP) and devices that use the office as an MCP server
 * each plug into the patch panel of the server room, the model providers the agents think with glow as cores behind
 * the lead's office. Machines and the cloud are the workplaces themselves: a click on the computer on a desk tells
 * which it is, what it is connected to and who works there.
 */
export type LinkKind = "repository" | "tool" | "device" | "model" | "machine";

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

/** A model provider with a key (GET /api/models, /api/providers/credentials and the use of the last 30 days). */
export interface OutsideProvider {
  id: string;
  label: string;
  /** Where its key comes from: stored by the owner, from the environment, or built in. */
  keySource: "tenant" | "environment" | "builtin" | "none";
  models: number;
  trainsOnData: boolean;
  /** Last 30 days. */
  calls: number;
  costUsd: number;
  balance: { amount: number; currency: string } | null;
  /** The provider refuses calls (no balance left) or the stored key failed. */
  problem: string | null;
}

/** What only the settings know: loaded once per visit, beside room and board. */
export interface OfficeOutside {
  tools: OutsideTool[];
  devices: OutsideDevice[];
  providers: OutsideProvider[];
}

export const NO_OUTSIDE: OfficeOutside = { tools: [], devices: [], providers: [] };

export const LINK_KIND_LABEL: Record<LinkKind, string> = {
  repository: "Repository",
  tool: "Werkzeug-Server (MCP)",
  device: "MCP-Gerät",
  model: "Modellanbieter",
  machine: "Arbeitsplatz",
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
    tone: linkTone(`tool:${tool.id}`),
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
    tone: linkTone(`device:${device.id}`),
    facts: [
      { label: "Verbunden seit", value: new Date(device.createdAt).toLocaleDateString("de-DE") },
      { label: "Zuletzt benutzt", value: used ? new Date(used).toLocaleString("de-DE", { dateStyle: "short", timeStyle: "short" }) : "nie" },
    ],
    href: "/settings/machines",
  };
}

const KEY_SOURCE: Record<OutsideProvider["keySource"], string> = {
  tenant: "eigener Schlüssel",
  environment: "Schlüssel der API",
  builtin: "eingebaut",
  none: "kein Schlüssel",
};

const money = (amount: number, currency = "USD") => amount.toLocaleString("de-DE", { style: "currency", currency, maximumFractionDigits: 2 });

/** A color for a thing that is no project: one of the project colors, fixed by its key. */
export function linkTone(key: string): ProjectTone {
  return PROJECT_TONES[Math.floor(hash(key) * PROJECT_TONES.length)] ?? 1;
}

/** The provider's color, fixed by its id. */
export const providerTone = (id: string) => linkTone(`provider:${id}`);

function modelLink(provider: OutsideProvider): OfficeLink {
  return {
    id: `model:${provider.id}`,
    kind: "model",
    name: provider.label,
    detail: provider.calls ? `${provider.calls.toLocaleString("de-DE")} Aufrufe in 30 Tagen` : "in 30 Tagen nicht benutzt",
    // Use over 30 days says nothing about now: a provider is ready, its core pulses with the agents' work.
    state: provider.problem ? "attention" : "ready",
    tone: providerTone(provider.id),
    facts: [
      { label: "Schlüssel", value: KEY_SOURCE[provider.keySource] },
      { label: "Modelle", value: String(provider.models) },
      { label: "30 Tage", value: `${money(provider.costUsd)} · ${provider.calls.toLocaleString("de-DE")} Aufrufe` },
      ...(provider.balance ? [{ label: "Guthaben", value: money(provider.balance.amount, provider.balance.currency) }] : []),
      { label: "Trainiert mit Daten", value: provider.trainsOnData ? "ja" : "nein" },
      ...(provider.problem ? [{ label: "Problem", value: provider.problem }] : []),
    ],
    href: "/settings/models",
  };
}

const MACHINE_STATE = { ready: "ready", working: "working", waiting: "attention", blocked: "attention", offline: "offline" } as const;

/** A workplace: the computer behind a seat, what it can work with, and who sits there. */
export function machineLink(seat: Seat, projectName: (id: string) => string, now: number): OfficeLink {
  const readiness = readinessOf(seat);
  const job = seat.jobs[0];
  const system = seat.kind === "cloud" ? "Cloud" : seat.device?.platform ? platformText(seat.device.platform) : "unbekannt";
  return {
    id: `machine:${seat.id}`,
    kind: "machine",
    name: seat.name,
    detail: `${system} · ${seat.occupant.name}`,
    state: MACHINE_STATE[readiness.state],
    facts: [
      { label: "Wer", value: seat.occupant.name },
      { label: "Rechner", value: seat.kind === "cloud" ? "Cloud-Platz" : deviceText(seat.device) || "meldet sich nicht" },
      { label: "Programmiert mit", value: codersText(seat.capabilities) ?? "noch keinem Coding-CLI" },
      ...(seat.kind === "node" ? [{ label: "Docker", value: seat.capabilities?.containers ? "läuft" : "läuft nicht" }] : []),
      { label: "Projekte", value: seat.projectId ? projectName(seat.projectId) : "alle" },
      { label: "Zustand", value: READY_LABEL[readiness.state] },
      ...(job ? [{ label: "Gerade", value: job.title }] : []),
      ...(seat.status === "offline" && seat.lastSeenAt ? [{ label: "Zuletzt gesehen", value: seenText(seat.lastSeenAt, now) }] : []),
    ],
    href: "/settings/machines",
  };
}

export interface LinkSources {
  projects: readonly ThreadProject[];
  loads: Readonly<Record<string, ProjectLoad>>;
  tones: Readonly<Record<string, ProjectTone>>;
  outside: OfficeOutside;
  /** The workplaces; missing: none to click. */
  seats?: readonly Seat[];
  now: number;
}

/** The connections by where they stand: binders in the archive, racks in the server room, cores in the model room. */
export interface OfficeLinks {
  repositories: OfficeLink[];
  services: OfficeLink[];
  models: OfficeLink[];
  /** The workplaces by whoever sits there (the desk's owner). */
  machines: Readonly<Record<string, OfficeLink>>;
}

const byName = <T extends { name: string }>(list: readonly T[]) => [...list].sort((a, b) => a.name.localeCompare(b.name, "de"));

/** Every connection, sorted by name, so things keep their place while others come and go. */
export function linksOf({ projects, loads, tones, outside, seats = [], now }: LinkSources): OfficeLinks {
  const projectName = (id: string) => projects.find((project) => project.id === id)?.name ?? "ein Projekt";
  return {
    repositories: byName(projects).map((project) => projectLink(project, loads[project.id], tones[project.id])),
    services: [...[...outside.tools].sort((a, b) => a.label.localeCompare(b.label, "de")).map(toolLink), ...byName(outside.devices).map((device) => deviceLink(device, now))],
    // The most used first: they get the cores beside the door.
    models: [...outside.providers].sort((a, b) => b.calls - a.calls || a.label.localeCompare(b.label, "de")).map(modelLink),
    machines: Object.fromEntries(seats.map((seat) => [seat.occupant.id, machineLink(seat, projectName, now)])),
  };
}

/** How much room the building has to make: known before the board loads, so the rooms stand from the start. */
export function equipmentOf(projects: readonly unknown[], outside: OfficeOutside): { services: number; repositories: number; models: number } {
  return { services: outside.tools.length + outside.devices.length, repositories: projects.length, models: outside.providers.length };
}
