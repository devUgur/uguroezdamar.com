import { describe, expect, it, vi } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import type { AutopilotProject } from "../apps/office/src/features/autonomy/types";
import type { ProjectRun } from "../apps/office/src/features/projects/types";

vi.mock("../apps/office/src/features/autonomy/actions", () => ({ setGrace: async () => null, setAutonomy: async () => null, setLimit: async () => null }));
vi.mock("../apps/office/src/features/projects/mode-actions", () => ({ setProjectMode: async () => null }));
const { AutopilotBlock } = await import("../apps/office/src/features/autonomy/ui/AutopilotBlock");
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
