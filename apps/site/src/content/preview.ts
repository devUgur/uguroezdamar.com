import "server-only";

/**
 * A live preview embeds a running deployment in the project's cover. Only hosts the owner runs may be embedded:
 * a content file, which an agent may have drafted, must never be able to frame an arbitrary site into the portfolio.
 * This list is the one place that decides it. A host on it still has to allow the portfolio in its own
 * `frame-ancestors`; until it does, `previewReachable` answers no and the cover image stays.
 */
export const PREVIEW_HOSTS = {
  /** The host itself. */
  exact: ["viralsync.io", "dev.viralsync-marketing.pages.dev"],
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
  preview?: false | { url?: string; devUrl?: string };
  links: { live?: string };
}

/** Production is the public site; a Vercel preview and a local server are development. */
export type PortfolioStage = "production" | "development";

export function portfolioStage(env: NodeJS.ProcessEnv = process.env): PortfolioStage {
  if (env.NODE_ENV !== "production") return "development";
  return env.VERCEL_ENV && env.VERCEL_ENV !== "production" ? "development" : "production";
}

/**
 * The address a project's preview loads, or null. Nothing has to be configured: a project whose live link is on one
 * of the owner's hosts is shown live. `preview.url` names another address, `preview.devUrl` the project's own dev
 * deployment, which the portfolio shows while it runs in development itself, and `preview: false` keeps the cover
 * image.
 */
export function previewUrl(project: PreviewSource, stage: PortfolioStage = portfolioStage()): string | null {
  if (project.preview === false) return null;
  const live = project.links.live && isPreviewUrl(project.links.live) ? project.links.live : null;
  const production = project.preview?.url ?? live;
  return stage === "development" ? (project.preview?.devUrl ?? production) : production;
}

/** How long one answer about a deployment stands before the page asks again. */
const RECHECK_SECONDS = 3600;
const TIMEOUT_MS = 4000;

/** The origin this build is served at: the deployment on a Vercel preview, the public address in production. */
export function portfolioOrigin(env: NodeJS.ProcessEnv = process.env): string {
  if (env.VERCEL_ENV === "preview" && env.VERCEL_URL) return `https://${env.VERCEL_URL}`;
  if (env.NODE_ENV !== "production") return "http://localhost:3100";
  return env.NEXT_PUBLIC_SITE_URL ?? "https://uguroezdamar.com";
}

/** One `frame-ancestors` source against an origin: `https:`, `https://host`, `https://*.host`, `host:port`. */
function sourceMatches(source: string, origin: URL): boolean {
  if (source === "*") return true;
  if (/^[a-z][a-z0-9+.-]*:$/i.test(source)) return source.toLowerCase() === origin.protocol;
  const parts = source.match(/^(?:([a-z][a-z0-9+.-]*):\/\/)?(\*\.)?([a-z0-9.-]+)(?::(\d+|\*))?(?:\/.*)?$/i);
  if (!parts) return false;
  const [, scheme, wildcard, host = "", port] = parts;
  if (scheme && `${scheme.toLowerCase()}:` !== origin.protocol) return false;
  if (port !== "*" && (port ?? "") !== origin.port) return false;
  return wildcard ? origin.hostname.endsWith(`.${host.toLowerCase()}`) : origin.hostname === host.toLowerCase();
}

/**
 * Whether these response headers let `origin` frame the page. `X-Frame-Options` cannot name another origin, so its
 * presence refuses; `'self'` and `'none'` never mean the portfolio.
 */
export function framingAllowed(headers: Headers, origin: string): boolean {
  if (headers.has("x-frame-options")) return false;
  const ancestors = headers.get("content-security-policy")?.match(/(?:^|;)\s*frame-ancestors([^;]*)/i)?.[1]?.trim();
  if (ancestors === undefined) return true;
  const target = new URL(origin);
  return ancestors.split(/\s+/).some((source) => sourceMatches(source, target));
}

/**
 * Whether the deployment answers and lets this portfolio frame it. A frame cannot report a failed load to its page, so the
 * server asks first; when the deployment is gone, slow or refuses, the page shows the cover image instead.
 */
export async function previewReachable(url: string, request: typeof fetch = fetch, origin: string = portfolioOrigin()): Promise<boolean> {
  if (!isPreviewUrl(url)) return false;
  try {
    const response = await request(url, {
      method: "GET",
      redirect: "manual",
      signal: AbortSignal.timeout(TIMEOUT_MS),
      next: { revalidate: RECHECK_SECONDS },
    } as RequestInit);
    return response.status === 200 && framingAllowed(response.headers, origin);
  } catch {
    return false;
  }
}
