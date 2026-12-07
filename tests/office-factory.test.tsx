import { describe, expect, it, vi } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import type { FactoryRunData, FactoryStart, ProjectInventoryData } from "../apps/office/src/features/projects/factory-queries";
import { blockers, isLive, runTitle, safeUrl, type FactoryOptions, type FactoryResource, type FactoryRun } from "../apps/office/src/features/projects/factory-types";
import type { Project, ProjectStanding } from "../apps/office/src/features/projects/types";
import { Inventory } from "../apps/office/src/features/projects/ui/factory/Inventory";
import { NewProjectPage } from "../apps/office/src/features/projects/ui/factory/NewProjectPage";
import { RunPage } from "../apps/office/src/features/projects/ui/factory/RunPage";
import { SettingsTab } from "../apps/office/src/features/projects/ui/SettingsTab";
import { Standing } from "../apps/office/src/features/projects/ui/Standing";

// The page that watches a moving run asks the router to look again; there is none outside a browser.
vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh: () => undefined }), redirect: () => undefined }));

/** Structure plan S7: the project factory in the Office. A plan, one approval, steps, an inventory, a teardown. */
const now = Math.floor(Date.now() / 1000);
const RUN = "11111111-2222-4333-8444-555555555555";
const HASH = "a".repeat(64);

const options: FactoryOptions = {
  questions: [
    { id: "wish", label: "Was soll entstehen?", hint: "Ein Satz genügt." },
    { id: "name", label: "Wie heißt das Projekt?", hint: "Daraus wird der Name des Repositorys." },
    { id: "profile", label: "Was für ein Projekt ist es?", hint: "" },
    { id: "blueprint", label: "Womit beginnt es?", hint: "" },
    { id: "private", label: "Privates Repository?", hint: "Öffentlich wird nur, was du so wählst." },
    { id: "groups", label: "Welche Variablen bekommt es?", hint: "Gruppen aus dem Tresor." },
    { id: "mode", label: "In welcher Betriebsart startet es?", hint: "" },
  ],
  profiles: [
    { id: "web-app", label: "Web-App", summary: "Eine Anwendung im Browser.", blueprints: ["worker-app", "repository"] },
    { id: "game", label: "Spiel", summary: "Ein Spiel.", blueprints: ["repository"] },
  ],
  blueprints: [
    { id: "worker-app", label: "App mit Dev-Umgebung", summary: "Ein Worker mit laufender Dev-Adresse.", environment: true, needs: ["CLOUDFLARE_API_TOKEN", "CLOUDFLARE_ACCOUNT_ID"] },
    { id: "repository", label: "Nur ein Repository", summary: "Ohne Umgebung.", environment: false, needs: [] },
  ],
  modes: [
    { id: "guided", label: "Begleitet" },
    { id: "autonomous", label: "Selbstständig" },
  ],
  defaultMode: "autonomous",
  groups: [{ id: "99999999-2222-4333-8444-555555555555", name: "Cloudflare Dev", note: "Zugang der Plattform", variables: 2 }],
};

const resource = (kind: string, name: string, more: Partial<FactoryResource> = {}): FactoryResource => ({ id: `${kind}-${name}`, runId: RUN, projectId: "terminbuch", kind, provider: kind === "worker" ? "cloudflare" : kind === "repository" ? "github" : "platform", name, url: null, state: "created", note: null, updatedAt: now - 30, ...more });

const run = (more: Partial<FactoryRun> = {}): FactoryRun => ({
  id: RUN,
  kind: "provision",
  projectId: null,
  status: "planned",
  step: null,
  spec: { name: "Terminbuch", wish: "Eine Seite, auf der Kunden einen Termin buchen." },
  plan: {
    repo: "devUgur/terminbuch",
    resources: [
      { kind: "repository", provider: "github", name: "devUgur/terminbuch", text: "Privates Repository mit README." },
      { kind: "worker", provider: "cloudflare", name: "terminbuch-web-dev", text: "Worker der Dev-Umgebung auf workers.dev." },
    ],
    costs: ["Das Repository kostet nichts.", "Die Arbeit des Teams zählt gegen dein Limit von 20 USD am Tag."],
    problems: [],
  },
  hash: HASH,
  note: null,
  createdBy: "ugur",
  approvedBy: null,
  approvedAt: null,
  createdAt: now - 120,
  updatedAt: now - 60,
  steps: [
    { id: "repository", label: "Repository anlegen", state: "pending" },
    { id: "dev", label: "Auf die Dev-Adresse warten", state: "pending" },
  ],
  resources: [],
  ...more,
});

