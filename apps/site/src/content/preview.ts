import "server-only";

/**
 * A live preview embeds a running deployment in the project's cover. Only hosts the owner runs may be embedded:
 * a content file, which an agent may have drafted, must never be able to frame an arbitrary site into the portfolio.
 * This list is the one place that decides it. A host on it still has to allow the portfolio in its own
 * `frame-ancestors`; until it does, `previewReachable` answers no and the cover image stays.
 */
export const PREVIEW_HOSTS = {
  /** The host itself. */
  exact: ["viralsync.io"],
  /** Every host below it: the platform's dev and production Workers, and the owner's subdomains. */
  below: ["uguroezdamar.workers.dev", "uguroezdamar.com", "viralsync.io"],
} as const;

export function isPreviewUrl(value: string): boolean {
  try {
    const url = new URL(value);
    if (url.protocol !== "https:" || url.username || url.port) return false;
    return PREVIEW_HOSTS.exact.some((host) => url.hostname === host) || PREVIEW_HOSTS.below.some((host) => url.hostname.endsWith(`.${host}`));
  } catch {
    return false;
  }
}

/** What a project says about itself, as far as the preview needs it. */
export interface PreviewSource {
  preview?: false | { url: string };
  links: { live?: string };
}

/**
 * The address a project's preview loads, or null. Nothing has to be configured: a project whose live link is on one
 * of the owner's hosts is shown live. `preview.url` names another address (a demo beside a production site),
 * `preview: false` keeps the cover image.
 */
export function previewUrl(project: PreviewSource): string | null {
  if (project.preview === false) return null;
  if (project.preview) return project.preview.url;
  return project.links.live && isPreviewUrl(project.links.live) ? project.links.live : null;
}

/** How long one answer about a deployment stands before the page asks again. */
const RECHECK_SECONDS = 3600;
const TIMEOUT_MS = 4000;

/** `frame-ancestors` with only 'none' or 'self' refuses every other site. */
function refusesFraming(headers: Headers): boolean {
  if (headers.has("x-frame-options")) return true;
  const ancestors = headers.get("content-security-policy")?.match(/frame-ancestors([^;]*)/i)?.[1]?.trim().split(/\s+/);
  return ancestors ? ancestors.every((source) => source === "'none'" || source === "'self'") : false;
}

/**
 * Whether the deployment answers and lets itself be framed. A frame cannot report a failed load to its page, so the
 * server asks first; when the deployment is gone, slow or refuses, the page shows the cover image instead.
 */
export async function previewReachable(url: string, request: typeof fetch = fetch): Promise<boolean> {
  if (!isPreviewUrl(url)) return false;
  try {
    const response = await request(url, {
      method: "GET",
      redirect: "manual",
      signal: AbortSignal.timeout(TIMEOUT_MS),
      next: { revalidate: RECHECK_SECONDS },
    } as RequestInit);
    return response.status === 200 && !refusesFraming(response.headers);
  } catch {
    return false;
  }
}
