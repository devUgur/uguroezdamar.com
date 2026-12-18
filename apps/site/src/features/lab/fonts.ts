import localFont from "next/font/local";

// Candidates for R4 phase 0, loaded only by /lab. None of them is preloaded,
// so the public pages keep their own font budget. All are SIL OFL 1.1.

/** Fraunces with every axis: opsz 9–144, wght 100–900, SOFT 0–100, WONK 0–1. */
export const fraunces = localFont({
  src: "./fonts/fraunces-latin-full-normal.woff2",
  weight: "100 900",
  variable: "--font-lab-fraunces",
  display: "swap",
  preload: false,
  fallback: ["Georgia", "serif"],
});

/** Mona Sans: wght 200–900, wdth 75–125. */
export const monaSans = localFont({
  src: "./fonts/mona-sans-latin-standard-normal.woff2",
  weight: "200 900",
  variable: "--font-lab-mona",
  display: "swap",
  preload: false,
  fallback: ["Arial", "sans-serif"],
});

/** Bricolage Grotesque: opsz 12–96, wght 200–800, wdth 75–100. */
export const bricolage = localFont({
  src: "./fonts/bricolage-grotesque-latin-standard-normal.woff2",
  weight: "200 800",
  variable: "--font-lab-bricolage",
  display: "swap",
  preload: false,
  fallback: ["Arial", "sans-serif"],
});

/** Martian Mono: wght 100–800, wdth 75–112.5. */
export const martianMono = localFont({
  src: "./fonts/martian-mono-latin-standard-normal.woff2",
  weight: "100 800",
  variable: "--font-lab-martian",
  display: "swap",
  preload: false,
  fallback: ["ui-monospace", "monospace"],
});

export const geistMono = localFont({
  src: "./fonts/geist-mono-latin-wght-normal.woff2",
  weight: "100 900",
  variable: "--font-lab-geist-mono",
  display: "swap",
  preload: false,
  fallback: ["ui-monospace", "monospace"],
});

export const labFontVariables = [fraunces, monaSans, bricolage, martianMono, geistMono]
  .map((font) => font.variable)
  .join(" ");
