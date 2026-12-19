import Link from "next/link";
import { getFeaturedProjects, getProjects } from "@/src/content/projects";
import { type Locale } from "@/src/features/navigation/copy";
import { ProjectPanel } from "@/src/components/public/ProjectPanel";
import { NAV_FORWARD } from "@/src/components/public/PageTransition";
import { ProjectIndex } from "./ProjectIndex";
import { WorkStripMotion } from "./WorkStripMotion";

const TEXT = {
  en: {
    eyebrow: "Selected work",
    heading: "Engineering ideas into working products.",
    browse: "Browse all projects",
    end: "Every project, with its stack and story.",
    empty: "No featured projects have been published yet.",
    emptyHint: "Published project entries will appear here when available.",
    emptyLink: "View published projects",
  },
  de: {
    eyebrow: "Ausgewählte Projekte",
    heading: "Aus Ideen werden funktionierende Produkte.",
    browse: "Alle Projekte ansehen",
    end: "Jedes Projekt, mit Stack und Geschichte.",
    empty: "Es wurden noch keine Projekte hervorgehoben.",
    emptyHint: "Veröffentlichte Projekte erscheinen an dieser Stelle.",
    emptyLink: "Veröffentlichte Projekte ansehen",
  },
} as const;

const linkClass = "link-underline inline-flex min-h-11 items-center gap-3 font-mono text-xs uppercase tracking-[0.13em] focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-ring";

/**
 * Act 3: the featured projects as one strip. Wide screens with motion scrub it sideways in a pinned run,
 * touch swipes it, reduced motion lists it. Below, the index holds only the projects the strip did not show.
 */
export async function Work({ number, locale = "en" }: { number: string; locale?: Locale }) {
  const [featured, all] = await Promise.all([getFeaturedProjects({ locale }), getProjects({ locale })]);
  const projects = featured.slice(0, 4);
  const shown = new Set(projects.map((project) => project.slug));
  const firstCoverIndex = projects.findIndex((project) => project.cover);
  const text = TEXT[locale];
  const allHref = locale === "de" ? "/de/projects" : "/projects";

  const header = (
    <div className="site-container flex flex-wrap items-end justify-between gap-x-10 gap-y-6">
      <div className="max-w-3xl">
        <p className="mb-5 font-mono text-xs uppercase tracking-[0.16em] text-muted-foreground md:text-sm">
          {number} <span className="mx-2 text-border">/</span> {text.eyebrow}
        </p>
        <h2 id="selected-work-heading" className="max-w-md text-3xl leading-tight md:text-4xl">{text.heading}</h2>
      </div>
      {projects.length > 0 ? (
        <div className="work-strip__progress" aria-hidden="true">
          <span><span data-work-counter className="text-foreground">01</span> / {String(projects.length).padStart(2, "0")}</span>
          <span className="work-strip__rail"><i data-work-bar /></span>
        </div>
      ) : null}
    </div>
  );

  return (
    <section id="work" aria-labelledby="selected-work-heading" className="site-section">
      {projects.length === 0 ? (
        <>
          {header}
          <div className="site-container mt-10 border-y border-border py-8 md:py-10">
            <p className="text-lg">{text.empty}</p>
            <p className="mt-2 text-sm text-muted-foreground">{text.emptyHint}</p>
            <Link href={allHref} transitionTypes={NAV_FORWARD} className={`${linkClass} mt-5`}>{text.emptyLink} <span aria-hidden="true">↗</span></Link>
          </div>
        </>
      ) : (
        <div className="work-strip" data-work-run>
          <WorkStripMotion />
          <div className="work-strip__stage" data-work-stage>
            {header}
            <ol className="work-strip__track" data-work-track>
              {projects.map((project, index) => (
                <ProjectPanel key={project.slug} project={project} index={index} total={projects.length} preload={index === firstCoverIndex} locale={locale} />
              ))}
              <li className="work-strip__end">
                <Link href={allHref} transitionTypes={NAV_FORWARD} className="work-strip__end-link focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-ring">
                  <span className="font-mono text-xs uppercase tracking-[0.14em] text-muted-foreground">{String(all.length).padStart(2, "0")} · {text.end}</span>
                  <span className="mt-4 block font-serif text-4xl leading-none tracking-tight md:text-6xl">{text.browse} <span className="text-signal" aria-hidden="true">↗</span></span>
                </Link>
              </li>
            </ol>
          </div>
        </div>
      )}

      <div className="site-container">
        <ProjectIndex projects={all.filter((project) => !shown.has(project.slug))} locale={locale} />
      </div>
    </section>
  );
}

export default Work;
