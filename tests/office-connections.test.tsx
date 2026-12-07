import { describe, expect, it } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import type { ConnectionsData, ProjectBindingsData } from "../apps/office/src/features/projects/connection-queries";
import { byPlugin, howText, isConnectionId, shownRows, tally, usersOf, type BindingRow, type Connection, type ConnectionsView, type ListedConnection } from "../apps/office/src/features/projects/connection-types";
import type { Project } from "../apps/office/src/features/projects/types";
import { ConnectionsPage } from "../apps/office/src/features/projects/ui/connections/ConnectionsPage";
import { ConnectionsTab } from "../apps/office/src/features/projects/ui/connections/ConnectionsTab";
import { Standing } from "../apps/office/src/features/projects/ui/Standing";
import { SECTIONS } from "../apps/office/src/lib/settingsMenu";

/** Structure plan S6: the page Verbindungen of the firm and the part Verbindungen of a project's file. */
const now = Math.floor(Date.now() / 1000);
const connection = (id: string, more: Partial<ListedConnection> = {}): ListedConnection => {
  const [plugin = "", ...key] = id.split(":");
  return { id, plugin, key: key.join(":"), label: id, owner: "account", capabilities: ["model.chat"], state: "ok", reason: null, checkedAt: null, detail: null, projectId: null, manage: "/settings/models", projects: [], ...more };
};

const expired = connection("model:openrouter", {
  label: "OpenRouter",
  state: "error",
  reason: "OpenRouter hat den Schlüssel zuletzt abgelehnt: HTTP 401: key expired",
  detail: "Dein Schlüssel",
  checkedAt: now - 7_200,
  projects: [
    { id: "rc", name: "Repoan", capability: "model.chat", how: "default" },
    { id: "shop", name: "Shop", capability: "model.chat", how: "default" },
  ],
});
const workersAi = connection("model:workers-ai", { label: "Workers AI", owner: "platform", detail: "Von der Plattform gestellt, ohne Schlüssel", projects: [{ id: "rc", name: "Repoan", capability: "model.chat", how: "default" }] });
const vercel = connection("host:vercel:", { label: "Vercel", capabilities: ["app.host"], state: "unknown", reason: "Beobachtet aus dem Manifest.", manage: "/settings/projects", projects: [{ id: "rc", name: "Repoan", capability: "app.host", how: "bound" }] });

const view: ConnectionsView = {
  plugins: [
    { id: "model", label: "Modellanbieter", text: "Sprachmodelle über die API eines Anbieters.", contract: 1, capabilities: ["model.chat"], fields: [{ name: "apiKey", label: "API-Schlüssel", secret: true }], rights: [], cost: { kind: "ledger", text: "Jeder Aufruf steht im Verbrauch." }, manage: "/settings/models", canCheck: true },
    { id: "mcp", label: "MCP-Server", text: "Fremde Werkzeuge.", contract: 1, capabilities: ["tools.mcp"], fields: [], rights: [], cost: { kind: "none", text: "Kostet hier nichts." }, manage: "/settings/tools", canCheck: true },
    { id: "host", label: "Hosting", text: "Wohin Apps ausgeliefert werden.", contract: 1, capabilities: ["app.host"], fields: [], rights: ["infra"], cost: { kind: "plan", text: "Über den Plan des Anbieters." }, manage: "/settings/projects", canCheck: false },
  ],
  capabilities: [
    { id: "model.chat", label: "Sprachmodell", text: "Denken und schreiben.", use: "default", actionClass: null, plugins: ["model"] },
    { id: "app.host", label: "App ausliefern", text: "Wo die Apps laufen.", use: "choice", actionClass: "infra", plugins: ["host"] },
    { id: "media.voice", label: "Stimme", text: "Sprache aus Text.", use: "choice", actionClass: "spend", plugins: [] },
  ],
  connections: [workersAi, expired, vercel],
  failed: [],
};

const page = (more: Partial<ConnectionsData> = {}) => renderToStaticMarkup(<ConnectionsPage data={{ canManage: true, view, error: null, ...more }} />);
const text = (html: string) => html.replace(/<[^>]+>/g, " ").replace(/\s+/g, " ");

