import Link from "next/link";
import { NAV_FORWARD } from "@/src/components/public/PageTransition";
import { type Locale } from "@/src/features/navigation/copy";

const TEXT = {
  en: {
    section: "How I work",
    more: "More about me",
    href: "/about",
    principles: [
      { line: "Structure first.", note: "Domain, data model and boundaries before the first screen." },
      { line: "Ship small.", note: "Small, reviewable changes behind green checks." },
      { line: "Keep it running.", note: "Logs, tests and a clear way back when something breaks." },
    ],
  },
  de: {
    section: "Arbeitsweise",
    more: "Mehr über mich",
    href: "/de/about",
    principles: [
      { line: "Erst Struktur.", note: "Domäne, Datenmodell und Grenzen vor dem ersten Screen." },
      { line: "Klein ausliefern.", note: "Kleine, prüfbare Änderungen hinter grünen Checks." },
      { line: "Am Laufen halten.", note: "Logs, Tests und ein klarer Weg zurück, wenn etwas bricht." },
    ],
  },
} as const;

/**
 * Three principles in display type. While a line scrolls up, its words light up one by one, a
 * hairline draws under it and the note beside it appears (CSS scroll timelines). Without them, or
 * without motion, everything simply stands there. The words stay one sentence for screen readers.
 */
export function Principles({ number, locale = "en" }: { number: string; locale?: Locale }) {
  const text = TEXT[locale];
  return (
    <section aria-labelledby="principles-heading" className="site-section">
      <div className="site-container">
        <h2 id="principles-heading" className="mb-12 font-mono text-xs uppercase tracking-[0.16em] text-muted-foreground md:mb-16 md:text-sm">
          {number} <span className="mx-2 text-border">/</span> {text.section}
        </h2>
        <ol className="grid gap-12 md:gap-20">
          {text.principles.map((principle, index) => (
            <li key={principle.line} className="xs-principle grid gap-4 md:grid-cols-[minmax(0,1fr)_minmax(0,18rem)] md:items-end md:gap-10">
              <p className="font-serif text-[clamp(2.75rem,8.5vw,8.5rem)] leading-[0.95] tracking-[-0.035em]">
                {principle.line.split(" ").map((word, position) => (
                  <span key={position} className={`xs-word xs-word--${position + 1}`}>{word} </span>
                ))}
              </p>
              <p className="xs-principle__note font-mono text-xs uppercase leading-5 tracking-[0.1em] text-muted-foreground">
                <span className="text-signal">§ {String(index + 1).padStart(2, "0")}</span> {principle.note}
              </p>
              <i className="xs-principle__rule md:col-span-2" aria-hidden="true" />
            </li>
          ))}
        </ol>
        <Link
          href={text.href}
          transitionTypes={NAV_FORWARD}
          className="mt-14 inline-flex min-h-11 items-center gap-2 font-mono text-[13px] uppercase tracking-[0.08em] text-foreground/75 underline-offset-8 transition-colors hover:text-foreground hover:underline focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-ring md:mt-20"
        >
          {text.more} <span aria-hidden="true">→</span>
        </Link>
      </div>
    </section>
  );
}
