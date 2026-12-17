import Link from "next/link";
import { type Locale } from "@/src/features/navigation/copy";
import { LocalTime } from "./LocalTime";

const TEXT = {
  en: {
    section: "Contact",
    lede: "A question about a project or a role in software work? Send a short message through the contact page.",
    cta: "Start a conversation",
    href: "/contact",
    based: "Based in",
    place: "Dortmund, Germany",
    time: "Local time",
    code: "Code",
  },
  de: {
    section: "Kontakt",
    lede: "Eine Frage zu einem Projekt oder einer Stelle in der Softwareentwicklung? Schreiben Sie über die Kontaktseite eine kurze Nachricht.",
    cta: "Lassen Sie uns sprechen",
    href: "/de/contact",
    based: "Standort",
    place: "Dortmund, Deutschland",
    time: "Ortszeit",
    code: "Code",
  },
} as const;

export function Contact({ number, locale = "en" }: { number: string; locale?: Locale }) {
  const text = TEXT[locale];
  return (
    <section id="contact" aria-labelledby="contact-heading" className="site-section pb-24 md:pb-32">
      <div className="reveal site-container">
        <p className="mb-6 font-mono text-xs uppercase tracking-[0.16em] text-muted-foreground md:text-sm">
          {number} <span className="mx-2 text-border">/</span> {text.section}
        </p>
        <p className="max-w-xl text-base leading-7 text-muted-foreground md:text-lg md:leading-8">{text.lede}</p>

        <h2 id="contact-heading" className="mt-8 md:mt-10">
          <Link
            href={text.href}
            className="contact-cta group text-[clamp(2.6rem,9vw,7.5rem)] leading-[1.02] tracking-[-0.04em] focus-visible:outline-2 focus-visible:outline-offset-8 focus-visible:outline-ring"
          >
            <span className="contact-cta__label">{text.cta}</span>
            <span aria-hidden="true" className="contact-cta__arrow ml-[0.25em] font-sans text-[0.6em]">→</span>
          </Link>
        </h2>

        <dl className="mt-12 grid grid-cols-1 border-t border-border font-mono text-xs uppercase tracking-[0.12em] sm:grid-cols-3 md:mt-16">
          <div className="border-b border-border py-4 sm:border-b-0 sm:pr-6">
            <dt className="text-muted-foreground">{text.based}</dt>
            <dd className="mt-2 text-foreground">{text.place}</dd>
          </div>
          <div className="border-b border-border py-4 sm:border-b-0 sm:border-l sm:px-6">
            <dt className="text-muted-foreground">{text.time}</dt>
            <dd className="mt-2 text-foreground"><LocalTime locale={locale} /></dd>
          </div>
          <div className="py-4 sm:border-l sm:pl-6">
            <dt className="text-muted-foreground">{text.code}</dt>
            <dd className="mt-2">
              <a href="https://github.com/devUgur" target="_blank" rel="noopener noreferrer" className="link-underline inline-flex items-center gap-2 text-foreground focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-ring">
                github.com/devUgur <span aria-hidden="true">↗</span>
              </a>
            </dd>
          </div>
        </dl>
      </div>
    </section>
  );
}

export default Contact;
