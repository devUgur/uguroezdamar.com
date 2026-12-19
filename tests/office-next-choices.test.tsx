import { describe, expect, it } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import { effectOf, placeOf } from "../apps/office/src/features/agents/ui/chat/choice";
import { NextChoices } from "../apps/office/src/features/agents/ui/chat/NextChoices";

/**
 * Flow plan K4 (03.12.2026): the owner clicked an option that only went to the chef as a message, and the chef wrote
 * PRODUCT.md himself instead of starting the goal workflow. The card now says before the click what the click does,
 * and does exactly that: the platform starts it, the office opens the place where Ugur decides, or it is said.
 */
describe("the choice card", () => {
  it("numbers the options, marks the recommendation once and says what each click does", () => {
    const html = renderToStaticMarkup(
      <NextChoices
        question="Wie soll das Ziel entstehen?"
        recipient="Chef-Agent"
        options={[
          { label: "Ziel erarbeiten", detail: "Der Product Owner schreibt PRODUCT.md.", recommended: true, action: { kind: "goal", projectId: "shop" } },
          { label: "Freigaben ansehen", action: { kind: "approvals", projectId: "shop" } },
          { label: "Erst reden" },
        ]}
        onPick={() => undefined}
        onWrite={() => undefined}
      />,
    );
    expect(html).toContain("Wie soll das Ziel entstehen?");
    expect(html.match(/<li/g)).toHaveLength(3);
    expect(html.match(/Empfohlen/g)).toHaveLength(1);
    expect(html).toContain("Der Product Owner schreibt PRODUCT.md.");
    expect(html.indexOf("startet sofort")).toBeLessThan(html.indexOf("öffnet die Freigaben"));
    expect(html).toContain("als Antwort an Chef-Agent");
    expect(html).toContain("Etwas anderes: selbst schreiben");
  });

  it("opens the place where each decision is made, and never promises a place it does not have", () => {
    const at = (kind: string, on?: string) => placeOf({ kind, projectId: "shop", targetId: "t-1", ...(on ? { on } : {}) } as Parameters<typeof placeOf>[0]);
    expect(at("answer_questions", "initiative")).toBe("/?project=shop&select=initiative:t-1");
    expect(at("answer_questions", "goal")).toBe("/settings/projects/shop");
    expect(at("accept", "ticket")).toBe("/?project=shop&view=board&select=task:t-1");
    expect(at("unblock")).toBe("/?project=shop&view=board&select=task:t-1");
    // The platform's notes about handed-on work (orchestration plan O2): the conversation opens, the rest runs.
    expect(at("conversation")).toBe("/?project=shop&view=chats&thread=t-1");
    for (const kind of ["retry", "cancel", "team", "approve_plan"] as const) expect(effectOf({ label: kind, action: { kind, projectId: "shop", targetId: "t-1" } }, "x").kind).toBe("run");
    expect(at("approvals")).toBe("/?project=shop&select=approvals");
    expect(at("plan")).toBe("/?project=shop&select=initiative:new");
    // The mode is picked on the page of the project (structure plan S1).
    expect(at("autonomy")).toBe("/settings/projects/shop");
    // An older choice that does not say what it accepts is said, not guessed.
    expect(at("accept")).toBeNull();
    expect(effectOf({ label: "Abnehmen", action: { kind: "accept", projectId: "shop", targetId: "t-1" } }, "Chef-Agent")).toEqual({ kind: "say", text: "als Antwort an Chef-Agent" });
    expect(effectOf({ label: "Sprint", action: { kind: "start_sprint", projectId: "shop", targetId: "s-1" } }, "x").kind).toBe("run");
  });
});