describe("what the page computes", () => {
  it("counts the states and keeps a plugin without a connection", () => {
    expect(tally(view.connections)).toEqual({ ok: 1, unknown: 1, warning: 0, error: 1 });
    expect(byPlugin(view).map((entry) => [entry.plugin.id, entry.connections.length])).toEqual([["model", 2], ["mcp", 0], ["host", 1]]);
  });

  it("names each project once, with what it uses the connection for", () => {
    const twice = connection("coder:n1:claude", { projects: [{ id: "rc", name: "Repoan", capability: "code.execute", how: "derived" }, { id: "rc", name: "Repoan", capability: "app.host", how: "bound" }] });
    expect(usersOf(twice)).toEqual([{ id: "rc", name: "Repoan", capabilities: ["code.execute", "app.host"], bound: true }]);
  });

  it("says where a row came from", () => {
    expect(howText({ how: "bound", use: "choice", from: null })).toBe("Von dir gewählt");
    expect(howText({ how: "derived", use: "derived", from: "Besitzer des Repositories" })).toBe("Folgt aus: Besitzer des Repositories");
    expect(howText({ how: "derived", use: "choice", from: null })).toContain("nicht gewählt");
    expect(howText({ how: "none", use: "default", from: null })).toBe("Keine Verbindung des Kontos bietet es");
  });

  it("takes the ids the API builds, and nothing with a line break", () => {
    for (const id of ["model:openrouter", "host:vercel:", "coder:n1:claude", "host:cloudflare-workers:ugur"]) expect(isConnectionId(id), id).toBe(true);
    for (const id of ["", "openrouter", "model:a\nb", "X:1"]) expect(isConnectionId(id), id).toBe(false);
  });
});

describe("the page Verbindungen", () => {
  it("is in the menu, as a page of the firm", () => {
    expect(SECTIONS.find((section) => section.path === "/settings/connections")).toMatchObject({ label: "Verbindungen", level: "firm" });
  });

  it("shows every connection with its state and the projects that use it", () => {
    const html = page();
    const shown = text(html);
    expect(shown).toContain("Modellanbieter (2)");
    expect(shown).toContain("MCP-Server (0)");
    expect(shown).toContain("Keine Verbindung dieser Art. Angelegt wird sie unter Werkzeuge.");
    expect(shown).toContain("Workers AI bereit");
    expect(shown).toContain("Genutzt von Repoan , Shop");
    expect(shown).toContain("Vercel ungeprüft");
    expect(shown).toContain("Repoan (gewählt)");
    expect(html).toContain('href="/settings/projects/rc?tab=connections"');
    expect(html).toContain('href="/settings/models"');
    expect(shown).toContain("Verwalten unter Modelle");
  });

  it("puts an expired key first, red, with the provider's reason", () => {
    const html = page();
    expect(html.indexOf("OpenRouter")).toBeLessThan(html.indexOf("Workers AI"));
    expect(html).toMatch(/text-destructive[^>]*>gestört</);
    expect(html).toMatch(/text-destructive[^>]*>OpenRouter hat den Schlüssel zuletzt abgelehnt: HTTP 401: key expired</);
    expect(text(html)).toContain("Gestört 1");
  });

  it("offers the check only to the owner, and only where there is something to ask", () => {
    // Of the three connections only the account's own key has a provider to ask: one form.
    expect(page().match(/Prüfen/g)).toHaveLength(1);
    expect(page({ canManage: false })).not.toContain("Prüfen");
  });

  it("says which capability has no plugin yet, and what reaches beyond the platform", () => {
    const shown = text(page());
    expect(shown).toContain("Stimme Sprache aus Text. Du bindest eine je Projekt noch keins kostet je Auftrag, nur mit dir");
    expect(shown).toContain("App ausliefern Wo die Apps laufen. Du bindest eine je Projekt Hosting legt Ressourcen an, nur mit dir");
  });

  it("says what could not be read, instead of showing nothing", () => {
    expect(text(page({ view: { ...view, failed: [{ plugin: "mcp", label: "MCP-Server", reason: "Der Speicher dieses Plugins ließ sich nicht lesen." }] } }))).toContain("MCP-Server: Der Speicher dieses Plugins ließ sich nicht lesen. Diese Verbindungen fehlen unten, sie sind nicht weg.");
    expect(text(page({ view: null, error: "Nicht gefunden" }))).toContain("Nicht gefunden");
  });
});

