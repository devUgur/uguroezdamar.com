import { PREVIEW_HOSTS } from "../content/preview-hosts";

/**
 * Vercel's toolbar on preview deployments (comments, feedback): the sources Vercel documents for it. Production has no
 * toolbar and allows none of them.
 */
const VERCEL_TOOLBAR = {
  script: ["https://vercel.live"],
  connect: ["https://vercel.live", "wss://ws-us3.pusher.com"],
  img: ["https://vercel.live", "https://vercel.com"],
  frame: ["https://vercel.live"],
  style: ["https://vercel.live"],
  font: ["https://vercel.live", "https://assets.vercel.com"],
};

/**
 * The site's Content-Security-Policy. Everything comes from the site itself; the only foreign content are the live
 * previews of the owner's deployments in frames. Scripts keep 'unsafe-inline': Next.js and the theme switch write
 * inline scripts, and nonces would render every page per request instead of statically. What the policy still forbids
 * is what matters for a static portfolio: scripts, styles, fonts and requests from other hosts, plugins, a foreign
 * <base>, forms that post elsewhere, and being framed.
 */
export function contentSecurityPolicy({ preview = false }: { preview?: boolean } = {}): string {
  const toolbar = (kind: keyof typeof VERCEL_TOOLBAR) => (preview ? VERCEL_TOOLBAR[kind] : []);
  const frames = [...PREVIEW_HOSTS.exact.map((host) => `https://${host}`), ...PREVIEW_HOSTS.below.map((host) => `https://*.${host}`)];
  const directives: [string, string[]][] = [
    ["default-src", ["'self'"]],
    ["script-src", ["'self'", "'unsafe-inline'", ...toolbar("script")]],
    ["style-src", ["'self'", "'unsafe-inline'", ...toolbar("style")]],
    ["img-src", ["'self'", "data:", "blob:", ...toolbar("img")]],
    ["font-src", ["'self'", ...toolbar("font")]],
    ["connect-src", ["'self'", ...toolbar("connect")]],
    ["frame-src", [...frames, ...toolbar("frame")]],
    ["frame-ancestors", ["'none'"]],
    ["object-src", ["'none'"]],
    ["base-uri", ["'self'"]],
    ["form-action", ["'self'"]],
    ["upgrade-insecure-requests", []],
  ];
  return directives.map(([name, sources]) => [name, ...sources].join(" ")).join("; ");
}
