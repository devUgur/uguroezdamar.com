import { describe, expect, it, vi } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import type { AutopilotProject } from "../apps/office/src/features/autonomy/types";

vi.mock("../apps/office/src/features/autonomy/actions", () => ({ setAutopilot: async () => null, setAutonomy: async () => null, setLimit: async () => null }));
const { AutopilotBlock } = await import("../apps/office/src/features/autonomy/ui/AutopilotBlock");

/** ADR 0067: under Berechtigungen each project shows whether the autopilot runs, why it waits, and its last step. */
const project = (more: Partial<AutopilotProject> = {}): AutopilotProject => ({
  projectId: "shop", name: "Shop", enabled: true, graceMinutes: 30, pausedReason: null, lastNote: "Plan freigegeben, erster Sprint gestartet.", lastTickAt: 1_764_840_000,
  log: [{ move: "approve_plan", outcome: "done", detail: "Plan freigegeben, erster Sprint gestartet.", at: 1_764_840_000 }], ...more,
});

describe("the autopilot block", () => {
  it("shows the state, the last note and the grace period of each project", () => {
    const html = renderToStaticMarkup(<AutopilotBlock projects={[project(), project({ projectId: "blog", name: "Blog", enabled: false, log: [], lastNote: null })]} canManage />);
    expect(html).toContain("Autopilot je Projekt");
    expect(html).toContain("Plan freigegeben, erster Sprint gestartet.");
    expect(html).toContain("Frist 30 Min.");
    expect(html).toContain("Aus: jeder nächste Schritt wartet auf dich.");
  });

  it("says why a paused project stopped, and when the API does not know the autopilot yet", () => {
    expect(renderToStaticMarkup(<AutopilotBlock projects={[project({ pausedReason: "Autopilot angehalten: 3 Fehlschläge in 24 Stunden." })]} canManage />)).toContain("3 Fehlschläge");
    expect(renderToStaticMarkup(<AutopilotBlock projects={null} canManage={false} />)).toContain("kennt den Autopiloten noch nicht");
  });
});
