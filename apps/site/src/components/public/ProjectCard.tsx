import Link from "next/link";
import { ViewTransition } from "react";
import { ArrowUpRight } from "lucide-react";

import { formatPeriod, projectLinks, type Project } from "@/src/content/projects";
import { ProjectVisual } from "@/src/components/public/ProjectVisual";
import { ProjectPlaceholder } from "@/src/components/public/ProjectPlaceholder";
import { NAV_FORWARD } from "@/src/components/public/PageTransition";
import { copy, type Locale } from "@/src/features/navigation/copy";

/**
 * A project in a list: its picture on a quiet stage, then meta line, title, summary and stack. The title link covers
 * the whole card, so the card is one target; external links sit above it and stay their own targets.
 */
export function ProjectCard({ project, index, headingLevel = "h2", preloadCover = false, locale = "en" }: { project: Project; index?: number; headingLevel?: "h2" | "h3"; preloadCover?: boolean; locale?: Locale }) {
  const period = formatPeriod(project.period, locale);
  const links = projectLinks(project);
  const text = copy[locale];
  const Heading = headingLevel;
  const href = `${locale === "de" ? "/de" : ""}/projects/${project.slug}`;

  return (
    <article className="project-card group">
      <ProjectVisual
        project={project}
        variant="card"
        preload={preloadCover}
        locale={locale}
        sizes="(max-width: 767px) 100vw, (max-width: 1279px) 50vw, 44vw"
        placeholder={<ProjectPlaceholder project={project} />}
      />

      <div className="project-card__body">
        <p className="project-card__meta">
          <span>
            {index !== undefined ? <span className="text-foreground">{String(index + 1).padStart(2, "0")}<span className="mx-2 text-border" aria-hidden="true">/</span></span> : null}
            {project.category}
          </span>
          <span className="flex items-center gap-3">
            {period ? <span>{period}</span> : null}
            {project.draft ? <span className="project-card__badge">{text.draft}</span> : null}
          </span>
        </p>

        <div className="flex items-start justify-between gap-4">
          <ViewTransition name={`project-${project.slug}-title`} share="morph" default="none">
            <Heading className="project-card__title">
              <Link href={href} transitionTypes={NAV_FORWARD} className="project-card__link">{project.title}</Link>
            </Heading>
          </ViewTransition>
          <ArrowUpRight className="project-card__arrow" aria-hidden="true" />
        </div>

        <p className="mt-3 line-clamp-4 max-w-2xl md:line-clamp-3 font-sans text-sm leading-7 text-muted-foreground md:text-[0.95rem]">{project.summary}</p>

        <ul aria-label={`${text.technologies} — ${project.title}`} className="project-card__stack">
          {project.technologies.slice(0, 5).map((technology) => <li key={technology}>{technology}</li>)}
        </ul>

        <div className="project-card__footer">
          <span className="project-card__cta" aria-hidden="true">{text.caseStudy}</span>
          {links.map((link) => (
            <a key={link.url} href={link.url} target="_blank" rel="noopener noreferrer" className="project-card__external">
              {link.label} <ArrowUpRight className="h-3 w-3" aria-hidden="true" />
            </a>
          ))}
        </div>
      </div>
    </article>
  );
}
