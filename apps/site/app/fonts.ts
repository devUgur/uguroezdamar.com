import localFont from "next/font/local";

// Mona Sans, cut to wght 400–700 and the site's glyphs (ADR 0084). One variable file
// replaces Inter's two static weights.
export const sansFont = localFont({
  src: "./fonts/mona-sans-latin-text.woff2",
  weight: "400 700",
  style: "normal",
  variable: "--font-text",
  display: "swap",
  preload: true,
  adjustFontFallback: "Arial",
  fallback: ["Arial", "sans-serif"],
});

// Fraunces with wght 300–900 and the SOFT and WONK axes, optical size fixed at 96
// (ADR 0084). The fallback is a metric-adjusted Times New Roman, so swapping in
// Fraunces does not move text.
export const displayFont = localFont({
  src: "./fonts/fraunces-latin-site.woff2",
  weight: "300 900",
  style: "normal",
  variable: "--font-display",
  display: "swap",
  preload: true,
  adjustFontFallback: "Times New Roman",
  fallback: ["Georgia", "serif"],
});

export const monoFont = localFont({
  src: "./fonts/jetbrains-mono-latin-400-normal.woff2",
  variable: "--font-jetbrains-mono",
  weight: "400",
  style: "normal",
  display: "swap",
  preload: true,
  fallback: ["ui-monospace", "monospace"],
});
