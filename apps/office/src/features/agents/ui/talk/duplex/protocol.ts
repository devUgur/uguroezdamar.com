/**
 * What the voice service says on the socket of a spoken conversation, besides the audio (apps/api/modal/voice_server.py).
 * Audio goes both ways as binary messages: mono PCM, 16 bit, 24 kHz, 3200 samples (133 ms) a frame.
 */
export const VOICE_RATE = 24_000;
export const VOICE_FRAME_SAMPLES = 3_200;

export type VoiceMessage =
  /** The service is not ready yet: its model loads after a cold start, or the conversation's prompt runs. */
  | { type: "status"; state: "loading" | "preparing" }
  | { type: "ready"; maxSeconds: number; voice: string; language: string }
  /** What the partner says, as it says it. */
  | { type: "text"; text: string }
  | { type: "end"; reason: string; seconds: number };

export function readVoiceMessage(data: string): VoiceMessage | null {
  let value: unknown;
  try {
    value = JSON.parse(data);
  } catch {
    return null;
  }
  if (!value || typeof value !== "object") return null;
  const message = value as Record<string, unknown>;
  const text = (key: string) => (typeof message[key] === "string" ? (message[key] as string) : "");
  const number = (key: string) => (typeof message[key] === "number" && Number.isFinite(message[key]) ? (message[key] as number) : 0);
  switch (message.type) {
    case "status":
      return { type: "status", state: message.state === "preparing" ? "preparing" : "loading" };
    case "ready":
      return { type: "ready", maxSeconds: number("maxSeconds"), voice: text("voice"), language: text("language") };
    case "text":
      return { type: "text", text: text("text") };
    case "end":
      return { type: "end", reason: text("reason"), seconds: number("seconds") };
    default:
      return null;
  }
}

/** Why a conversation ended, for the owner; null where there is nothing to say: he hung up himself. */
export function endNote(reason: string): string | null {
  switch (reason) {
    case "stop":
      return null;
    case "limit":
      return "Das Gespräch hat seine längste Dauer erreicht.";
    case "daily":
      return "Die Gesprächsminuten für heute sind aufgebraucht.";
    case "idle":
      return "Aufgelegt, weil niemand mehr gesprochen hat.";
    case "gone":
      return "Vom Mikrofon kam nichts mehr an; das Gespräch wurde beendet.";
    case "busy":
      return "Die Stimme ist gerade in einem anderen Gespräch.";
    case "unauthorized":
      return "Das Gespräch wurde nicht angenommen. Bitte noch einmal versuchen.";
    default:
      return "Die Stimme ist ausgefallen. Bitte noch einmal versuchen.";
  }
}
