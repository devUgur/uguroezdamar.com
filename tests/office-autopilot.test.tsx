import { describe, expect, it, vi } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import type { AutopilotProject } from "../apps/office/src/features/autonomy/types";
import type { ProjectRun } from "../apps/office/src/features/projects/types";

vi.mock("../apps/office/src/features/autonomy/actions", () => ({ setGrace: async () => null, setAutonomy: async () => null, setMandate: async () => null }));
vi.mock("../apps/office/src/features/projects/mode-actions", () => ({ setProjectMode: async () => null }));
const { AutopilotBlock } = await import("../apps/office/src/features/autonomy/ui/AutopilotBlock");
const { MandateBlock } = await import("../apps/office/src/features/autonomy/ui/MandateBlock");
const { ProjectMode } = await import("../apps/office/src/features/projects/ui/ProjectMode");

/**
 * Structure plan S1: the mode of a project is picked on its page and only shown under Berechtigungen, where each
 * project also says what the platform last did by itself (ADR 0067) and why it stopped.
 */
const project = (more: Partial<AutopilotProject> = {}): AutopilotProject => ({
  projectId: "shop", name: "Shop", mode: "guided", autonomy: "high", enabled: true, graceMinutes: 30, pausedReason: null, lastNote: "Plan freigegeben, erster Sprint gestartet.", lastTickAt: 1_764_840_000,
  log: [{ move: "approve_plan", outcome: "done", detail: "Plan freigegeben, erster Sprint gestartet.", at: 1_764_840_000 }], ...more,
});

describe("the block under Berechtigungen", () => {
  it("shows the mode, the last note and the grace period of each project, and leads to the project to change it", () => {
    const html = renderToStaticMarkup(<AutopilotBlock projects={[project(), project({ projectId: "blog", name: "Blog", mode: "off", enabled: false, log: [], lastNote: null })]} canManage />);
    expect(html).toContain("Betriebsart je Projekt");
    expect(html).toContain("Begleitet");
    expect(html).toContain("Plan freigegeben, erster Sprint gestartet.");
    expect(html).toContain("Frist 30 Min.");
    expect(html).toContain("Nichts läuft von selbst. Jeder nächste Schritt wartet auf dich.");
    expect(html).toContain('href="/settings/projects/shop"');
    // No second switch: the mode is not set here.
    expect(html).not.toContain("Autopilot von");
  });

  it("reads the mode of an API from before S1 from its switch and level", () => {
    const html = renderToStaticMarkup(<AutopilotBlock projects={[project({ mode: undefined, autonomy: undefined, enabled: true })]} canManage />);
    expect(html).toContain("Begleitet");
  });

  it("says why a paused project stopped, and when the API does not know the mode yet", () => {
    const paused = renderToStaticMarkup(<AutopilotBlock projects={[project({ pausedReason: "Autopilot angehalten: 3 Fehlschläge in 24 Stunden." })]} canManage />);
    expect(paused).toContain("3 Fehlschläge");
    expect(paused).toContain("Wieder einschalten");
    expect(renderToStaticMarkup(<AutopilotBlock projects={null} canManage={false} />)).toContain("kennt die Betriebsart noch nicht");
  });
});

