import { claude } from "./claude.ts";
import { lmstudio, ollama, platform, zai } from "./claude-plans.ts";
import { codex } from "./codex.ts";
import { copilot } from "./copilot.ts";
import { CODER_IDS, type CoderAdapter, type CoderId } from "./port.ts";

/**
 * The plans a node can work with. Another CLI is a file next to these, another plan of a CLI an adapter in its file;
 * both need an entry here and the id in the platform's list (apps/api nodes/port.ts).
 */
export const CODERS: Record<CoderId, CoderAdapter> = { claude, codex, copilot, zai, ollama, lmstudio, platform };

export function coderById(id: unknown): CoderAdapter | null {
  return CODER_IDS.includes(id as CoderId) ? CODERS[id as CoderId] : null;
}

/**
 * The signed-in plans a node offers right now. A plan with a model on this machine counts only while its server
 * answers: without it the plan could take a ticket and do nothing with it.
 */
export function offeredCoders(signedIn: readonly CoderId[], services: readonly { name: string }[]): CoderId[] {
  return signedIn.filter((id) => {
    const { credential } = CODERS[id];
    return credential.kind !== "local" || services.some((service) => service.name === credential.service.name);
  });
}
