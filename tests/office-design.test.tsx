import { describe, expect, it } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import type { OfficeDelivery, OfficeDesign, OfficeInitiative } from "../apps/office/src/features/agents/types";
import { DesignDecision } from "../apps/office/src/features/agents/ui/initiatives/DesignDecision";
import { DesignPreview } from "../apps/office/src/features/agents/ui/initiatives/DesignPreview";
import { phaseOf } from "../apps/office/src/features/agents/ui/initiatives/phase";

/** Orchestration plan O4: Ugur reads the Designer's draft with its wireframes in a sandbox and approves it before the plan. */
const design = (more: Partial<OfficeDesign> = {}): OfficeDesign => ({
  wanted: true,
  chosen: false,
  version: 1,
  text: "Kunden buchen in drei Schritten. [Wireframe: start]",
  screens: [{ name: "start", html: "<!doctype html><html><body><h1>Termin wählen</h1></body></html>" }, { name: "bestaetigung", html: "<html><body>Gebucht</body></html>" }],
  problems: [],
  path: "docs/design/termine-buchen.md",
  pullRequest: null,
  ...more,
});
const noop = () => undefined;
const planning = (status: OfficeDelivery["status"], step: string): OfficeDelivery => ({ id: "r1", taskId: "i", status, step, rework: 0, note: null, steps: [] });
const initiative = (run: OfficeDelivery): OfficeInitiative => ({ id: "i", projectId: "p", title: "Termine", brief: null, createdAt: 0, planning: run, questions: [], artifacts: [], backlog: {} });

describe("the design in the Office", () => {
  it("shows the text and the first wireframe in a sandbox without scripts", () => {
    const html = renderToStaticMarkup(<DesignPreview design={design()} />);
    expect(html).toContain("Kunden buchen in drei Schritten.");
    expect(html).toContain('sandbox=""');
    expect(html).toContain("Termin wählen");
    expect(html).toContain("bestaetigung");
  });

  it("offers approval only for a usable draft, and always to ask for changes", () => {
    const ready = renderToStaticMarkup(<DesignDecision design={design()} pending={false} onApprove={noop} onRevise={noop} />);
    expect(ready).toContain("docs/design/termine-buchen.md");
    expect(ready).toContain("Entwurf freigeben");
    expect(ready).toContain("Änderungen verlangen");
    const broken = renderToStaticMarkup(<DesignDecision design={design({ problems: ["Kein Wireframe."] })} pending={false} onApprove={noop} onRevise={noop} />);
    expect(broken).toContain("Kein Wireframe.");
    expect(broken).toMatch(/<button[^>]*disabled[^>]*>Entwurf freigeben/);
  });

  it("names the design as what waits, before the plan", () => {
    expect(phaseOf(initiative(planning("awaiting_acceptance", "design")))).toEqual({ text: "Entwurf zur Freigabe", needsOwner: true });
    expect(phaseOf(initiative(planning("running", "design")))).toEqual({ text: "Team plant: Entwurf", needsOwner: false });
    expect(phaseOf(initiative(planning("awaiting_acceptance", "plan")))).toEqual({ text: "Planung zur Freigabe", needsOwner: true });
  });
});
