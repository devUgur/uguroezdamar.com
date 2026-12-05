import { createHmac } from "node:crypto";
import { describe, expect, it } from "vitest";
import { voiceCard, voiceLanguage, voiceOf, VOICE_LANGUAGES } from "../apps/api/src/voice/card.ts";
import { VOICE_DAILY_SECONDS, VOICE_SESSION_SECONDS, VOICE_TICKET_SECONDS } from "../apps/api/src/voice/routes.ts";
import { signVoiceTicket, type VoiceTicket } from "../apps/api/src/voice/ticket.ts";
import { AGENTS } from "../apps/api/src/agents/registry.ts";
import { apiHarness } from "./_helpers/api-env.ts";

/**
 * Spoken conversations with a human voice (ADR 0060): the API never carries audio. It signs a ticket the voice
 * service believes (apps/api/modal/voice_server.py reads the same format) and writes the card that is all the speech
 * model knows about the person of the office.
 */
const SECRET = "0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef";
const URL_OF_SERVICE = "wss://voice.test/talk";
const URL_OF_SPEECH = "wss://speech.test/talk";

function payloadOf(ticket: string): VoiceTicket {
  return JSON.parse(Buffer.from(ticket.split(".")[1] ?? "", "base64url").toString("utf8")) as VoiceTicket;
}

const subject = { name: "Entwickler", summary: "Baut und ändert Code in den Projekten.", owner: "Ugur", recent: ["Talk-Knopf im Office", "Stimme mit Haru"] };

describe("the ticket of a spoken conversation", () => {
  const ticket: VoiceTicket = {
    sid: "4f0c6a8e-2b1d-4c3e-9a7f-0123456789ab",
    exp: 1_800_000_000,
    tenant: "owner",
    language: "de",
    voice: "de-2",
    card: voiceCard(subject, "de"),
    speakFirst: true,
    maxSeconds: 1800,
    dailySeconds: 3600,
  };

  it("is the payload and an HMAC-SHA256 over it, as the voice service checks it", async () => {
    const signed = await signVoiceTicket(ticket, SECRET);
    const [version, payload, signature] = signed.split(".");
    expect(version).toBe("v1");
    expect(signature).toBe(createHmac("sha256", SECRET).update(`v1.${payload}`).digest("base64url"));
    // Umlauts and quotation marks survive the way there.
    expect(payloadOf(signed)).toEqual(ticket);
    expect(signed).toMatch(/^[A-Za-z0-9_.-]+$/);
  });

  it("is another ticket under another key", async () => {
    expect(await signVoiceTicket(ticket, SECRET)).not.toBe(await signVoiceTicket(ticket, `${SECRET}x`));
  });
});

describe("the card the speech model gets", () => {
  it("says who the person is, who calls and what they last wrote about", () => {
    const card = voiceCard(subject, "de");
    expect(card.name).toBe("Entwickler");
    expect(card.other_name).toBe("Ugur");
    expect(card.persona).toContain("Entwickler arbeitet im Büro von Ugur");
    expect(card.persona).toContain("Baut und ändert Code in den Projekten.");
    expect(card.relationship).toContain("Ugur leitet das Büro");
    expect(card.situation).toContain("„Talk-Knopf im Office“; „Stimme mit Haru“");
    expect(card.backchannel).toBe("mid");
    // The caller opens the conversation (routes.ts: speakFirst false), and the card says so.
    expect(card.situation).toContain("meldet sich zuerst");
  });

  it("exists in every language the model has wording for, without the German summary elsewhere", () => {
    for (const language of VOICE_LANGUAGES) {
      const card = voiceCard(subject, language);
      expect(card.persona).toContain("Entwickler");
      expect(card.persona).toContain("Ugur");
      expect(card.situation.length).toBeGreaterThan(20);
      expect(card.persona.includes("Baut und ändert Code")).toBe(language === "de");
    }
  });

  it("stays small whatever a title or a summary brings", () => {
    const card = voiceCard({ name: "Entwickler", summary: "x".repeat(5_000), owner: "Ugur", recent: Array.from({ length: 10 }, (_, index) => `Titel ${index}\n${"y".repeat(500)}`) }, "de");
    const size = Object.values(card).join("\n").length;
    expect(size).toBeLessThan(2_000);
    expect(card.situation).not.toContain("\n");
    expect(card.situation).not.toContain("Titel 3");
  });

  it("names nobody where only an address is known", () => {
    const card = voiceCard({ ...subject, owner: "" }, "de");
    expect(card.other_name).toBe("");
    expect(card.relationship).toContain("die andere Person leitet das Büro");
  });

  it("falls back to German for a language it does not know", () => {
    expect(voiceLanguage("fr")).toBe("fr");
    expect(voiceLanguage("tlh")).toBe("de");
    expect(voiceLanguage(undefined)).toBe("de");
  });

  it("gives neighbours in the list of roles different voices, the same person always the same", () => {
    expect([0, 1, 2, 3, 4].map((place) => voiceOf(place, "de"))).toEqual(["de-1", "de-2", "de-3", "de-4", "de-1"]);
    expect(voiceOf(-1, "en")).toBe("en-1");
  });
});