const text = (html: string) => html.replace(/<[^>]+>/g, " ").replace(/\s+/g, " ");
const start = (more: Partial<FactoryStart> = {}) => renderToStaticMarkup(<NewProjectPage data={{ canManage: true, options, runs: [], error: null, ...more }} />);
const page = (shown: FactoryRun, more: Partial<FactoryRunData> = {}) => renderToStaticMarkup(<RunPage data={{ canManage: true, run: shown, error: null, ...more }} />);

describe("what the pages compute", () => {
  it("knows what blocks a plan, what still exists and which address it may link", () => {
    expect(blockers({ resources: [], costs: [], problems: [{ text: "a", blocks: false }, { text: "b", blocks: true }] })).toEqual([{ text: "b", blocks: true }]);
    expect(["planned", "created", "kept", "removed", "archived", "failed"].filter((state) => isLive({ state } as FactoryResource))).toEqual(["planned", "created", "kept"]);
    expect(safeUrl("https://github.com/devUgur/terminbuch")).toBe("https://github.com/devUgur/terminbuch");
    expect(safeUrl("javascript:alert(1)")).toBeNull();
    expect(safeUrl("http://example.test")).toBeNull();
    expect(runTitle(run())).toBe("Terminbuch");
    expect(runTitle(run({ kind: "teardown", spec: {}, plan: { project: { id: "terminbuch", name: "Terminbuch" }, resources: [], costs: [], problems: [] } }))).toBe("Abbau: Terminbuch");
  });
});

describe("/settings/projects/new", () => {
  it("asks the API's questions and offers the beginnings of the chosen kind", () => {
    const html = start();
    const shown = text(html);
    for (const question of options.questions) expect(shown).toContain(question.label);
    expect(html).toContain('name="wish"');
    expect(html).toMatch(/<option value="worker-app"[^>]*>App mit Dev-Umgebung/);
    // What the chosen beginning reads from the vault, by name.
    expect(shown).toContain("Diese Art braucht für Dev: CLOUDFLARE_API_TOKEN, CLOUDFLARE_ACCOUNT_ID.");
    expect(shown).toContain("Cloudflare Dev · 2 Variablen");
    // The default mode is the API's, and private is the default.
    expect(html).toMatch(/<option value="autonomous" selected=""/);
    expect(html).toMatch(/name="private"[^>]*checked=""/);
    expect(shown).toContain("Noch wird nichts angelegt");
  });

  it("shows no form to somebody who may not decide, and says so", () => {
    const html = start({ canManage: false });
    expect(html).not.toContain('name="wish"');
    expect(text(html)).toContain("Nur der Owner plant und gibt einen Lauf der Projektfabrik frei.");
  });

  it("lists the runs with where each stands, and says when the API cannot answer", () => {
    const html = start({ runs: [run({ status: "failed", note: "GitHub lehnt das Token ab." }), run({ id: RUN.replace("1111", "2222"), status: "done" })] });
    expect(html).toContain(`href="/settings/projects/new/${RUN}"`);
    expect(text(html)).toContain("Angehalten");
    expect(text(html)).toContain("GitHub lehnt das Token ab.");
    expect(text(html)).toContain("Läufe (2)");
    const down = start({ options: null, error: "Agenten-API nicht erreichbar." });
    expect(text(down)).toContain("Agenten-API nicht erreichbar.");
    expect(down).not.toContain('name="wish"');
  });
});

