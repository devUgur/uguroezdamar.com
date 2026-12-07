import { speakersOf, type StagePrefs } from "../hud/stagePrefs";
import type { BubbleFilter } from "./bubbles";

/** What the stored choice means for the bubbles; null when nobody speaks. */
export function bubbleFilterOf(prefs: StagePrefs | null): BubbleFilter | null {
  if (!prefs) return null;
  const speakers = speakersOf(prefs);
  if (speakers === "none") return null;
  return { kinds: prefs.bubbleKinds, muted: prefs.bubbleMuted, onlySelected: speakers === "selected", silent: speakers === "selected", writing: prefs.bubbleWriting, long: prefs.bubbleLong, compact: prefs.bubbleDensity === "compact" };
}
