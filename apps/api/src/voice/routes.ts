import { AGENTS } from "../agents/registry.ts";
import type { Caller } from "../auth.ts";
import type { Env } from "../env.ts";
import { voiceCard, voiceLanguage, voiceOf, VOICE_LANGUAGES } from "./card.ts";
import { signVoiceTicket } from "./ticket.ts";

/** A ticket opens a conversation only this long after it was made: time for a cold start of the service, not more. */
export const VOICE_TICKET_SECONDS = 180;
/** Longest conversation and the day's allowance (voice-conversation-plan.md, G-E5). The service keeps both. */
export const VOICE_SESSION_SECONDS = 30 * 60;
export const VOICE_DAILY_SECONDS = 60 * 60;

function json(data: unknown, status = 200): Response {
  return new Response(JSON.stringify(data), { status, headers: { "content-type": "application/json; charset=utf-8", "cache-control": "no-store" } });
}

/** The service's WebSocket address and the key its tickets are signed with, or null while either is missing. */
function voiceService(env: Env): { url: string; secret: string } | null {
  const url = env.VOICE_URL?.trim() ?? "";
  const secret = env.VOICE_TICKET_SECRET ?? "";
  return /^wss?:\/\//.test(url) && secret.length >= 32 ? { url, secret } : null;
}

/** What the two last wrote about: the titles of their open conversations, newest first. */
async function recentTitles(env: Env, tenantId: string, agentId: string): Promise<string[]> {
  const { results } = await env.DB.prepare(
    "SELECT title FROM threads WHERE tenant_id = ? AND agent_id = ? AND archived = 0 AND title IS NOT NULL AND title <> '' ORDER BY updated_at DESC LIMIT 3",
  )
    .bind(tenantId, agentId)
    .all<{ title: string }>();
  return results.map((row) => String(row.title));
}

/**
 * /api/voice (GET): whether spoken conversations are switched on, and in which languages.
 * /api/voice/session (POST {agentId, language}): the address of the voice service and a ticket for one conversation
 * with that person of the office. The audio goes from the browser straight to the service (ADR 0060).
 */
export async function handleVoice(request: Request, env: Env, caller: Caller, path: string): Promise<Response | null> {
  if (path !== "/api/voice" && path !== "/api/voice/session") return null;
  const service = voiceService(env);
  if (path === "/api/voice") {
    if (request.method !== "GET") return json({ error: "Methode nicht erlaubt" }, 405);
    return json({ enabled: service !== null, languages: VOICE_LANGUAGES, sessionSeconds: VOICE_SESSION_SECONDS, dailySeconds: VOICE_DAILY_SECONDS });
  }
  if (request.method !== "POST") return json({ error: "Methode nicht erlaubt" }, 405);
  if (!service) return json({ error: "Die menschliche Stimme ist in dieser Umgebung nicht eingerichtet." }, 503);

  let input: { agentId?: unknown; language?: unknown };
  try {
    input = (await request.json()) as typeof input;
  } catch {
    return json({ error: "Ungültiger JSON-Body." }, 400);
  }
  const agentId = typeof input.agentId === "string" ? input.agentId : "";
  const definition = AGENTS[agentId];
  if (!definition) return json({ error: "Unbekannter Agent" }, 404);

  const language = voiceLanguage(input.language);
  const voice = voiceOf(Object.keys(AGENTS).indexOf(agentId), language);
  const expiresAt = Math.floor(Date.now() / 1000) + VOICE_TICKET_SECONDS;
  const sessionId = crypto.randomUUID();
  const ticket = await signVoiceTicket(
    {
      sid: sessionId,
      exp: expiresAt,
      tenant: caller.tenantId,
      language,
      voice,
      card: voiceCard({ name: definition.name, summary: definition.summary, owner: caller.name ?? "", recent: await recentTitles(env, caller.tenantId, agentId) }, language),
      // The caller speaks first. Measured 2026-12-05: asked to open against silence, Haru starts in the middle of a
      // conversation that never was ("was gibt es zu essen"); spoken to, it greets and answers.
      speakFirst: false,
      maxSeconds: VOICE_SESSION_SECONDS,
      dailySeconds: VOICE_DAILY_SECONDS,
    },
    service.secret,
  );
  // Who asked for a conversation, for the log of the host; the words and the audio are kept nowhere.
  console.log("voice ticket", JSON.stringify({ session: sessionId, tenant: caller.tenantId, agent: agentId, language, voice }));
  return json({ url: service.url, ticket, expiresAt, language, voice, maxSeconds: VOICE_SESSION_SECONDS });
}
