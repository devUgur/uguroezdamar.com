import { describe, expect, it } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import type { PlanQuota } from "../apps/office/src/features/activity/types";
import { PlanQuotaBlock } from "../apps/office/src/features/activity/ui/PlanQuotaBlock";

/** ADR 0059, Z1: the activity page shows how full each plan is, what is learned and what is guessed. */
const RESET = Date.parse("2026-12-02T14:00:00Z");
const quota = (more: Partial<PlanQuota> = {}): PlanQuota => ({
  coder: "claude",
  account: "Max",
  session: { units: 3.6, ceiling: 4.5, usedPercent: 80, startedAt: RESET - 5 * 3_600_000, resetsAt: RESET, resetKnown: true },
  week: { units: 12.3, ceiling: null, usedPercent: null, startedAt: RESET - 7 * 86_400_000, resetsAt: null, resetKnown: false },
  hits: 1,
  lastHitAt: null,
  lastHitWindow: "session",
  pausedUntil: null,
  ...more,
});

describe("the plans' quota on the activity page", () => {
  it("shows a learned window with its reset and a week whose ceiling is still unknown", () => {
    const html = renderToStaticMarkup(<PlanQuotaBlock quota={[quota()]} />);
    expect(html).toContain("Claude Code · Max");
    expect(html).toContain("80 %");
    expect(html).toContain("≈ 3,60 $");
    expect(html).toContain("von ≈ 4,50 $ (gelernt aus einem Treffer)");
    expect(html).toContain("Reset Mi., 15:00");
    expect(html).toContain("Decke unbekannt");
    expect(html).not.toContain("pausiert");
  });

  it("marks a guessed reset and a paused account", () => {
    const html = renderToStaticMarkup(<PlanQuotaBlock quota={[quota({ session: { ...quota().session, resetKnown: false }, pausedUntil: RESET })]} />);
    expect(html).toContain("Reset spätestens Mi., 15:00 (geschätzt)");
    expect(html).toContain("pausiert bis Mi., 15:00");
  });

  it("says when no plan has run yet", () => {
    expect(renderToStaticMarkup(<PlanQuotaBlock quota={[]} />)).toContain("Noch kein Lauf über ein Abo.");
  });
});
