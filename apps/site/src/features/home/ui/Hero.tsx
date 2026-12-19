import Link from "next/link";
import { NAV_FORWARD } from "@/src/components/public/PageTransition";
import { type Locale } from "@/src/features/navigation";
import { BlueprintLens } from "./BlueprintLens";
import { KineticName } from "./KineticName";

const TEXT = {
  en: {
    eyebrow: "Full-Stack Engineer",
    heading: "Ugur Özdamar, Full-Stack Engineer",
    claim: "I build the whole thing — from the pixel to the server.",
    projects: "View projects",
    contact: "Get in touch",
    cue: "Look closer with the cursor",
    toggle: "Blueprint",
  },
  de: {
    eyebrow: "Full-Stack Engineer",
    heading: "Ugur Özdamar, Full-Stack Engineer",
    claim: "Ich baue das Ganze – vom Pixel bis zum Server.",
    projects: "Projekte ansehen",
    contact: "Kontakt aufnehmen",
    cue: "Mit dem Cursor genauer hinsehen",
    toggle: "Blaupause",
  },
} as const;

const COLUMNS = Array.from({ length: 12 }, (_, index) => String(index + 1).padStart(2, "0"));

/**
 * The name is drawn before it is built: construction lines and an outline come first, then a render
 * head prints the finished name over them. Afterwards the drawing stays underneath: a lens (or the
 * Blueprint switch) shows it again, together with the real components of this page and their sizes.
 * Readers get the plain heading; the drawing, the guides and the labels are decoration.
 */
export function Hero({ locale = "en" }: { locale?: Locale }) {
  const text = TEXT[locale];
  const base = locale === "de" ? "/de" : "";

  return (
    <BlueprintLens
      cue={text.cue}
      toggle={text.toggle}
      spec="<Hero>"
      className="xs-root xs-intro xs-spec--inset relative flex min-h-[calc(100svh-5rem)] flex-col justify-center overflow-x-clip"
    >
      <KineticName />
      <div className="xs-grid" data-lens-layer aria-hidden="true">
        <div className="site-container xs-grid__columns">
          {COLUMNS.map((column) => <span key={column}>{column}</span>)}
        </div>
      </div>
      <div className="site-container relative">
        <p data-spec="p.eyebrow" className="xs-fade xs-fade--1 mb-6 w-fit font-mono text-xs uppercase tracking-[0.16em] text-muted-foreground sm:text-sm">
          {text.eyebrow} <span className="mx-2 text-border">/</span> Dortmund
        </p>

        <h1 className="sr-only">{text.heading}</h1>
        <div data-spec="h1 · Fraunces" className="xs-name font-serif text-[clamp(3rem,15.5vw,6.5rem)] md:text-[clamp(3rem,11.5vw,11.5rem)] leading-[0.95] tracking-[-0.04em]" aria-hidden="true">
          <span className="xs-name__text xs-name__solid">Ugur Özdamar</span>
          <span className="xs-name__drawing" data-lens-layer>
            <span className="xs-name__text">Ugur Özdamar</span>
            <i className="xs-guide xs-guide--cap"><b>cap height · 0.70 em</b></i>
            <i className="xs-guide xs-guide--x"><b>x-height · 0.44 em</b></i>
            <i className="xs-guide xs-guide--base"><b>baseline</b></i>
            <i className="xs-dim xs-dim--width"><b data-measure="width" /></i>
            <i className="xs-dim xs-dim--size"><b data-measure="font" /></i>
          </span>
          <i className="xs-name__head" />
        </div>

        <div className="xs-fade xs-fade--2 mt-16 flex md:mt-20 flex-col gap-8 md:flex-row md:items-end md:justify-between">
          <p data-spec="p.claim" className="max-w-xl font-serif text-[clamp(1.5rem,3vw,2.25rem)] leading-tight tracking-tight">{text.claim}</p>
          <div data-spec="nav · Link × 2" className="flex flex-wrap items-center gap-x-8 gap-y-3 font-mono text-[13px] uppercase tracking-[0.08em]">
            <Link
              href={`${base}/projects`}
              transitionTypes={NAV_FORWARD}
              className="inline-flex min-h-11 items-center gap-3 rounded-sm border border-foreground/80 px-5 text-foreground transition-colors hover:bg-foreground hover:text-background focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-ring"
            >
              {text.projects}
            </Link>
            <Link
              href={`${base}/contact`}
              transitionTypes={NAV_FORWARD}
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
