import { describe, expect, it } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import type { AgentSummary } from "../apps/office/src/features/agents/types";
import { OWNER, type ShownBubble } from "../apps/office/src/features/agents/ui/bubbles/bubbles";
import { SpeechBubbles } from "../apps/office/src/features/agents/ui/bubbles/SpeechBubbles";

/** The stack over one head: who speaks to whom is readable, the newest shows the face, what leaves and what stays differ. */
const chef: AgentSummary = { id: "chef", name: "Chef-Agent", role: "ceo", summary: "", modelAlias: "", dailyBudgetUsd: 0, desk: { x: 0, y: 0 }, lastEvent: null, lastEventAt: null, lastThreadId: null };
const names = { chef: "Chef-Agent", "product-owner": "Product Owner", developer: "Entwickler", "developer@cloud": "Entwickler" };
const bubble = (id: number, text: string, more: Partial<ShownBubble> = {}): ShownBubble => ({ id, agentId: "chef", kind: "speech", tone: "speech", text, bornAt: 0, leaveAt: 30_000, ...more });
const text = (html: string) => html.replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").trim();

describe("the stack of speech bubbles", () => {
  it("is nothing without bubbles", () => {
    expect(renderToStaticMarkup(<SpeechBubbles bubbles={[]} speaker={chef} names={names} />)).toBe("");
  });

  it("names whom a bubble is said to, also further up in the stack", () => {
    const html = renderToStaticMarkup(
      <SpeechBubbles
        speaker={chef}
        names={names}
        bubbles={[bubble(1, "Du bist dran: Planung.", { to: "product-owner" }), bubble(2, "Mach bitte die Tests grün.", { to: "developer@node:1" }), bubble(3, "Mit Login?", { to: OWNER }), bubble(4, "Ich fasse zusammen.")]}
      />,
    );
    const said = text(html);
    expect(said).toContain("Chef-Agent Product Owner Du bist dran: Planung.");
    // A developer at a seat nobody knows by name is found by his role.
    expect(said).toContain("Chef-Agent Entwickler Mach bitte die Tests grün.");
    expect(said).toContain("Chef-Agent dich Mit Login?");
    expect(said.endsWith("Chef-Agent Ich fasse zusammen.")).toBe(true);
    expect(html.match(/aria-label="an"/g)).toHaveLength(3);
  });

  it("says an order as the owner to the agent", () => {
    expect(text(renderToStaticMarkup(<SpeechBubbles speaker={chef} names={names} bubbles={[bubble(1, "Bereite das Release vor.", { kind: "order", tone: "order" })]} />))).toContain("Du Chef-Agent Bereite das Release vor.");
  });

  it("opens new bubbles, lets old ones leave, and leaves alone what was read or waits", () => {
    const html = renderToStaticMarkup(
      <SpeechBubbles speaker={chef} names={names} bubbles={[bubble(1, "geht", { leaving: true }), bubble(2, "gelesen", { settled: true }), bubble(3, "wartet", { sticky: true, leaveAt: undefined }), bubble(4, "neu")]} />,
    );
    const rows = html.split(/<div class="grid(?! min-w-0)/).slice(1);
    expect(rows).toHaveLength(4);
    expect(rows[0]).toContain("animate-bubble-out");
    expect(rows[1]).not.toContain("animate-bubble-in");
    expect(rows[2]).not.toContain("animate-bubble-in");
    expect(rows[3]).toContain("animate-bubble-in");
    // Only the newest has the face of who speaks, older ones are quieter.
    expect(rows[3]).not.toContain("opacity-");
    expect(rows[0]).toContain("opacity-65");
  });
});
