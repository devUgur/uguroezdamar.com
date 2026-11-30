import { hash } from "../../world/random";

/** How many project colors there are (`--project-1` … in globals.css). */
export const PROJECT_TONES = [1, 2, 3, 4, 5, 6, 7, 8] as const;
export type ProjectTone = (typeof PROJECT_TONES)[number];

/**
 * A color per project. It follows from the id, so it mostly stays when other projects come and go; two projects that
 * would share one move apart as long as there are colors left.
 */
export function projectTones(ids: readonly string[]): Record<string, ProjectTone> {
  const taken = new Set<ProjectTone>();
  const tones: Record<string, ProjectTone> = {};
  for (const id of [...ids].sort()) {
    const first = Math.floor(hash(id) * PROJECT_TONES.length);
    const order = PROJECT_TONES.map((_, step) => PROJECT_TONES[(first + step) % PROJECT_TONES.length] ?? 1);
    const tone = order.find((candidate) => !taken.has(candidate)) ?? order[0] ?? 1;
    taken.add(tone);
    tones[id] = tone;
  }
  return tones;
}