describe("/api/voice", () => {
  it("is switched off while the service's address or the key is missing", async () => {
    for (const env of [{}, { VOICE_URL: URL_OF_SERVICE }, { VOICE_TICKET_SECRET: SECRET }, { VOICE_URL: "https://not-a-socket", VOICE_TICKET_SECRET: SECRET }, { VOICE_URL: URL_OF_SERVICE, VOICE_TICKET_SECRET: "short" }]) {
      const h = apiHarness(env);
      expect((await h.request("/api/voice")).body).toMatchObject({ enabled: false });
      const refused = await h.request("/api/voice/session", { method: "POST", body: { agentId: "developer" } });
      expect(refused.status).toBe(503);
    }
  });

  it("hands out the service's address and a ticket for one conversation with one person", async () => {
    const h = apiHarness({ VOICE_URL: URL_OF_SERVICE, VOICE_TICKET_SECRET: SECRET });
    expect((await h.request("/api/voice")).body).toMatchObject({ enabled: true, languages: VOICE_LANGUAGES, sessionSeconds: VOICE_SESSION_SECONDS, dailySeconds: VOICE_DAILY_SECONDS });

    const before = Math.floor(Date.now() / 1000);
    const opened = await h.request("/api/voice/session", { method: "POST", body: { agentId: "developer", language: "en" }, headers: { "x-portal-actor-name": "Ugur" } });
    expect(opened.status).toBe(200);
    const body = opened.body as { url: string; ticket: string; language: string; voice: string; expiresAt: number; maxSeconds: number };
    expect(body.url).toBe(URL_OF_SERVICE);
    expect(body.language).toBe("en");
    expect(body.voice).toMatch(/^en-[1-4]$/);

    const [version, payload, signature] = body.ticket.split(".");
    expect(signature).toBe(createHmac("sha256", SECRET).update(`${version}.${payload}`).digest("base64url"));
    const ticket = payloadOf(body.ticket);
    expect(ticket).toMatchObject({ lane: "chat", tenant: "owner", language: "en", voice: body.voice, speakFirst: false, maxSeconds: VOICE_SESSION_SECONDS, dailySeconds: VOICE_DAILY_SECONDS });
    expect(ticket.sid).toMatch(/^[0-9a-f-]{36}$/);
    expect(ticket.exp).toBeGreaterThanOrEqual(before + VOICE_TICKET_SECONDS);
    expect(ticket.exp).toBeLessThanOrEqual(before + VOICE_TICKET_SECONDS + 5);
    expect(ticket.card?.other_name).toBe("Ugur");
    expect(ticket.card?.persona).toContain("Ugur's office");
    expect(ticket.hints).toBeUndefined();
    // The key itself never travels.
    expect(JSON.stringify(opened.body)).not.toContain(SECRET);
  });

  it("puts what the two last wrote about into the card", async () => {
    const h = apiHarness({ VOICE_URL: URL_OF_SERVICE, VOICE_TICKET_SECRET: SECRET });
    const thread = (await h.request("/api/threads", { method: "POST", body: { agentId: "developer" } })).body as { id: string };
    await h.env.DB.prepare("UPDATE threads SET title = ? WHERE id = ?").bind("Kontaktformular prüfen", thread.id).run();
    const opened = await h.request("/api/voice/session", { method: "POST", body: { agentId: "developer" } });
    expect(payloadOf((opened.body as { ticket: string }).ticket).card?.situation).toContain("„Kontaktformular prüfen“");
  });

  it("gives the agent itself ears and a voice in its own lane, at its own service", async () => {
    const both = apiHarness({ VOICE_URL: URL_OF_SERVICE, VOICE_SPEECH_URL: URL_OF_SPEECH, VOICE_TICKET_SECRET: SECRET });
    expect((await both.request("/api/voice")).body).toMatchObject({ enabled: true, agent: true });

    const opened = await both.request("/api/voice/session", { method: "POST", body: { agentId: "developer", language: "de", lane: "agent" }, headers: { "x-portal-actor-name": "Ugur" } });
    expect(opened.status).toBe(200);
    const body = opened.body as { url: string; ticket: string; lane: string; language: string; voice: string };
    expect(body).toMatchObject({ url: URL_OF_SPEECH, lane: "agent", language: "de" });
    // The same person has the same voice in both lanes.
    const chat = (await both.request("/api/voice/session", { method: "POST", body: { agentId: "developer", language: "de" } })).body as { url: string; voice: string; lane: string };
    expect(chat).toMatchObject({ url: URL_OF_SERVICE, lane: "chat", voice: body.voice });

    const ticket = payloadOf(body.ticket);
    expect(ticket).toMatchObject({ lane: "agent", tenant: "owner", language: "de", voice: body.voice, maxSeconds: VOICE_SESSION_SECONDS, dailySeconds: VOICE_DAILY_SECONDS });
    // The agent knows who it is: its ears only learn how the names around it are written.
    expect(ticket.card).toBeUndefined();
    expect(ticket.speakFirst).toBeUndefined();
    expect(ticket.hints).toContain("Ugur");
    expect(ticket.hints).toContain(AGENTS.developer!.name);
    expect((ticket.hints ?? "").length).toBeLessThanOrEqual(200);
    const [version, payload, signature] = body.ticket.split(".");
    expect(signature).toBe(createHmac("sha256", SECRET).update(`${version}.${payload}`).digest("base64url"));
  });

  it("switches each lane on by its own address, and knows no third", async () => {
    const chatOnly = apiHarness({ VOICE_URL: URL_OF_SERVICE, VOICE_TICKET_SECRET: SECRET });
    expect((await chatOnly.request("/api/voice")).body).toMatchObject({ enabled: true, agent: false });
    expect((await chatOnly.request("/api/voice/session", { method: "POST", body: { agentId: "developer", lane: "agent" } })).status).toBe(503);
    expect((await chatOnly.request("/api/voice/session", { method: "POST", body: { agentId: "developer", lane: "chat" } })).status).toBe(200);

    const agentOnly = apiHarness({ VOICE_SPEECH_URL: URL_OF_SPEECH, VOICE_TICKET_SECRET: SECRET });
    expect((await agentOnly.request("/api/voice")).body).toMatchObject({ enabled: false, agent: true });
    expect((await agentOnly.request("/api/voice/session", { method: "POST", body: { agentId: "developer", lane: "agent" } })).status).toBe(200);
    expect((await agentOnly.request("/api/voice/session", { method: "POST", body: { agentId: "developer" } })).status).toBe(503);
    expect((await agentOnly.request("/api/voice/session", { method: "POST", body: { agentId: "developer", lane: "phone" } })).status).toBe(400);
    expect((await agentOnly.request("/api/voice/session", { method: "POST", body: { agentId: "developer", lane: 7 } })).status).toBe(400);
  });

  it("refuses an unknown person, a broken body, another method and a caller without the service token", async () => {
    const h = apiHarness({ VOICE_URL: URL_OF_SERVICE, VOICE_TICKET_SECRET: SECRET });
    expect((await h.request("/api/voice/session", { method: "POST", body: { agentId: "nobody" } })).status).toBe(404);
    expect((await h.request("/api/voice/session", { method: "POST", raw: "{" })).status).toBe(400);
    expect((await h.request("/api/voice/session")).status).toBe(405);
    expect((await h.request("/api/voice/session", { method: "POST", body: { agentId: "developer" }, auth: false })).status).toBe(401);
  });
});
