import localFont from "next/font/local";

export const sansFont = localFont({
  src: [
    { path: "./fonts/inter-latin-400-normal.woff2", weight: "400", style: "normal" },
    { path: "./fonts/inter-latin-700-normal.woff2", weight: "700", style: "normal" },
  ],
  variable: "--font-inter",
  display: "swap",
  preload: true,
  fallback: ["Arial", "sans-serif"],
});

// One variable file covers every weight from 400 to 900, so font-medium and
// font-semibold render as drawn instead of snapping to 400 or 700. The fallback
// is a metric-adjusted Times New Roman, so swapping in Playfair does not move text.
export const displayFont = localFont({
  src: "./fonts/playfair-display-latin-wght-normal.woff2",
  weight: "400 900",
  style: "normal",
  variable: "--font-playfair",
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
