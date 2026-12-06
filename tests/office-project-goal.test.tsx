import { describe, expect, it, vi } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import type { GoalDraft, GoalView } from "../apps/office/src/features/projects/types";

vi.mock("../apps/office/src/features/projects/actions", () => ({ startGoal: vi.fn(), reviseGoal: vi.fn(), approveGoal: vi.fn(), answerGoal: vi.fn() }));
const { ProjectGoal } = await import("../apps/office/src/features/projects/ui/ProjectGoal");

/** ADR 0059, Z3: the project page shows the goal, starts a draft, and lets Ugur read, answer, send back and approve it. */
const draft = (more: Partial<GoalDraft> = {}): GoalDraft => ({
  initiativeId: "6c7f6a1e-0000-4000-8000-000000000001",
  status: "awaiting_acceptance",
  note: null,
  threadId: "6c7f6a1e-0000-4000-8000-000000000002",
  version: 2,
  assessment: "Next.js 16, keine Tests.",
  product: "# Projekt\n## Zweck\nTermine buchen.",
  problems: [],
  openQuestions: [],
  updatedAt: 0,
  ...more,
});
const render = (view: GoalView | null, more: { hasRepo?: boolean; canManage?: boolean } = {}) =>
  renderToStaticMarkup(<ProjectGoal view={view} projectId="mnp" hasRepo={more.hasRepo ?? true} canManage={more.canManage ?? true} />);

describe("the goal on the project page", () => {
  it("offers a draft when there is no goal, and needs a repository for it", () => {
    const html = render({ goal: null, draft: null });
    expect(html).toContain("Noch kein Ziel.");
    expect(html).toContain("Ziel erarbeiten");
    expect(render({ goal: null, draft: null }, { hasRepo: false })).toContain("Ein Ziel braucht ein Repository");
    expect(render({ goal: null, draft: null }, { canManage: false })).not.toContain("Ziel erarbeiten");
  });

  it("shows a finished draft with assessment, file and both decisions", () => {
    const html = render({ goal: null, draft: draft() });
    expect(html).toContain("Bestandsaufnahme");
    expect(html).toContain("Entwurf der PRODUCT.md (Fassung 2)");
    expect(html).toContain("Termine buchen.");
    expect(html).toContain("Ziel freigeben");
    expect(html).toContain("Änderungen verlangen");
    expect(html).not.toContain("Ziel erarbeiten");
  });

  it("does not offer to approve a draft without a sound file", () => {
    const html = render({ goal: null, draft: draft({ product: null, problems: ["Abschnitte fehlen: Nutzer."] }) });
    expect(html).toContain("Abschnitte fehlen: Nutzer.");
    expect(html).not.toContain("Ziel freigeben");
    expect(html).toContain("Änderungen verlangen");
  });

  it("asks the planner's questions while it waits, and shows an approved goal with its pull request", () => {
    const waiting = render({ goal: null, draft: draft({ status: "waiting_owner", note: "1 Rückfrage(n) an dich.", openQuestions: [{ id: "q1", question: "Welche Kalender?", proposal: "Google zuerst" }] }) });
    expect(waiting).toContain("Der Entwurf wartet auf dich: 1 Rückfrage(n) an dich.");
    expect(waiting).toContain("Welche Kalender?");
    expect(waiting).toContain("Vorschlag: Google zuerst");
    expect(waiting).toContain("Antworten senden");
    // Projektfabrik F1: a question with options is a click, the recommendation already checked.
    const choice = render({ goal: null, draft: draft({ status: "waiting_owner", openQuestions: [{ id: "q2", question: "Auch Outlook?", proposal: "Nein", options: ["Ja", "Nein"] }] }) });
    expect(choice).toContain("<legend");
    expect(choice.match(/name="answer:q2"/g)).toHaveLength(2);
    expect(choice).toContain('checked="" value="Nein"');
    expect(choice).toContain("empfohlen");

    const approved = render({ goal: { sha: "abcdef0123456789", commit: "c", prUrl: "https://github.com/x/pull/7", at: 1_796_220_000 }, draft: draft({ status: "done" }) });
    expect(approved).toContain("Freigegeben am");
    expect(approved).toContain("abcdef01");
    expect(approved).toContain("https://github.com/x/pull/7");
    expect(approved).toContain("Ziel überarbeiten");
    expect(approved).not.toContain("Ziel freigeben");
  });
});
