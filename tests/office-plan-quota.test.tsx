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
    const html = renderToStaticMarkup(<PlanQuotaBlock quota={[quota()]} policy={null} />);
    expect(html).toContain("Claude Code · Max");
    expect(html).toContain("80 %");
    expect(html).toContain("≈ 3,60 $");
    expect(html).toContain("von ≈ 4,50 $ (gelernt aus einem Treffer)");
    expect(html).toContain("Reset Mi., 15:00");
    expect(html).toContain("Decke unbekannt");
    expect(html).not.toContain("pausiert");
  });

  it("marks a guessed reset and a paused account", () => {
    const html = renderToStaticMarkup(<PlanQuotaBlock quota={[quota({ session: { ...quota().session, resetKnown: false }, pausedUntil: RESET })]} policy={null} />);
    expect(html).toContain("Reset spätestens Mi., 15:00 (geschätzt)");
    expect(html).toContain("pausiert bis Mi., 15:00");
  });

  it("shows a window the plan reported itself, and a warning (ADR 0061, R1)", () => {
    const session = { ...quota().session, usedPercent: 62, measured: true };
    const html = renderToStaticMarkup(<PlanQuotaBlock quota={[quota({ session, limit: { status: "warning", usedPercent: 62, resetsAt: RESET, at: RESET - 3_600_000 } })]} policy={null} />);
    expect(html).toContain("62 %");
    expect(html).toContain("vom Abo gemeldet · Reset Mi., 15:00");
    expect(html).toContain("Abo warnt: bald an der Grenze");
    // The estimate of that window is not shown beside the measurement.
    expect(html).not.toContain("≈ 3,60 $");
  });

  it("says when no plan has run yet", () => {
    expect(renderToStaticMarkup(<PlanQuotaBlock quota={[]} policy={null} />)).toContain("Noch kein Lauf über ein Abo.");
  });

  it("shows what the plan takes now and the owner's rules (Z2)", () => {
    const gates: PlanQuota["gates"] = [
      { klass: "P0", label: "Gespräche", ok: true, until: null, text: null },
      { klass: "P1", label: "Tickets", ok: true, until: null, text: null },
      { klass: "P2", label: "Planung", ok: false, until: RESET, text: "Das 5-Stunden-Fenster des Abos „Max“ ist für Planung voll (ab 70 %); es wartet bis Mi., 15:00." },
      { klass: "P3", label: "Hintergrund", ok: false, until: RESET, text: "Hintergrund wartet." },
    ];
    const html = renderToStaticMarkup(<PlanQuotaBlock quota={[quota({ gates })]} policy={{ reservePercent: 30, windowStartHour: 6, windowHours: 18, timeZone: "Europe/Berlin", version: 0 }} />);
    expect(html).toContain("30 % jeder Woche bleiben dir. Arbeit ohne dich startet von 6 bis 0 Uhr");
    expect(html).toContain("Planung<span class=\"sr-only\">wartet</span>");
    expect(html).toContain("Tickets<span class=\"sr-only\">läuft</span>");
    // The first reason only.
    expect(html).toContain("ist für Planung voll (ab 70 %)");
    expect(html).not.toContain("Hintergrund wartet.");
  });
});