describe("the part Verbindungen of a project", () => {
  const plain = (more: Partial<Connection>): Connection => {
    const { projects: _, ...rest } = connection(more.id ?? "model:x", more);
    return rest;
  };
  const row = (more: Partial<BindingRow> & Pick<BindingRow, "capability" | "label">): BindingRow => ({ text: "", use: "choice", from: null, required: false, how: "none", bound: null, connections: [], candidates: [], problem: null, ...more });
  const rows: BindingRow[] = [
    row({ capability: "model.chat", label: "Sprachmodell", use: "default", required: true, how: "default", connections: [plain({ id: "model:workers-ai", label: "Workers AI" })] }),
    row({
      capability: "git.repository",
      label: "Repository",
      use: "derived",
      from: "Besitzer des Repositories",
      required: true,
      problem: { code: "no_binding", capability: "git.repository", text: "Kein GitHub-Konto ist verbunden, dem acme/shop gehört.", blocksAll: true },
    }),
    row({ capability: "app.host", label: "App ausliefern", how: "bound", bound: "host:vercel:", required: true, connections: [plain({ id: "host:vercel:", label: "Vercel", state: "unknown" })], candidates: [plain({ id: "host:vercel:", label: "Vercel" }), plain({ id: "host:cloudflare-workers:ugur", label: "Cloudflare Workers · Ugur" })] }),
    row({ capability: "media.voice", label: "Stimme" }),
    row({ capability: "media.image", label: "Bild" }),
  ];
  const project = { id: "shop", name: "Shop" } as Project;
  const tab = (more: Partial<ProjectBindingsData> = {}) => renderToStaticMarkup(<ConnectionsTab project={project} data={{ canManage: true, rows, failed: [], error: null, ...more }} />);

  it("gives a line to what is needed, used or wrong, and one sentence to the rest", () => {
    expect(shownRows(rows).shown.map((entry) => entry.capability)).toEqual(["model.chat", "git.repository", "app.host"]);
    const shown = text(tab());
    expect(shown).toContain("Verbindungen (3)");
    expect(shown).toContain("Nicht gebraucht und noch ohne Verbindung: Stimme, Bild.");
    expect(shown).toContain("Eine Fähigkeit hat gerade keine nutzbare Verbindung.");
  });

  it("names a missing connection as what keeps the project from working, and where the setting is", () => {
    const html = tab();
    expect(html).toMatch(/role="alert"[^>]*>Kein GitHub-Konto ist verbunden, dem acme\/shop gehört\. Bis dahin arbeitet in diesem Projekt niemand\./);
    expect(text(html)).toContain("Folgt aus: Besitzer des Repositories · ändern unter Apps und Umgebungen");
    expect(html).toContain('href="/settings/projects/shop?tab=apps"');
  });

  it("lets the owner choose where there is a choice, with the bound one selected", () => {
    const html = tab();
    expect(html.match(/<select/g)).toHaveLength(1);
    expect(html).toMatch(/<option value="host:vercel:" selected="">Vercel<\/option>/);
    expect(html).toContain("Cloudflare Workers · Ugur");
    expect(text(html)).toContain("Von dir gewählt");
    expect(tab({ canManage: false })).not.toContain("<select");
  });

  it("says so when the API cannot answer", () => {
    expect(text(tab({ rows: null, error: "Nicht gefunden" }))).toContain("Nicht gefunden");
  });
});

describe("the standing of a project", () => {
  it("leads from a missing connection to the part where it is settled", () => {
    const standing = { waiting: { code: "no_binding", label: "Keine Verbindung für eine Fähigkeit", text: "Kein GitHub-Konto ist verbunden." }, next: [], waits: [] };
    const html = renderToStaticMarkup(<Standing standing={standing as never} projectId="shop" />);
    expect(html).toContain('href="/settings/projects/shop?tab=connections"');
    const other = renderToStaticMarkup(<Standing standing={{ ...standing, waiting: { ...standing.waiting, code: "quota" } } as never} projectId="shop" />);
    expect(other).not.toContain("tab=connections");
  });
});
