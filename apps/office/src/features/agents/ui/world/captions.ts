import type { Caption } from "../../world/simulation";

/** What an agent is doing, in words, for the label under its name. */
export const CAPTION_LABEL: Record<Caption, string> = {
  working: "arbeitet",
  waiting: "wartet auf Freigabe",
  error: "Fehler",
  handoff: "Übergabe",
  toDesk: "geht an den Platz",
  toMeeting: "geht zur Übergabe",
  coffee: "Kaffeepause",
  lounge: "Pause",
  chat: "plaudert",
  play: "spielt Kicker",
  read: "liest",
  toPause: "unterwegs",
};
