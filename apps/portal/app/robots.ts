import type { MetadataRoute } from "next";

/** The admin portal is not for search engines (audit 16.12.2026, section 8). */
export default function robots(): MetadataRoute.Robots {
  return { rules: { userAgent: "*", disallow: "/" } };
}