describe("a run's page", () => {
  it("shows the plan with its cost before anything exists, and asks for the one approval of exactly it", () => {
    const html = page(run());
    const shown = text(html);
    expect(shown).toContain("Was entsteht");
    expect(shown).toContain("terminbuch-web-dev");
    expect(shown).toContain("Die Arbeit des Teams zählt gegen dein Limit von 20 USD am Tag.");
    expect(shown).toContain("Freigeben und anlegen");
    expect(html).toContain(`name="hash" value="${HASH}"`);
    // Nothing was made yet: no inventory.
    expect(html).not.toContain('aria-label="Inventar"');
  });

  it("does not offer the approval while something blocks, or to somebody who may not decide", () => {
    const blocked = page(run({ plan: { ...run().plan, problems: [{ text: "Für die Dev-Umgebung fehlt im Tresor: CLOUDFLARE_API_TOKEN.", blocks: true }] } }));
    expect(text(blocked)).toContain("Für die Dev-Umgebung fehlt im Tresor: CLOUDFLARE_API_TOKEN.");
    expect(text(blocked)).toContain("Noch nicht freigebbar");
    expect(blocked).toMatch(/<button[^>]*disabled=""[^>]*>Freigeben und anlegen/);
    expect(text(page(run(), { canManage: false }))).not.toContain("Freigeben und anlegen");
  });

  it("says at which step a run stopped and why, and continues from there", () => {
    const stopped = run({
      status: "failed",
      step: "repository",
      projectId: null,
      note: "GitHub lehnt das Anlegen ab: Dem Token fehlt das Recht.",
      steps: [
        { id: "repository", label: "Repository anlegen", state: "failed" },
        { id: "dev", label: "Auf die Dev-Adresse warten", state: "pending" },
      ],
      resources: [resource("repository", "devUgur/terminbuch", { state: "failed", note: "Nicht angelegt." })],
    });
    const shown = text(page(stopped));
    expect(shown).toContain("GitHub lehnt das Anlegen ab: Dem Token fehlt das Recht.");
    expect(shown).toContain("Fortsetzen");
    expect(page(stopped)).toContain('aria-label="Inventar"');
    expect(shown).not.toContain("Freigeben und anlegen");
  });

  it("watches a run that waits for the dev address and leads to the project's file", () => {
    const waiting = run({
      status: "waiting",
      step: "dev",
      projectId: "terminbuch",
      note: "Wartet auf das erste Deployment nach Dev.",
      steps: [
        { id: "repository", label: "Repository anlegen", state: "done" },
        { id: "dev", label: "Auf die Dev-Adresse warten", state: "waiting" },
      ],
      resources: [resource("repository", "devUgur/terminbuch", { url: "https://github.com/devUgur/terminbuch" }), resource("worker", "terminbuch-web-dev", { state: "planned" })],
    });
    const html = page(waiting);
    expect(text(html)).toContain("Wartet auf das erste Deployment nach Dev.");
    expect(text(html)).toContain("Die Seite schaut alle paar Sekunden nach.");
    expect(html).toContain('href="/settings/projects/terminbuch"');
    expect(html).toContain('href="https://github.com/devUgur/terminbuch"');
  });

  it("shows a teardown as what is taken down, with a second question before it starts", () => {
    const down = run({
      kind: "teardown",
      projectId: "terminbuch",
      spec: {},
      plan: {
        project: { id: "terminbuch", name: "Terminbuch" },
        resources: [{ kind: "repository", provider: "github", name: "devUgur/terminbuch", text: "", action: "wird archiviert (nur noch lesbar; bei GitHub mit einem Klick rückgängig)" }],
        costs: ["Der Abbau kostet nichts."],
        problems: [{ text: "Im Tresor fehlt für dieses Projekt CLOUDFLARE_API_TOKEN.", blocks: false }],
      },
    });
    const shown = text(page(down));
    expect(shown).toContain("Abbau: Terminbuch");
    expect(shown).toContain("Was abgebaut wird");
    expect(shown).toContain("wird archiviert");
    // A problem that does not block is said, and the approval stays possible.
    expect(shown).toContain("Im Tresor fehlt für dieses Projekt CLOUDFLARE_API_TOKEN.");
    expect(page(down)).toMatch(/<button(?![^>]*disabled="")[^>]*>Freigeben und abbauen/);
  });
});

