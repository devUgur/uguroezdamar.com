import type { NextConfig } from "next";
import { contentSecurityPolicy } from "./src/security/csp";

/** Only a production build sends the policy: the dev server evaluates code and opens a socket for hot reload. */
const securityHeaders =
	process.env.NODE_ENV === "production"
		? [{ key: "Content-Security-Policy", value: contentSecurityPolicy({ preview: process.env.VERCEL_ENV === "preview" }) }]
		: [];

const nextConfig: NextConfig = {
	reactStrictMode: true,
	experimental: { globalNotFound: true },
	// Workspace packages ship TypeScript source; the app compiles them (ADR 0017).
	transpilePackages: ["@ugur/core", "@ugur/server", "@ugur/ui"],
	serverExternalPackages: ["argon2"],
	async redirects() {
		return [
			// The former "work" section is the project catalog.
			{ source: "/work", destination: "/projects", permanent: true },
			{ source: "/work/:slug", destination: "/projects/:slug", permanent: true },
		];
	},
	async headers() {
		return [
			{
				source: "/:path*",
				headers: [
					{ key: "X-Frame-Options", value: "DENY" },
					{ key: "X-Content-Type-Options", value: "nosniff" },
					{ key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
					{ key: "Permissions-Policy", value: "camera=(), microphone=(), geolocation=()" },
					...securityHeaders,
				],
			},
		];
	},
};

export default nextConfig;
