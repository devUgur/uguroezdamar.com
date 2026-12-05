/**
 * The ticket of one spoken conversation (ADR 0060). The browser of the office talks to the voice service directly
 * (apps/api/modal/voice_server.py); this API never carries the audio. What the service may believe about a caller is
 * what this API signed: who talks, with which character card, voice and language, and for how long. The key is shared
 * with the service (VOICE_TICKET_SECRET) and never leaves the two servers.
 *
 *   v1.<payload, JSON in base64url>.<HMAC-SHA256 over "v1.<payload>", base64url>
 */
export const VOICE_TICKET_VERSION = "v1";

/** The fields of Haru's character card; the service renders them in the conversation's language. */
export interface VoiceCard {
  persona: string;
  name: string;
  other_name: string;
  relationship: string;
  situation: string;
  backchannel: "low" | "mid" | "high";
}

export interface VoiceTicket {
  /** One conversation; the service opens each id once. */
  sid: string;
  /** Unix seconds until which the conversation may begin. */
  exp: number;
  tenant: string;
  language: string;
  /** A reference voice of the service, or "" for the language's own. */
  voice: string;
  card: VoiceCard;
  speakFirst: boolean;
  /** Longest conversation and the day's allowance, both in seconds; the service keeps them. */
  maxSeconds: number;
  dailySeconds: number;
}

function base64url(bytes: Uint8Array): string {
  let binary = "";
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary).replaceAll("+", "-").replaceAll("/", "_").replace(/=+$/, "");
}

export async function signVoiceTicket(ticket: VoiceTicket, secret: string): Promise<string> {
  const encoder = new TextEncoder();
  const signed = `${VOICE_TICKET_VERSION}.${base64url(encoder.encode(JSON.stringify(ticket)))}`;
  const key = await crypto.subtle.importKey("raw", encoder.encode(secret), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  const signature = new Uint8Array(await crypto.subtle.sign("HMAC", key, encoder.encode(signed)));
  return `${signed}.${base64url(signature)}`;
}
