import { describe, expect, it } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import type { AgentSummary } from "../apps/office/src/features/agents/types";
import { TalkButton } from "../apps/office/src/features/agents/ui/talk/TalkButton";
import { TalkStrip } from "../apps/office/src/features/agents/ui/talk/TalkStrip";
import type { Talk } from "../apps/office/src/features/agents/ui/talk/useTalk";

/** The talk button beside the microphone, and the conversation where the text field was. */
const chef: AgentSummary = { id: "chef", name: "Chef-Agent", role: "ceo", summary: "", modelAlias: "", dailyBudgetUsd: 0, desk: { x: 0, y: 0 }, lastEvent: null, lastEventAt: null, lastThreadId: null };
const nothing = () => undefined;
const talk = (more: Partial<Talk> = {}): Talk => ({ voice: "browser", supported: true, phase: "off", heard: "", saying: "", start: nothing, stop: nothing, interrupt: nothing, ...more });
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

  it("says of the speech model that it only chats, and of the agent that it answers itself", () => {
    const chat = renderToStaticMarkup(<TalkButton talk={talk({ voice: "chat" })} partnerName="Chef-Agent" />);
    expect(chat).toContain('title="Mit Chef-Agent sprechen (menschliche Stimme, nur zum Plaudern)"');
    const agent = renderToStaticMarkup(<TalkButton talk={talk({ voice: "agent" })} partnerName="Chef-Agent" />);
    expect(agent).toContain('title="Mit Chef-Agent sprechen (antwortet selbst, mit menschlicher Stimme)"');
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

describe("the conversation with the agent in a human voice in the input", () => {
  const agent = (more: Partial<Talk>) => talk({ voice: "agent", ...more });

  it("says that the voice is waking up, and offers nothing to interrupt yet", () => {
    const html = renderToStaticMarkup(<TalkStrip talk={agent({ phase: "waking" })} partner={chef} />);
    expect(text(html)).toContain("Chef-Agent wacht auf Die Stimme startet. Nach einer Pause dauert das bis zu einer Minute.");
    expect(html).not.toContain("Unterbrechen");
  });

  it("says that a pause sends it and that the owner can speak into the answer", () => {
    const html = renderToStaticMarkup(<TalkStrip talk={agent({ phase: "listening" })} partner={chef} />);
    expect(text(html)).toContain("Chef-Agent hört zu Sprich einfach. Eine Pause schickt es ab, und du kannst jederzeit dazwischenreden.");
    expect(html).not.toContain("Unterbrechen");
  });

  it("shows what was understood, then what is said, and keeps the button to cut in", () => {
    const heard = renderToStaticMarkup(<TalkStrip talk={agent({ phase: "listening", heard: "Wie weit ist der Build" })} partner={chef} />);
    expect(text(heard)).toContain("Chef-Agent hört zu Wie weit ist der Build");
    const thinking = renderToStaticMarkup(<TalkStrip talk={agent({ phase: "thinking", heard: "Wie weit ist der Build" })} partner={chef} />);
    expect(text(thinking)).toContain("Chef-Agent denkt nach Wie weit ist der Build");
    expect(thinking).toContain("Unterbrechen");
    const speaking = renderToStaticMarkup(<TalkStrip talk={agent({ phase: "speaking", heard: "Wie weit ist der Build", saying: "Er ist grün." })} partner={chef} />);
    expect(text(speaking)).toContain("Chef-Agent spricht Er ist grün.");
    expect(speaking).toContain("Unterbrechen");
  });
});

describe("the conversation with the speech model that chats in the input", () => {
  const human = (more: Partial<Talk>) => talk({ voice: "chat", ...more });

  it("says that the voice is waking up, which can take a minute", () => {
    const html = renderToStaticMarkup(<TalkStrip talk={human({ phase: "waking" })} partner={chef} />);
    expect(text(html)).toContain("Chef-Agent wacht auf Die Stimme startet. Nach einer Pause dauert das bis zu einer Minute.");
    expect(html).toContain('role="status"');
    expect(html).not.toContain("Unterbrechen");
  });

  it("invites the owner to simply talk, into the partner's words too, and needs no button for that", () => {
    const listening = renderToStaticMarkup(<TalkStrip talk={human({ phase: "listening" })} partner={chef} />);
    expect(text(listening)).toContain("Chef-Agent hört zu Sag einfach hallo. Du kannst jederzeit dazwischenreden.");
    const speaking = renderToStaticMarkup(<TalkStrip talk={human({ phase: "speaking", saying: "Hallo Ugur, was gibt es?" })} partner={chef} />);
    expect(text(speaking)).toContain("Chef-Agent spricht Hallo Ugur, was gibt es?");
    expect(speaking).not.toContain("Unterbrechen");
  });

  it("keeps what the partner said on the screen while the owner answers", () => {
    const html = renderToStaticMarkup(<TalkStrip talk={human({ phase: "listening", saying: "Hallo Ugur, was gibt es?" })} partner={chef} />);
    expect(text(html)).toContain("Chef-Agent hört zu Hallo Ugur, was gibt es?");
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
