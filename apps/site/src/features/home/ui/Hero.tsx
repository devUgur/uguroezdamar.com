import Link from "next/link";
import { type Locale } from "@/src/features/navigation";
import { BlueprintLens } from "./BlueprintLens";
import { KineticName } from "./KineticName";

const TEXT = {
  en: {
    eyebrow: "Full-Stack Engineer",
    heading: "Ugur Özdamar, Full-Stack Engineer",
    layers: ["Interface", "Components", "API & Data", "Delivery"],
    claim: "I build the whole thing — from the pixel to the server.",
    projects: "View projects",
    contact: "Get in touch",
    cue: "Scroll to cut it open ↓",
    toggle: "Blueprint",
  },
  de: {
    eyebrow: "Full-Stack Engineer",
    heading: "Ugur Özdamar, Full-Stack Engineer",
    layers: ["Oberfläche", "Komponenten", "API & Daten", "Auslieferung"],
    claim: "Ich baue das Ganze – vom Pixel bis zum Server.",
    projects: "Projekte ansehen",
    contact: "Kontakt aufnehmen",
    cue: "Scrollen und aufschneiden ↓",
    toggle: "Blaupause",
  },
} as const;

/**
 * The name, cut open. A hairline runs through it once, the two halves part, and between them the
 * layers of a product show. With a mouse, a lens shows the construction drawing under the name.
 * Readers get the plain heading; the halves and the drawing are decoration.
 */
export function Hero({ locale = "en" }: { locale?: Locale }) {
  const text = TEXT[locale];
  const base = locale === "de" ? "/de" : "";

  return (
    <BlueprintLens cue={text.cue} toggle={text.toggle} className="xs-root xs-intro relative flex min-h-[calc(100svh-5rem)] flex-col justify-center overflow-x-clip">
      <KineticName />
      <div className="xs-grid" data-lens-layer aria-hidden="true"><div className="site-container xs-grid__columns" /></div>
      <div className="site-container">
        <p className="xs-fade xs-fade--1 mb-6 font-mono text-xs uppercase tracking-[0.16em] text-muted-foreground sm:text-sm">
          {text.eyebrow} <span className="mx-2 text-border">/</span> Dortmund
        </p>

        <h1 className="sr-only">{text.heading}</h1>
        <div className="xs-name text-[clamp(3.25rem,12.5vw,12.5rem)] leading-[0.95] tracking-[-0.045em]" aria-hidden="true">
          <div className="xs-name__half xs-name__half--top font-serif">
            <span className="xs-name__text">Ugur Özdamar</span>
          </div>
          <div className="xs-name__half xs-name__half--bottom font-serif">
            <span className="xs-name__text">Ugur Özdamar</span>
          </div>
          <div className="xs-name__drawing font-serif" data-lens-layer>
            <span className="xs-name__text">Ugur Özdamar</span>
            <i className="xs-guide xs-guide--cap"><b>cap height</b></i>
            <i className="xs-guide xs-guide--x"><b>x-height</b></i>
            <i className="xs-guide xs-guide--base"><b>baseline</b></i>
          </div>
          <div className="xs-name__seam">
            <span className="xs-name__cut" />
            <ol className="xs-name__layers font-mono">
              {text.layers.map((layer, index) => (
                <li key={layer}>
                  <span className="hidden text-muted-foreground sm:inline">{String(index + 1).padStart(2, "0")} </span>{layer}
                </li>
              ))}
            </ol>
          </div>
        </div>

        <div className="xs-fade xs-fade--2 mt-10 flex flex-col gap-8 md:flex-row md:items-end md:justify-between">
          <p className="max-w-xl font-serif text-[clamp(1.5rem,3vw,2.25rem)] leading-tight tracking-tight">{text.claim}</p>
          <div className="flex flex-wrap items-center gap-x-8 gap-y-3 font-mono text-[13px] uppercase tracking-[0.08em]">
            <Link
              href={`${base}/projects`}
              className="inline-flex min-h-11 items-center gap-3 rounded-sm border border-foreground/80 px-5 text-foreground transition-colors hover:bg-foreground hover:text-background focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-ring"
            >
              {text.projects}
            </Link>
            <Link
              href={`${base}/contact`}
              className="inline-flex min-h-11 items-center gap-2 text-foreground/75 underline-offset-8 transition-colors hover:text-foreground hover:underline focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-ring"
            >
              {text.contact} <span aria-hidden="true">→</span>
            </Link>
          </div>
        </div>
      </div>
    </BlueprintLens>
  );
}

export default Hero;
