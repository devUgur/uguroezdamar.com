/** How somebody likes to see the office. It stays in this browser; nothing of it belongs to the work. */
export interface StagePrefs {
  mode: "3d" | "2d";
  labels: "all" | "work" | "none";
  quality: "auto" | "high" | "low";
  inspectorOpen: boolean;
  /** Width of the inspector in pixels. */
  inspectorWidth: number;
}

export const DEFAULT_PREFS: StagePrefs = { mode: "3d", labels: "all", quality: "auto", inspectorOpen: true, inspectorWidth: 384 };

function oneOf<T extends string>(value: unknown, options: readonly T[], fallback: T): T {
  return options.find((option) => option === value) ?? fallback;
}

/** Whatever is stored, the result is valid: an older version or a hand-edited value falls back field by field. */
export function parsePrefs(stored: string | null): StagePrefs {
  let value: Partial<Record<keyof StagePrefs, unknown>> = {};
  try {
    const parsed: unknown = JSON.parse(stored ?? "{}");
    if (parsed && typeof parsed === "object") value = parsed;
  } catch {
    /* not JSON: the defaults */
  }
  return {
    mode: oneOf(value.mode, ["3d", "2d"], DEFAULT_PREFS.mode),
    labels: oneOf(value.labels, ["all", "work", "none"], DEFAULT_PREFS.labels),
    quality: oneOf(value.quality, ["auto", "high", "low"], DEFAULT_PREFS.quality),
    inspectorOpen: typeof value.inspectorOpen === "boolean" ? value.inspectorOpen : DEFAULT_PREFS.inspectorOpen,
    inspectorWidth: typeof value.inspectorWidth === "number" && value.inspectorWidth >= 300 && value.inspectorWidth <= 1200 ? Math.round(value.inspectorWidth) : DEFAULT_PREFS.inspectorWidth,
  };
}
