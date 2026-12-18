// Tailwind only sees whole class names, so every variant spells its classes out.

export type TypeVariantId = "current" | "a" | "b" | "c";
export type AccentId = "none" | "vermilion" | "ultramarine";

export interface TypeVariant {
  id: TypeVariantId;
  label: string;
  fonts: string;
  character: string;
  display: string;
  text: string;
  mono: string;
  /** How the name moves when the pointer rests on it; empty when the face has no axis worth showing. */
  kinetic: string;
  kineticNote: string | null;
}

export const TYPE_VARIANTS: TypeVariant[] = [
  {
    id: "current",
    label: "Heute",
    fonts: "Playfair Display · Inter · JetBrains Mono",
    character: "Der freigegebene Stand, zum Vergleich.",
    display: "font-serif",
    text: "font-sans",
    mono: "font-mono",
    kinetic: "",
    kineticNote: null,
  },
  {
    id: "a",
    label: "A · Editorial mit Kante",
    fonts: "Fraunces · Mona Sans · JetBrains Mono",
    character: "Serif mit Eigenheiten; die Achsen SOFT und WONK machen den Namen beweglich.",
    display:
      "font-(family-name:--font-lab-fraunces) [font-variation-settings:'opsz'_144,'SOFT'_0,'WONK'_0]",
    text: "font-(family-name:--font-lab-mona)",
    mono: "font-mono",
    kinetic:
      "transition-[font-variation-settings,font-weight] duration-700 ease-out group-hover/name:font-[300] group-hover/name:[font-variation-settings:'opsz'_144,'SOFT'_100,'WONK'_1] motion-reduce:transition-none",
    kineticNote: "Zeiger auf den Namen: Stärke, SOFT und WONK wandern.",
  },
  {
    id: "b",
    label: "B · Kontinuität",
    fonts: "Playfair Display · Mona Sans · Geist Mono",
    character: "Kleinster Eingriff: Display bleibt, Text und Mono werden eigenständiger.",
    display: "font-serif",
    text: "font-(family-name:--font-lab-mona)",
    mono: "font-(family-name:--font-lab-geist-mono)",
    kinetic:
      "transition-[font-weight] duration-700 ease-out group-hover/name:font-[900] motion-reduce:transition-none",
    kineticNote: "Zeiger auf den Namen: Stärke 400 → 900.",
  },
  {
    id: "c",
    label: "C · Technisch-grotesk",
    fonts: "Bricolage Grotesque · Inter · Martian Mono",
    character: "Weg vom Serif: Studio- und Engineering-Look mit Breitenachse.",
    display:
      "font-(family-name:--font-lab-bricolage) font-[700] [font-variation-settings:'opsz'_96,'wdth'_100]",
    text: "font-sans",
    mono: "font-(family-name:--font-lab-martian) [font-variation-settings:'wdth'_87.5]",
    kinetic:
      "transition-[font-variation-settings,font-weight] duration-700 ease-out group-hover/name:font-[300] group-hover/name:[font-variation-settings:'opsz'_96,'wdth'_75] motion-reduce:transition-none",
    kineticNote: "Zeiger auf den Namen: Breite 100 → 75, Stärke 700 → 300.",
  },
];

export interface Accent {
  id: AccentId;
  label: string;
  /** Sets --lab-accent, one class per theme panel. */
  scope: { light: string; dark: string };
  /** Text colour that reads on a full accent surface, per theme panel. */
  onAccent: { light: string; dark: string };
}

export const ACCENTS: Accent[] = [
  {
    id: "none",
    label: "Ohne Akzent",
    scope: { light: "[--lab-accent:hsl(var(--foreground))]", dark: "[--lab-accent:hsl(var(--foreground))]" },
    onAccent: { light: "text-background", dark: "text-background" },
  },
  {
    id: "vermilion",
    label: "Signal-Zinnober",
    scope: { light: "[--lab-accent:oklch(0.6_0.21_33)]", dark: "[--lab-accent:oklch(0.7_0.19_35)]" },
    onAccent: { light: "text-[#121212]", dark: "text-[#121212]" },
  },
  {
    id: "ultramarine",
    label: "Ultramarin",
    scope: { light: "[--lab-accent:oklch(0.47_0.22_267)]", dark: "[--lab-accent:oklch(0.7_0.15_267)]" },
    onAccent: { light: "text-[#F4F1EB]", dark: "text-[#121212]" },
  },
];

/**
 * The site switches theme on <html>, so a panel cannot opt out of dark by class alone.
 * These restate the light and dark tokens from globals.css for the two side-by-side panels.
 */
export const THEME_PANEL = {
  light:
    "[--background:40_29%_94%] [--surface:38_18%_90%] [--foreground:0_0%_7%] [--muted-foreground:36_3%_41%] [--border:35_15%_82%] [color-scheme:light]",
  dark: "dark [--background:0_0%_7%] [--surface:0_0%_10%] [--foreground:0_0%_95%] [--muted-foreground:0_0%_63%] [--border:0_0%_20%] [color-scheme:dark]",
} as const;

export function pickVariant(id: string | undefined): TypeVariant {
  return TYPE_VARIANTS.find((variant) => variant.id === id) ?? TYPE_VARIANTS[1]!;
}

export function pickAccent(id: string | undefined): Accent {
  return ACCENTS.find((accent) => accent.id === id) ?? ACCENTS[1]!;
}
