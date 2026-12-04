import { cn } from "@ugur/core";

/**
 * How an environment stands, the same everywhere the office shows one (ADR 0063, E2): the project page, the project
 * card and the ticket. States as the agent API names them.
 */
export type EnvironmentState = "pending" | "active" | "failed" | "inactive";

const TONE: Record<EnvironmentState, string> = { active: "bg-room-qa", failed: "bg-destructive", pending: "bg-chart-4", inactive: "bg-muted-foreground/40" };
const LABEL: Record<EnvironmentState, string> = { active: "läuft", failed: "fehlgeschlagen", pending: "wird ausgeliefert", inactive: "abgebaut" };

/**
 * A preview lives as long as its pull request is open (ADR 0063); Cloudflare itself sets no time limit. One this long
 * without a new deployment is marked as left standing.
 */
export const PREVIEW_STALE_DAYS = 14;

export const STAGE_LABEL: Record<string, string> = { production: "Produktion", dev: "Dev", preview: "Vorschau" };

export const environmentLabel = (state: string | null | undefined) => (state ? (LABEL[state as EnvironmentState] ?? state) : "noch nicht ausgeliefert");

/** A dot in the color of the environment's state; grey while nothing was deployed. */
export function EnvironmentDot({ state, className }: { state: string | null | undefined; className?: string }) {
  const label = environmentLabel(state);
  return <span role="img" aria-label={label} title={label} className={cn("size-2 shrink-0 rounded-full", (state && TONE[state as EnvironmentState]) || "bg-muted-foreground/30", className)} />;
}

/** The host of an address, short enough for a cell; the whole address stays in the link. */
export function hostOf(url: string): string {
  try {
    const parsed = new URL(url);
    return `${parsed.host}${parsed.pathname === "/" ? "" : parsed.pathname}`;
  } catch {
    return url;
  }
}