describe("the inventory in a project's file", () => {
  const inventory = (more: Partial<ProjectInventoryData> = {}): ProjectInventoryData => ({ canManage: true, resources: [resource("repository", "devUgur/terminbuch"), resource("worker", "terminbuch-web-dev", { state: "kept", note: "Nicht gelöscht: Im Tresor fehlt der Zugang zum Hosting." })], runs: [run({ status: "done", projectId: "terminbuch" })], error: null, ...more });
  const project = { id: "terminbuch", name: "Terminbuch", summary: null, repositories: [], key: "TRM" } as unknown as Project;

  it("lists what was made, says why something stayed, and offers the teardown", () => {
    const shown = text(renderToStaticMarkup(<Inventory projectId="terminbuch" data={inventory()} />));
    expect(shown).toContain("Angelegt von der Projektfabrik");
    expect(shown).toContain("geblieben");
    expect(shown).toContain("Nicht gelöscht: Im Tresor fehlt der Zugang zum Hosting.");
    expect(shown).toContain("Abbau planen");
  });

  it("shows nothing for a connected repository, and no teardown once everything is gone or to a reader", () => {
    expect(renderToStaticMarkup(<Inventory projectId="rc" data={inventory({ resources: [] })} />)).toBe("");
    const gone = inventory({ resources: [resource("repository", "devUgur/terminbuch", { state: "archived" })] });
    expect(text(renderToStaticMarkup(<Inventory projectId="terminbuch" data={gone} />))).not.toContain("Abbau planen");
    expect(text(renderToStaticMarkup(<Inventory projectId="terminbuch" data={inventory({ canManage: false })} />))).not.toContain("Abbau planen");
    // A teardown that is planned or stopped is the one to look at.
    const open = inventory({ runs: [run({ kind: "teardown", status: "failed", projectId: "terminbuch" })] });
    const html = text(renderToStaticMarkup(<Inventory projectId="terminbuch" data={open} />));
    expect(html).toContain("Zum Abbau");
    expect(html).not.toContain("Abbau planen");
  });

  it("takes a project of the factory down through its inventory, not through “entfernen”", () => {
    const made = text(renderToStaticMarkup(<SettingsTab project={project} canManage inventory={inventory()} />));
    expect(made).toContain("Abbau planen");
    expect(made).not.toContain("Projekt entfernen");
    const connected = text(renderToStaticMarkup(<SettingsTab project={project} canManage inventory={inventory({ resources: [] })} />));
    expect(connected).toContain("Projekt entfernen");
    expect(connected).not.toContain("Angelegt von der Projektfabrik");
  });
});

describe("dev does not run", () => {
  const standing = (more: Partial<NonNullable<ProjectStanding["incident"]>> = {}): ProjectStanding => ({
    id: "terminbuch",
    next: [],
    waiting: null,
    waits: [],
    incident: { app: "web", text: "Das Deployment von „web“ nach Dev ist gescheitert. Bis Dev wieder läuft, mergt das Projekt nur die Reparatur.", taskId: "task-1", taskKey: "TRM-7", logUrl: "https://github.com/devUgur/terminbuch/actions/runs/9", since: now - 600, ...more },
  });

  it("says so in the project's standing, with the repair ticket and the run as proof", () => {
    const html = renderToStaticMarkup(<Standing standing={standing()} projectId="terminbuch" />);
    expect(html).toContain('role="alert"');
    expect(text(html)).toContain("Dev läuft nicht");
    expect(text(html)).toContain("Merges angehalten");
    expect(text(html)).toContain("Reparatur-Ticket TRM-7 öffnen");
    expect(html).toContain("select=task:task-1");
    expect(html).toContain('href="https://github.com/devUgur/terminbuch/actions/runs/9"');
  });

  it("links no address that is not https, and shows nothing while dev runs", () => {
    const html = renderToStaticMarkup(<Standing standing={standing({ logUrl: "javascript:alert(1)", taskId: null })} projectId="terminbuch" />);
    expect(html).not.toContain("javascript:");
    expect(text(html)).not.toContain("Reparatur-Ticket");
    // The API's sentence opens with the heading's words; the box says them once.
    const said = text(renderToStaticMarkup(<Standing standing={standing({ text: "Dev läuft nicht: Das Deployment 501 der App „web“ ist gescheitert." })} projectId="terminbuch" />));
    expect(said.match(/Dev läuft nicht/g)).toHaveLength(1);
    expect(said).toContain("Das Deployment 501 der App „web“ ist gescheitert.");
    expect(text(renderToStaticMarkup(<Standing standing={{ id: "terminbuch", next: [], waiting: null, waits: [], incident: null }} projectId="terminbuch" />))).not.toContain("Dev läuft nicht");
  });
});
