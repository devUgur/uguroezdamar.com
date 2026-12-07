import type { ActionClass } from "../policy/catalog.ts";

/**
 * The capabilities a project can use (platform masterplan, P1; structure plan 3.2). A plugin offers some of them, a
 * connection of that plugin provides them, and a project comes to a connection in one of three ways:
 *
 * - default: every usable connection of the account serves the project; nothing to choose.
 * - derived: it follows from another setting of the project (`from` says which), so it is not set a second time here.
 * - choice: the owner binds one connection; until then the project uses what the plugin observes, if anything.
 *
 * `actionClass` is the class of the policy catalog that using the capability falls into, where it reaches beyond the
 * platform: publishing, money for one order, a resource at a provider. Null: the tools that use it carry their own
 * classes (a commit, a pull request) or it only thinks and reads.
 */
export type CapabilityUse = "default" | "derived" | "choice";

export interface Capability {
  label: string;
  text: string;
  use: CapabilityUse;
  /** For a derived capability: the setting it follows from, in the owner's words. */
  from?: string;
  actionClass: ActionClass | null;
}

export const CAPABILITIES = {
  "model.chat": { label: "Sprachmodell", text: "Denken, planen, schreiben und prüfen mit einem Modell über die API eines Anbieters.", use: "default", actionClass: null },
  "code.execute": { label: "Code umsetzen", text: "Ein Ticket im Repository umsetzen: mit einem Coding-CLI auf einem deiner Rechner oder am Cloud-Arbeitsplatz.", use: "derived", from: "Ort der Umsetzung und Coding-CLI des Projekts", actionClass: null },
  "git.repository": { label: "Repository", text: "Lesen, Zweige, Commits und Pull Requests in den Repositories des Projekts.", use: "derived", from: "Besitzer des Repositories", actionClass: null },
  "tools.mcp": { label: "Werkzeuge (MCP)", text: "Zusätzliche Werkzeuge von einem MCP-Server, je Rolle freigegeben.", use: "default", actionClass: null },
  "app.host": { label: "App ausliefern", text: "Wo die Apps des Projekts laufen und wohin neue ausgeliefert werden.", use: "choice", actionClass: "infra" },
  "media.voice": { label: "Stimme", text: "Sprache aus Text erzeugen.", use: "choice", actionClass: "spend" },
  "media.image": { label: "Bild", text: "Bilder erzeugen.", use: "choice", actionClass: "spend" },
  "media.render": { label: "Video rendern", text: "Ein Video aus Szenen, Ton und Bild rendern.", use: "choice", actionClass: "spend" },
  "publish.schedule": { label: "Beitrag einplanen", text: "Einen Beitrag für verbundene Konten zu einem Zeitpunkt einplanen.", use: "choice", actionClass: "publish" },
  "publish.youtube": { label: "Auf YouTube veröffentlichen", text: "Ein Video über die offizielle API hochladen.", use: "choice", actionClass: "publish" },
} as const satisfies Record<string, Capability>;

export type CapabilityId = keyof typeof CAPABILITIES;

export const CAPABILITY_IDS = Object.keys(CAPABILITIES) as CapabilityId[];

export const isCapability = (value: unknown): value is CapabilityId => typeof value === "string" && value in CAPABILITIES;

export const capabilityOf = (id: CapabilityId): Capability => CAPABILITIES[id];
