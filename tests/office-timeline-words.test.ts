import { describe, expect, it } from "vitest";
import { usd } from "../apps/office/src/lib/format";
import { timelineLine } from "../apps/office/src/features/agents/ui/board/timelineWords";

describe("a ticket's timeline in the owner's words", () => {
  it("names a change of status with what caused it, and marks a block", () => {
    expect(timelineLine({ kind: "status", at: 1, from: "in_progress", to: "blocked", source: "workflow", actor: null, reason: "wartet auf Ugur" })).toEqual({ title: "In Arbeit → Blockiert", detail: "vom Ablauf · wartet auf Ugur", alert: true });
  });

  it("gives a run its role, length, steps and cost", () => {
    expect(timelineLine({ kind: "run", at: 0, runId: "r", agentId: "developer", status: "done", steps: 7, costUsd: 0.12, endedAt: 300_000 })).toEqual({ title: "Lauf von Entwickler · Erledigt · 5 Min.", detail: `7 Schritte · ${usd(0.12)}`, alert: false });
    expect(timelineLine({ kind: "run", at: 0, runId: "r", agentId: "developer", status: "step_limit", steps: 1, costUsd: 0, endedAt: null })).toMatchObject({ detail: "1 Schritt · ohne Kosten", alert: true });
  });

  it("puts verdicts, held-back actions and links into words", () => {
    expect(timelineLine({ kind: "verdict", at: 1, verdict: "changes_requested", status: "completed", summary: "Test fehlt", agentId: "reviewer" })).toEqual({ title: "QA: Nacharbeit nötig", detail: "Test fehlt", alert: true });
    expect(timelineLine({ kind: "rule", at: 1, decision: "approve", tool: "repo_open_pull_request", reason: "Braucht Freigabe.", agentId: "developer" }).title).toBe("Wartete auf deine Freigabe: öffnet Pull Request");
    expect(timelineLine({ kind: "link", at: 1, link: "pull_request", ref: "42", title: "Impressum", state: "merged", url: null }).title).toBe("Pull Request #42 · gemergt");
    expect(timelineLine({ kind: "step", at: 0, step: "implement", agentId: "developer", status: "failed", attempt: 2, summary: null, threadId: "t", endedAt: null })).toMatchObject({ title: "Umsetzung, Runde 2: Entwickler · gescheitert", alert: true });
  });
});
