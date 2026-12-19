import Link from "next/link";
import { NAV_FORWARD } from "@/src/components/public/PageTransition";
import { type Locale } from "@/src/features/navigation/copy";
import { LocalTime } from "./LocalTime";

const TEXT = {
  en: {
    section: "Contact",
    heading: "Got something that needs building?",
    cta: "Start a conversation",
    href: "/contact",
    based: "Based in",
    place: "Dortmund, Germany",
    time: "Local time",
    code: "Code",
  },
  de: {
    section: "Kontakt",
    heading: "Haben Sie etwas, das gebaut werden soll?",
    cta: "Lassen Sie uns sprechen",
    href: "/de/contact",
    based: "Standort",
    place: "Dortmund, Deutschland",
    time: "Ortszeit",
    code: "Code",
  },
} as const;

/**
 * The finale. As it scrolls in, the section fills with the accent and the question grows to full
 * size; the link to the contact page sits under it. Without scroll timelines it simply is the accent
 * surface. Ends flush with the footer below.
 */
export function Contact({ number, locale = "en" }: { number: string; locale?: Locale }) {
  const text = TEXT[locale];
  return (
    <section id="contact" aria-labelledby="contact-heading" className="xs-finale flex min-h-[100svh] flex-col justify-end pb-12 pt-24 md:pb-16">
      <div className="site-container">
        <p className="mb-8 font-mono text-xs uppercase tracking-[0.16em] opacity-70 md:text-sm">
          {number} <span className="mx-2 opacity-50">/</span> {text.section}
        </p>
        <h2 id="contact-heading" className="xs-finale__heading max-w-[14ch] font-serif text-[clamp(3rem,10vw,10rem)] leading-[0.95] tracking-[-0.04em]">
          {text.heading}
        </h2>

        <Link
          href={text.href}
          transitionTypes={NAV_FORWARD}
          className="contact-cta group mt-10 inline-flex items-baseline font-mono text-sm uppercase tracking-[0.12em] focus-visible:outline-2 focus-visible:outline-offset-8 focus-visible:outline-current md:mt-14 md:text-base"
        >
          <span className="contact-cta__label">{text.cta}</span>
          <span aria-hidden="true" className="contact-cta__arrow ml-3">→</span>
        </Link>

        <dl className="mt-16 grid grid-cols-1 border-t border-current/25 font-mono text-xs uppercase tracking-[0.12em] sm:grid-cols-3 md:mt-24">
          <div className="border-b border-current/25 py-4 sm:border-b-0 sm:pr-6">
            <dt className="opacity-70">{text.based}</dt>
            <dd className="mt-2">{text.place}</dd>
          </div>
          <div className="border-b border-current/25 py-4 sm:border-b-0 sm:border-l sm:px-6">
            <dt className="opacity-70">{text.time}</dt>
            <dd className="mt-2"><LocalTime locale={locale} /></dd>
          </div>
          <div className="py-4 sm:border-l sm:pl-6">
            <dt className="opacity-70">{text.code}</dt>
            <dd className="mt-2">
              <a href="https://github.com/devUgur" target="_blank" rel="noopener noreferrer" className="link-underline inline-flex items-center gap-2 focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-current">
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
