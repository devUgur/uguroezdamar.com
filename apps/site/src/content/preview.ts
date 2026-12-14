import "server-only";

/**
 * A live preview embeds a running deployment in the project's cover. Only hosts the owner runs may be embedded:
 * a content file, which an agent may have drafted, must never be able to frame an arbitrary site into the portfolio.
 */
const PREVIEW_HOST_SUFFIXES = [".uguroezdamar.workers.dev", ".uguroezdamar.com"] as const;

export function isPreviewUrl(value: string): boolean {
  try {
    const url = new URL(value);
    return url.protocol === "https:" && !url.username && !url.port && PREVIEW_HOST_SUFFIXES.some((suffix) => url.hostname.endsWith(suffix));
  } catch {
    return false;
  }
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
