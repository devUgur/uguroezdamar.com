import { PROJECT_STAGES, VERSIONINGS } from "../core/profile.ts";
import { isProfileId, isStage, isVersioning, PROFILE_IDS } from "./catalog.ts";

export interface ProfileChange {
  profile?: string | null;
  stage?: string | null;
  versioning?: string | null;
}

/** Checks a change of a project's profile from the owner or the planner: undefined keeps a field, null clears it. */
export function checkProfileChange(input: { profile?: unknown; stage?: unknown; versioning?: unknown }): ProfileChange | { error: string } {
  const change: ProfileChange = {};
  if (input.profile !== undefined) {
    if (input.profile !== null && !isProfileId(input.profile)) return { error: `profile: ${PROFILE_IDS.join(" | ")} | null` };
    change.profile = input.profile;
  }
  if (input.stage !== undefined) {
    if (input.stage !== null && !isStage(input.stage)) return { error: `stage: ${PROJECT_STAGES.join(" | ")} | null` };
    change.stage = input.stage;
  }
  if (input.versioning !== undefined) {
    if (input.versioning !== null && !isVersioning(input.versioning)) return { error: `versioning: ${VERSIONINGS.join(" | ")} | null` };
    change.versioning = input.versioning;
  }
  return change;
}
