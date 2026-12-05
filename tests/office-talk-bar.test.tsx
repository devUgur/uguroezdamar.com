import { describe, expect, it } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import type { AgentSummary } from "../apps/office/src/features/agents/types";
import { TalkButton } from "../apps/office/src/features/agents/ui/talk/TalkButton";
import { TalkStrip } from "../apps/office/src/features/agents/ui/talk/TalkStrip";
import type { Talk } from "../apps/office/src/features/agents/ui/talk/useTalk";

/** The talk button beside the microphone, and the conversation where the text field was. */
const chef: AgentSummary = { id: "chef", name: "Chef-Agent", role: "ceo", summary: "", modelAlias: "", dailyBudgetUsd: 0, desk: { x: 0, y: 0 }, lastEvent: null, lastEventAt: null, lastThreadId: null };
const nothing = () => undefined;
const talk = (more: Partial<Talk> = {}): Talk => ({ supported: true, phase: "off", heard: "", saying: "", start: nothing, stop: nothing, interrupt: nothing, ...more });
const text = (html: string) => html.replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").trim();

describe("the talk button of the office's input", () => {
  it("is not there where the browser cannot hold a conversation", () => {
    expect(renderToStaticMarkup(<TalkButton talk={talk({ supported: false })} partnerName="Chef-Agent" />)).toBe("");
    expect(renderToStaticMarkup(<TalkButton talk={talk({ supported: null })} partnerName="Chef-Agent" />)).toBe("");
  });

  it("names who it talks with", () => {
    const html = renderToStaticMarkup(<TalkButton talk={talk()} partnerName="Chef-Agent" />);
    expect(html).toContain('aria-label="Mit Chef-Agent sprechen"');
    expect(html).toContain('aria-pressed="false"');
    expect(html).not.toContain(' disabled=""');
    expect(html).toContain('type="button"');
    // Said openly, as at the microphone: listening and speaking are the browser's.
    expect(html).toContain('title="Mit Chef-Agent sprechen (Erkennung und Stimme macht der Browser)"');
  });

  it("asks for one person where nobody or several are chosen", () => {
    const html = renderToStaticMarkup(<TalkButton talk={talk()} partnerName={null} />);
    expect(html).toContain('aria-label="Zum Sprechen eine Person wählen"');
    expect(html).toContain(' disabled=""');
  });

  it("ends the conversation while one runs, also while a message is being sent", () => {
    const html = renderToStaticMarkup(<TalkButton talk={talk({ phase: "speaking" })} partnerName="Chef-Agent" />);
    expect(html).toContain('aria-label="Gespräch beenden"');
    expect(html).toContain('aria-pressed="true"');
    expect(html).toContain('title="Gespräch beenden (Esc)"');
  });
});

describe("the conversation in the input", () => {
  it("is nothing while nobody talks", () => {
    expect(renderToStaticMarkup(<TalkStrip talk={talk()} partner={chef} />)).toBe("");
  });

  it("says whose turn it is and how a turn ends", () => {
    const html = renderToStaticMarkup(<TalkStrip talk={talk({ phase: "listening" })} partner={chef} />);
    expect(text(html)).toContain("Chef-Agent hört zu Sprich einfach. Eine Pause schickt es ab.");
    expect(html).toContain('role="status"');
    // The owner has the turn: there is nobody to interrupt.
    expect(html).not.toContain("Unterbrechen");
  });

  it("shows what was understood, then what is said, and lets the owner cut in", () => {
    const heard = renderToStaticMarkup(<TalkStrip talk={talk({ phase: "listening", heard: "Wie weit ist der Build" })} partner={chef} />);
    expect(text(heard)).toContain("Chef-Agent hört zu Wie weit ist der Build");
    const thinking = renderToStaticMarkup(<TalkStrip talk={talk({ phase: "thinking", heard: "Wie weit ist der Build" })} partner={chef} />);
    expect(text(thinking)).toContain("Chef-Agent denkt nach Wie weit ist der Build");
    expect(thinking).toContain("Unterbrechen");
    const speaking = renderToStaticMarkup(<TalkStrip talk={talk({ phase: "speaking", heard: "Wie weit ist der Build", saying: "Er ist grün." })} partner={chef} />);
    expect(text(speaking)).toContain("Chef-Agent spricht Er ist grün.");
    expect(speaking).not.toContain("Wie weit");
    expect(speaking).toContain("Unterbrechen");
  });
});
