import Link from "next/link";
import { type Locale } from "@/src/features/navigation";
import { DecodeLine } from "./DecodeLine";

/** The role rolls through these once and stops on the last one. */
const ROLES = ["Frontend", "Backend", "DevOps", "Full-Stack"] as const;
const STACK = "TypeScript · React · Angular · Laravel · PostgreSQL · Cloudflare";

const TEXT = {
  en: { hello: "Hello, I'm", role: "Full-Stack Engineer", projects: "View projects", contact: "Get in touch", scroll: "Scroll to explore" },
  de: { hello: "Hallo, ich bin", role: "Full-Stack Engineer", projects: "Projekte ansehen", contact: "Kontakt aufnehmen", scroll: "Weiter scrollen" },
} as const;

export function Hero({ locale = "en" }: { locale?: Locale }) {
  const text = TEXT[locale];
  const german = locale === "de";

  return (
    <section className="hero-surface site-container flex min-h-[calc(100svh-5rem)] flex-col">
      <div className="flex flex-1 flex-col justify-center py-14 md:py-16">
        <p className="hero-enter hero-enter--1 mb-3 font-mono text-xs uppercase tracking-[0.16em] text-muted-foreground sm:text-sm">
          {text.hello}
        </p>

        <h1 className="text-[clamp(4.25rem,19vw,14rem)] leading-[0.92] tracking-[-0.045em]">
          <span className="hero-title-line block cursor-default">
            <span className="hero-title-line__inner block">Ugur</span>
          </span>
          <span className="hero-title-line block cursor-default md:ml-[0.9em]">
            <span className="hero-title-line__inner block">Özdamar</span>
          </span>
        </h1>

        <div className="mt-8 grid gap-6 md:mt-10 md:ml-[calc(0.9*clamp(4.25rem,19vw,14rem))] md:max-w-3xl">
          <p className="hero-enter hero-enter--2 font-serif text-[clamp(1.75rem,4.5vw,3.25rem)] leading-tight tracking-tight">
            <span className="sr-only">{text.role}</span>
            <span aria-hidden="true">
              <span className="role-roll">
                {ROLES.map((role) => (
                  <span key={role} className="role-roll__word">{role}</span>
                ))}
              </span>{" "}
              Engineer
            </span>
          </p>

          <p className="hero-enter hero-enter--3 font-mono text-xs leading-6 text-muted-foreground sm:text-sm">
            <span className="sr-only">{STACK}</span>
            <span aria-hidden="true">
              <span className="text-muted-foreground/60">// </span>
              <DecodeLine text={STACK} />
              <span className="hero-caret ml-1 inline-block h-[1.1em] w-[0.5em] translate-y-[0.2em] bg-foreground/60" />
            </span>
          </p>

          <div className="hero-enter hero-enter--4 flex flex-wrap items-center gap-x-8 gap-y-3 font-mono text-[13px] uppercase tracking-[0.08em]">
            <Link
              href={german ? "/de/projects" : "/projects"}
              className="inline-flex min-h-11 items-center gap-3 rounded-sm border border-foreground/80 px-5 text-foreground transition-colors hover:bg-foreground hover:text-background focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-ring"
            >
              {text.projects}
            </Link>
            <Link
              href={german ? "/de/contact" : "/contact"}
              className="inline-flex min-h-11 items-center gap-2 text-foreground/75 underline-offset-8 transition-colors hover:text-foreground hover:underline focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-ring"
            >
              {text.contact} <span aria-hidden="true">→</span>
            </Link>
          </div>
        </div>
      </div>

      <div
        aria-hidden="true"
        className="hidden items-center gap-4 pb-10 font-mono text-[11px] uppercase tracking-widest text-muted-foreground [@media(min-height:700px)]:flex"
      >
        <span>{text.scroll}</span>
        <span className="relative block h-px w-12 overflow-hidden bg-border">
          <span className="scroll-cue absolute inset-0 bg-foreground" />
        </span>
      </div>
    </section>
  );
}

export default Hero;
