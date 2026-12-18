const TEXT = {
  en: {
    eyebrow: "404 · Not found",
    heading: "Nothing has been built here.",
    lede: "The page you are looking for does not exist, or it has moved.",
    home: "Go home",
    projects: "See the projects",
    base: "",
  },
  de: {
    eyebrow: "404 · Nicht gefunden",
    heading: "Hier wurde nichts gebaut.",
    lede: "Die aufgerufene Seite existiert nicht oder wurde verschoben.",
    home: "Zur Startseite",
    projects: "Zu den Projekten",
    base: "/de",
  },
} as const;

const linkClass = "inline-flex min-h-11 items-center gap-2 font-mono text-xs uppercase tracking-[0.13em] focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-ring";

/**
 * The 404 page's own moment: the number large in the display face, cut by the accent hairline. Above the cut it
 * is built, below it is only the construction drawing, as on the home page's intro. Plain links, so it also
 * works in the global not-found document, which has no client router around it.
 */
export function NotFoundMoment({ locale = "en" }: { locale?: "en" | "de" }) {
  const text = TEXT[locale];
  return (
    <section className="site-container flex min-h-[70svh] flex-col justify-center py-16" aria-labelledby="not-found-heading">
      <p className="page-eyebrow">{text.eyebrow}</p>
      <div className="not-found__figure" aria-hidden="true">
        <span className="not-found__built">404</span>
        <span className="not-found__drawn">404</span>
        <i className="not-found__cut" />
      </div>
      <h1 id="not-found-heading" className="font-serif text-3xl leading-tight tracking-tight md:text-5xl">{text.heading}</h1>
      <p className="mt-4 max-w-xl text-base leading-7 text-muted-foreground">{text.lede}</p>
      <div className="mt-8 flex flex-wrap gap-x-8">
        <a href={text.base || "/"} className={`${linkClass} link-underline`}>{text.home} <span aria-hidden="true">→</span></a>
        <a href={`${text.base}/projects`} className={`${linkClass} link-underline text-muted-foreground`}>{text.projects}</a>
      </div>
    </section>
  );
}
