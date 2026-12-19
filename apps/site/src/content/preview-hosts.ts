/**
 * The hosts a live preview may embed: only deployments the owner runs. A content file, which an agent may have drafted,
 * must never be able to frame an arbitrary site into the portfolio. This list is the one place that decides it; the
 * preview check (`preview.ts`) and the site's Content-Security-Policy (`frame-src`) both read it.
 */
export const PREVIEW_HOSTS = {
  /** The host itself. */
  exact: ["viralsync.io", "dev.viralsync-marketing.pages.dev"],
  /** Every host below it: the platform's dev and production Workers, and the owner's subdomains. */
  below: ["uguroezdamar.workers.dev", "uguroezdamar.com", "viralsync.io"],
} as const;
