import { describe, expect, it } from "vitest";
import { buildReport, entriesOfAutopilot, entriesWithoutTimeline, reasonClass, renderReport, type ReportEntry, type ReportTask } from "../tooling/cli/src/commands/report.ts";

/** `pnpm ugur report`: throughput per day from the tickets and their timelines, and the reasons work went back. */
const NOW = Date.parse("2026-12-14T12:00:00+01:00");
const at = (iso: string) => Date.parse(iso);
const task = (id: string, key: string, status: string): ReportTask => ({ id, key, title: `Ticket ${key}`, status, updatedAt: NOW / 1000 });

describe("pnpm ugur report", () => {
  it("puts varying texts of one reason into one class", () => {
    expect(reasonClass("Umsetzung wurde ohne Ergebnis beendet: 40 Min.")).toBe(reasonClass("Umsetzung wurde ohne Ergebnis beendet: 25 Min."));
    expect(reasonClass("kein grüner Lauf auf dem Head-Commit 8ace1cd")).toBe(reasonClass("kein grüner Lauf auf dem Head-Commit 23c9462"));
    expect(reasonClass("Letzte Runde für „A“")).toBe(reasonClass("Letzte Runde für „B und C“"));
    expect(reasonClass(null)).toBe("ohne Grund");
  });

  it("counts per day what was finished, what went back and what the runs cost", () => {
    const timelines = new Map<string, ReportEntry[]>([
      ["a", [
        { at: at("2026-12-13T10:00:00+01:00"), kind: "run", status: "completed", costUsd: 0.5 },
        { at: at("2026-12-13T10:30:00+01:00"), kind: "verdict", verdict: "pass", status: "completed" },
        { at: at("2026-12-13T10:31:00+01:00"), kind: "status", from: "qa", to: "done", reason: "QA bestanden, gemergt" },
      ]],
      ["b", [
        { at: at("2026-12-13T23:30:00+01:00"), kind: "run", status: "failed", costUsd: 0.25 },
        { at: at("2026-12-14T00:10:00+01:00"), kind: "status", from: "in_progress", to: "backlog", reason: "Umsetzung wurde ohne Ergebnis beendet: 40 Min." },
        { at: at("2026-12-14T09:00:00+01:00"), kind: "verdict", verdict: "needs_human", status: "completed", summary: "Ein automatisches Bestehen ist nicht ausreichend belegt: CI fehlt." },
        // Planning moves are not a setback, and neither is anything before the window.
        { at: at("2026-12-14T09:30:00+01:00"), kind: "status", from: "ready", to: "backlog", reason: "umgeplant" },
        { at: at("2026-11-01T09:30:00+01:00"), kind: "status", from: "qa", to: "done", reason: "alt" },
      ]],
    ]);
    const report = buildReport([task("a", "MNP-1", "done"), task("b", "MNP-2", "backlog")], timelines, { days: 2, now: NOW });

    expect(report.days.map((day) => day.day)).toEqual(["2026-12-13", "2026-12-14"]);
    expect(report.days[0]).toMatchObject({ done: 1, laidBack: 0, runs: 2, failedRuns: 1, costUsd: 0.75, verdicts: { pass: 1 } });
    expect(report.days[1]).toMatchObject({ done: 0, laidBack: 1, runs: 0, verdicts: { needs_human: 1 } });
    expect(report.finished).toEqual([{ key: "MNP-1", title: "Ticket MNP-1", day: "2026-12-13" }]);
    expect(report.now).toEqual({ done: 1, backlog: 1 });
    expect(report.reasons.map((entry) => [entry.reason, entry.count, entry.tickets])).toEqual([
      ["QA: Ein automatisches Bestehen ist nicht ausreichend belegt", 1, ["MNP-2"]],
      ["Umsetzung wurde ohne Ergebnis beendet", 1, ["MNP-2"]],
    ]);

    const text = renderReport("mein-neues-projekt", "dev", report).join("\n");
    expect(text).toContain("Summe: 1 erledigt, 1 zurückgelegt, 2 Läufe, $0.75, $0.75 je erledigtem Ticket.");
    expect(text).toContain("Jetzt: 1 backlog, 1 done.");
  });

  it("still reports on an API without timelines: closings, the last verdict, what the autopilot laid back", () => {
    const done = { ...task("a", "MNP-1", "done"), completedAt: at("2026-12-13T10:31:00+01:00") / 1000, latestReview: { status: "completed", verdict: "pass", summary: null, createdAt: at("2026-12-13T10:30:00+01:00") } };
    expect(entriesWithoutTimeline(done).map((entry) => [entry.kind, entry.to ?? entry.verdict])).toEqual([["status", "done"], ["verdict", "pass"]]);
    expect(entriesWithoutTimeline(task("b", "MNP-2", "backlog"))).toEqual([]);

    const loose = entriesOfAutopilot([
      { move: "lay_aside", outcome: "done", at: at("2026-12-14T00:10:00+01:00") / 1000, detail: "„Spike: Stimmen testen“ zurück ins Backlog gelegt; der Planer plant neu: Umsetzung wurde ohne Ergebnis beendet: 40 Min." },
      { move: "last_round", outcome: "done", at: at("2026-12-14T01:00:00+01:00") / 1000, detail: "Letzte Runde für „Seite“; es wartete auf dich: QA braucht deine Einschätzung: Belege fehlen." },
      { move: "approve_plan", outcome: "done", at: at("2026-12-14T02:00:00+01:00") / 1000, detail: "Plan freigegeben." },
    ]);
    const report = buildReport([done], new Map([["a", entriesWithoutTimeline(done)]]), { days: 2, now: NOW, loose });
    expect(report.days[0]).toMatchObject({ done: 1, verdicts: { pass: 1 } });
    expect(report.days[1]).toMatchObject({ laidBack: 2 });
    expect(report.reasons.map((entry) => entry.reason)).toEqual(["Letzte Runde – QA braucht deine Einschätzung", "Umsetzung wurde ohne Ergebnis beendet"]);
    expect(renderReport("p", "dev", report).join("\n")).not.toContain("je erledigtem Ticket");
  });
});
