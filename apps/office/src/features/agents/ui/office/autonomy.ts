import { LEVEL } from "../../../../lib/permissions";
import type { AutonomyLevel } from "../../types";

/** The words for the levels, from the one place that has them (lib/permissions). */
export const LEVEL_LABEL: Record<AutonomyLevel, string> = { manual: LEVEL.manual.label, balanced: LEVEL.balanced.label, high: LEVEL.high.label, max: LEVEL.max.label };

export const LEVEL_HINT: Record<AutonomyLevel, string> = { manual: LEVEL.manual.hint, balanced: LEVEL.balanced.hint, high: LEVEL.high.hint, max: LEVEL.max.hint };
