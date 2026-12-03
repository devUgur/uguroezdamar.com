import { describe, expect, it } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import type { OfficeDelivery, OfficeInitiative, ReviewPatch } from "../apps/office/src/features/agents/types";
import { phaseOf } from "../apps/office/src/features/agents/ui/initiatives/phase";
import { planKey } from "../apps/office/src/features/agents/ui/initiatives/plan";
import { ReviewDecision } from "../apps/office/src/features/agents/ui/initiatives/ReviewDecision";

/** ADR 0059, Z4: after a sprint Ugur reads the planner's patch, applies it, sends it back or goes on without it. */
const run = (status: OfficeDelivery["status"], more: Partial<OfficeDelivery> = {}): OfficeDelivery => ({ id: "r1", taskId: "i", status, step: "review", rework: 0, note: null, steps: [], ...more });
const patch = (more: Partial<ReviewPatch> = {}): ReviewPatch => ({
  reasons: "Sprint 1 hat geliefert. Für den Reset fehlt der Mailversand.",
  lines: ["Neues Ticket „Mailversand einrichten“ (2 Punkte) in „Sprint 2“"],
  problems: [],
  ...more,
});
const noop = () => undefined;
const render = (review: OfficeDelivery, value: ReviewPatch | null) =>
  renderToStaticMarkup(<ReviewDecision review={review} patch={value} pending={false} onApprove={noop} onRevise={noop} onSkip={noop} />);

describe("the review after a sprint in the Office", () => {
  it("shows the reasons and each change, and offers to apply a patch that fits", () => {
    const html = render(run("awaiting_acceptance"), patch());
    expect(html).toContain("Für den Reset fehlt der Mailversand.");
    expect(html).toContain("Mailversand einrichten");
    expect(html).toContain("Änderungen übernehmen");
    expect(html).toContain("Änderungen verlangen");
    expect(html).toContain("Ohne Änderung weiter");
  });

  it("does not offer to apply a patch that does not fit, or a review that could not finish", () => {
    const misfit = render(run("awaiting_acceptance"), patch({ problems: ["drop: unbekanntes Ticket abc."] }));
    expect(misfit).toContain("unbekanntes Ticket abc.");
    expect(misfit).not.toContain("Änderungen übernehmen");
    const stuck = render(run("waiting_owner", { note: "Kein Planer erreichbar." }), null);
    expect(stuck).toContain("Kein Planer erreichbar.");
    expect(stuck).not.toContain("Änderungen übernehmen");
    expect(stuck).toContain("Ohne Änderung weiter");
  });

  it("names the phase and reloads the plan when the review moves on", () => {
    const initiative = (review: OfficeDelivery | null) => ({ id: "i", planning: run("done"), review, questions: [], backlog: {} }) as unknown as OfficeInitiative;
    expect(phaseOf(initiative(run("awaiting_acceptance")))).toEqual({ text: "Rückblick wartet auf dich", needsOwner: true });
    expect(phaseOf(initiative(run("running")))).toEqual({ text: "Team prüft den Sprint", needsOwner: false });
    expect(phaseOf(initiative(run("done")))).toEqual({ text: "freigegeben, Sprint läuft", needsOwner: false });
    // One sprint at a time in a project: the plan's sprint waits while another one runs.
    const sprint = (state: OfficeInitiative["sprint"]) => ({ ...initiative(null), sprint: state }) as OfficeInitiative;
    expect(phaseOf(sprint("planned")).text).toBe("freigegeben, wartet auf den laufenden Sprint");
    expect(phaseOf(sprint("active")).text).toBe("freigegeben, Sprint läuft");
    expect(phaseOf(sprint("done")).text).toBe("freigegeben, alle Sprints fertig");
    expect(planKey(initiative(run("running")))).not.toBe(planKey(initiative(run("done"))));
  });
});