describe("the mandate of the Assistent (ADR 0073)", () => {
  const available = [
    { id: "release", label: "Release-PR nach main", hard: true, hasTool: false },
    { id: "project", label: "Projekte und Repositories anlegen, verbinden oder entfernen", hard: true, hasTool: true },
  ];

  it("shows the switch and each class with whether the owner's word is enough", () => {
    const html = renderToStaticMarkup(<MandateBlock mandate={{ enabled: true, classes: ["project"], version: 1, available, recent: [{ tool: "project_manage", class: "project", detail: "Projekt aus der Liste nehmen: Albion Online", projectId: null, at: 1_765_500_000_000 }] }} canManage />);
    expect(html).toContain("Zuletzt in deinem Auftrag");
    expect(html).toContain("Projekt aus der Liste nehmen: Albion Online");
    expect(html).toContain("Vollmacht erteilt");
    expect(html).toMatch(/aria-pressed="true"[^>]*value="project"|value="project"[^>]*aria-pressed="true"/);
    expect(html).toMatch(/aria-pressed="false"[^>]*value="release"|value="release"[^>]*aria-pressed="false"/);
    expect(html).toContain("Dein Wort genügt");
    expect(html).toContain("noch kein Werkzeug");
    // An API before the inheritance: no switch for it.
    expect(html).not.toContain("Aufträge laufen bis zum Merge");
  });

  it("shows whether an order runs up to its merge", () => {
    const on = renderToStaticMarkup(<MandateBlock mandate={{ enabled: true, classes: ["project"], inherit: true, version: 1, available }} canManage />);
    expect(on).toMatch(/aria-pressed="true"[^>]*value="inherit"|value="inherit"[^>]*aria-pressed="true"/);
    // An API before the check against his words: no switch for it. With it, the switch says what it does.
    expect(on).not.toContain("Abgleich mit deinen Worten");
    const checked = renderToStaticMarkup(<MandateBlock mandate={{ enabled: true, classes: ["project"], inherit: true, verify: true, version: 1, available }} canManage />);
    expect(checked).toMatch(/aria-pressed="true"[^>]*value="verify"|value="verify"[^>]*aria-pressed="true"/);
    expect(checked).toContain("Es sieht nur deine Nachrichten und die Handlung");
    expect(renderToStaticMarkup(<MandateBlock mandate={{ enabled: true, classes: ["project"], inherit: true, verify: false, version: 1, available }} canManage />)).toContain("ohne diese Prüfung");
    expect(on).toContain("arbeitet selbstständig");
    const off = renderToStaticMarkup(<MandateBlock mandate={{ enabled: true, classes: ["project"], inherit: false, version: 1, available }} canManage />);
    expect(off).toContain("folgt der Betriebsart seines Projekts");
  });

  it("locks the classes while it is off, and says when the API does not know it", () => {
    const off = renderToStaticMarkup(<MandateBlock mandate={{ enabled: false, classes: ["project"], version: 2, available }} canManage />);
    expect(off).toContain("Keine Vollmacht");
    expect(off).toMatch(/<button[^>]*disabled=""[^>]*value="project"|<button[^>]*value="project"[^>]*disabled=""/);
    expect(renderToStaticMarkup(<MandateBlock mandate={null} canManage />)).toContain("kennt die Vollmacht noch nicht");
  });
});

const run = (more: Partial<ProjectRun> = {}): ProjectRun => ({ projectId: "shop", mode: "guided", autonomy: "high", ownerMerges: false, pausedReason: null, lastNote: "Ticket abnehmen: „Login“. Wartet auf deinen Merge: QA bestanden.", lastTickAt: null, ...more });

describe("the mode on the project's page", () => {
  it("offers the three modes, marks the chosen one and says what stays with the owner", () => {
    const html = renderToStaticMarkup(<ProjectMode run={run()} projectId="shop" canManage />);
    for (const label of ["Aus", "Begleitet", "Selbstständig"]) expect(html).toContain(label);
    expect(html).toMatch(/aria-pressed="true"[^>]*value="guided"|value="guided"[^>]*aria-pressed="true"/);
    expect(html).toContain("Du mergst jedes Ticket.");
    expect(html).toContain("Wartet auf deinen Merge");
    expect(html).toContain("Immer bei dir: Release nach main");
    expect(html).toContain("Stufe dahinter: Hoch.");
    expect(html).not.toContain("Repository der Plattform");
  });

  it("says that the platform's own repository is always merged by the owner, why a project paused, and locks for others", () => {
    const html = renderToStaticMarkup(<ProjectMode run={run({ mode: "autonomous", autonomy: "max", ownerMerges: true, pausedReason: "Autopilot angehalten: 40 Schritte in 24 Stunden." })} projectId="uguroezdamar" canManage={false} />);
    expect(html).toContain("In diesem Repository mergst immer du");
    expect(html).toContain("40 Schritte in 24 Stunden");
    expect(html).toContain("Wähle „Selbstständig“ erneut");
    expect(html).toContain("Ändern darf nur der Owner.");
    expect(html).toContain("disabled");
    expect(renderToStaticMarkup(<ProjectMode run={null} projectId="shop" canManage />)).toContain("kennt die Betriebsart noch nicht");
  });
});
