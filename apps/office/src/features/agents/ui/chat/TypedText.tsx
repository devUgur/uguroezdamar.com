"use client";

import { STREAM_PACE } from "../typing/reveal";
import { useReveal } from "../typing/useReveal";
import { closeOpenMarks, MessageText } from "./MessageText";

interface TypedTextProps {
  text: string;
  /** Written at this moment: it is written out evenly as it arrives, instead of appearing in the bursts it comes in. */
  live?: boolean;
  /**
   * The newest stored text. Where the same text was being written a moment ago (the live line it replaces), it goes on
   * from there instead of standing there whole at once; otherwise it is simply there.
   */
  resume?: boolean;
}

/** What an agent wrote, as Markdown; live text flows in the way a person would read it being written. */
export function TypedText({ text, live = false, resume = false }: TypedTextProps) {
  const shown = useReveal(text, live || resume ? STREAM_PACE : null, { shared: true, whole: !live });
  return <MessageText text={shown < text.length ? closeOpenMarks(text.slice(0, shown)) : text} />;
}
