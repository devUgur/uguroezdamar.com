import { describe, expect, it } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import type { AgentSummary } from "../apps/office/src/features/agents/types";
import { OWNER, type ShownBubble } from "../apps/office/src/features/agents/ui/bubbles/bubbles";
import { SpeechBubbles } from "../apps/office/src/features/agents/ui/bubbles/SpeechBubbles";

/** The stack over one head: who speaks to whom is readable, the newest shows the face, what leaves and what stays differ. */
const chef: AgentSummary = { id: "chef", name: "Chef-Agent", role: "ceo", summary: "", modelAlias: "", dailyBudgetUsd: 0, desk: { x: 0, y: 0 }, lastEvent: null, lastEventAt: null, lastThreadId: null };
const names = { chef: "Chef-Agent", "product-owner": "Product Owner", developer: "Entwickler", "developer@cloud": "Entwickler" };
const bubble = (id: number, text: string, more: Partial<ShownBubble> = {}): ShownBubble => ({ id, agentId: "chef", kind: "speech", tone: "speech", text, bornAt: 0, ...more });
const text = (html: string) => html.replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").trim();

describe("the lines of speech over one head", () => {
  it("is nothing without bubbles", () => {
    expect(renderToStaticMarkup(<SpeechBubbles bubbles={[]} speaker={chef} names={names} />)).toBe("");
  });

  it("says who speaks in every line, and to whom where it is said to somebody", () => {
    const html = renderToStaticMarkup(
      <SpeechBubbles
        speaker={chef}
        names={names}
        bubbles={[bubble(1, "Du bist dran: Planung.", { to: "product-owner", row: 3 }), bubble(2, "Mach bitte die Tests grün.", { to: "developer@node:1", row: 2 }), bubble(3, "Mit Login?", { to: OWNER, row: 1 }), bubble(4, "Ich fasse zusammen.", { row: 0 })]}
      />,
    );
    const said = text(html);
    expect(said).toContain("Chef-Agent Product Owner : Du bist dran: Planung.");
    // A developer at a seat nobody knows by name is found by his role.
    expect(said).toContain("Chef-Agent Entwickler : Mach bitte die Tests grün.");
    expect(said).toContain("Chef-Agent dich : Mit Login?");
    expect(said.endsWith("Chef-Agent : Ich fasse zusammen.")).toBe(true);
    expect(html.match(/aria-label="an"/g)).toHaveLength(3);
    // All alike: one shape, four lines of text at most.
    expect(html.match(/max-w-xl/g)).toHaveLength(4);
    expect(html.match(/line-clamp-4/g)).toHaveLength(4);
    // Each with the face of who speaks.
    expect(html.match(/data-slot="avatar"/g)).toHaveLength(4);
  });

  it("says an order as the owner to the agent", () => {
    expect(text(renderToStaticMarkup(<SpeechBubbles speaker={chef} names={names} bubbles={[bubble(1, "Bereite das Release vor.", { kind: "order", tone: "order" })]} />))).toContain("Du Chef-Agent : Bereite das Release vor.");
  });

  it("leaves room beneath a line for every row it moved up by itself", () => {
    const rows = (html: string) => html.split(/<div class="grid/).slice(1);
    // Two lines one after the other stand close; the older one is a row up.
    const close = rows(renderToStaticMarkup(<SpeechBubbles speaker={chef} names={names} bubbles={[bubble(1, "eins", { row: 1 }), bubble(2, "zwei", { row: 0 })]} />));
    expect(close.map((row) => row.match(/data-step/g)?.length ?? 0)).toEqual([0, 0]);
    // After a while alone, the older one stands two rows higher, and the newest has left the head by one.
    const apart = rows(renderToStaticMarkup(<SpeechBubbles speaker={chef} names={names} bubbles={[bubble(1, "eins", { row: 4 }), bubble(2, "zwei", { row: 1 })]} />));
    expect(apart.map((row) => row.match(/data-step/g)?.length ?? 0)).toEqual([2, 1]);
    // Old lines stay as readable as new ones: nothing fades before it leaves.
    expect(apart.join("")).not.toContain("opacity-");
  });

  it("opens new lines, lets old ones leave, and leaves alone what waits", () => {
    const html = renderToStaticMarkup(<SpeechBubbles speaker={chef} names={names} bubbles={[bubble(1, "geht", { leaving: true, row: 6 }), bubble(2, "wartet", { sticky: true }), bubble(3, "neu", { row: 0 })]} />);
    const rows = html.split(/<div class="grid/).slice(1);
    expect(rows).toHaveLength(3);
    expect(rows[0]).toContain("animate-bubble-out");
    expect(rows[1]).not.toContain("animate-bubble-in");
    expect(rows[2]).toContain("animate-bubble-in");
  });

  it("has its full size from the start: what is not written yet takes its room unseen", () => {
    const rows = renderToStaticMarkup(
      <SpeechBubbles speaker={chef} names={names} bubbles={[bubble(1, "wartet auf dich", { sticky: true }), bubble(2, "schon lange gesagt", { row: 3 }), bubble(3, "wird geschrieben", { row: 0, bornAt: Date.now() })]} />,
    )
      .split(/<div class="grid/)
      .slice(1);
    // What waits for Ugur is there at once, and so is a line written long ago that comes back into view.
    expect(rows[0]).not.toContain("invisible");
    expect(rows[1]).not.toContain("invisible");
    expect(rows[2]).toContain('<span class="invisible">wird geschrieben</span>');
  });
});
