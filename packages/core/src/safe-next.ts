const PROBE_ORIGIN = "https://same-origin.invalid";

/**
 * The path to go to after a sign-in, from an untrusted `next` parameter. Only a path on this same site passes:
 * `//other.site`, `/\other.site` and paths with tabs or line breaks, which browsers turn into another host, fall
 * back. The URL parser decides, so the check sees what the browser would load.
 */
export function safeNextPath(value: string | null | undefined, fallback = "/"): string {
  if (!value || !value.startsWith("/")) return fallback;
  try {
    const url = new URL(value, PROBE_ORIGIN);
    if (url.origin !== PROBE_ORIGIN) return fallback;
    return `${url.pathname}${url.search}${url.hash}`.slice(0, 500);
  } catch {
    return fallback;
  }
}
