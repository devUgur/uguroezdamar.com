import { claude } from "./claude.ts";
import { codex } from "./codex.ts";
import { copilot } from "./copilot.ts";
import { CODER_IDS, type CoderAdapter, type CoderId } from "./port.ts";

/** The CLIs a node can run. A fourth one is a file next to these, an entry here and its id in the platform's list. */
export const CODERS: Record<CoderId, CoderAdapter> = { claude, codex, copilot };

export function coderById(id: unknown): CoderAdapter | null {
  return CODER_IDS.includes(id as CoderId) ? CODERS[id as CoderId] : null;
}
