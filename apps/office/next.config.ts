import type { NextConfig } from "next";

/** The office app (ADR 0039): Next.js on Cloudflare Workers via OpenNext. It reads no database; data comes from apps/api. */
const nextConfig: NextConfig = {
  reactStrictMode: true,
  // Workspace packages ship TypeScript source; the app compiles them (ADR 0017).
  transpilePackages: ["@ugur/core", "@ugur/ui"],
  experimental: {
    // Visited office pages stay in the client cache for 30 s: going back and forth between room and chats does not
    // wait for the Worker again. Live data refreshes on its own (WebSocket, board refresh).
    staleTimes: { dynamic: 30 },
  },
  async headers() {
    return [
      {
        // Never framed by another site; the microphone only for the office itself (voice input). Audit 16.12.2026, section 8.
        source: "/:path*",
        headers: [
          { key: "Strict-Transport-Security", value: "max-age=63072000" },
          { key: "X-Frame-Options", value: "DENY" },
          { key: "Content-Security-Policy", value: "frame-ancestors 'none'" },
          { key: "X-Content-Type-Options", value: "nosniff" },
          { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
          { key: "Permissions-Policy", value: "camera=(), microphone=(self), geolocation=()" },
          { key: "X-Robots-Tag", value: "noindex, nofollow" },
        ],
      },
    ];
  },
};

export default nextConfig;
