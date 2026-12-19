import Link from "next/link";
import { NAV_LATERAL } from "@/src/components/public/PageTransition";
import { SiteLogo } from "./SiteLogo";
import { copy, type Locale } from "../copy";

const TEXT = {
  en: { site: "Site", projects: "Projects", about: "About", education: "Education", writing: "Writing", elsewhere: "Elsewhere", legal: "Legal", top: "Back to top", place: "Dortmund, Germany" },
  de: { site: "Seite", projects: "Projekte", about: "Über mich", education: "Ausbildung", writing: "Artikel", elsewhere: "Kontakt", legal: "Rechtliches", top: "Nach oben", place: "Dortmund, Deutschland" },
} as const;

const linkClass = "footer-link inline-flex min-h-11 items-center gap-1 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring";

/**
 * The end of every page: three short link columns, then the name set across the full width in the display face,
 * cut through by the accent hairline. The large name is decoration; the copyright line names the owner for readers.
 */
export function SiteFooter({ locale = "en" }: { locale?: Locale }) {
  const nav = copy[locale];
  const text = TEXT[locale];
  const base = locale === "de" ? "/de" : "";
  const columns = [
    {
      title: text.site,
      links: [
        { href: `${base}/projects`, label: text.projects },
        { href: `${base}/about`, label: text.about },
        { href: `${base}/education`, label: text.education },
        { href: `${base}/blog`, label: text.writing },
      ],
    },
    {
      title: text.elsewhere,
      links: [
        { href: `${base}/contact`, label: nav.contact },
        { href: "https://github.com/devUgur", label: "GitHub", external: true },
      ],
    },
    {
      title: text.legal,
      links: [
        { href: `${base}/imprint`, label: nav.imprint },
        { href: `${base}/privacy`, label: nav.privacy },
      ],
    },
  ];

  return (
    <footer className="site-footer mt-auto text-foreground">
      <div className="site-container">
        <div className="grid gap-10 border-t border-border/60 pt-10 md:grid-cols-12 md:gap-8 md:pt-14">
          <div className="flex flex-col gap-4 md:col-span-4">
            <SiteLogo compact size={28} locale={locale} />
            <p className="font-mono text-xs uppercase tracking-[0.12em] text-muted-foreground">{text.place}</p>
          </div>
          <nav aria-label={nav.footerNav} className="grid grid-cols-2 gap-8 sm:grid-cols-3 md:col-span-8">
            {columns.map((column) => (
              <div key={column.title}>
                <p className="page-eyebrow mb-2">{column.title}</p>
                <ul>
                  {column.links.map((link) => (
                    <li key={link.href}>
                      {"external" in link ? (
                        <a href={link.href} target="_blank" rel="noopener noreferrer" className={linkClass}>
                          {link.label} <span aria-hidden="true" className="text-xs">↗</span>
                        </a>
                      ) : (
                        <Link href={link.href} transitionTypes={NAV_LATERAL} className={linkClass}>{link.label}</Link>
                      )}
                    </li>
                  ))}
                </ul>
              </div>
            ))}
          </nav>
        </div>
      </div>

      <div className="site-footer__name" aria-hidden="true">
        <span>Ugur Özdamar</span>
        <i className="site-footer__cut" />
      </div>

      <div className="site-container flex flex-wrap items-center justify-between gap-4 pb-6 font-mono text-xs uppercase tracking-[0.12em] text-muted-foreground md:pb-8">
        <p>© {new Date().getFullYear()} Ugur Özdamar</p>
        <a href="#main-content" className={linkClass}>{text.top} <span aria-hidden="true">↑</span></a>
      </div>
    </footer>
  );
}

export default SiteFooter;
