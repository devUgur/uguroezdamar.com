import Image from "next/image";
import Link from "next/link";

import { formatPeriod, type Project } from "@/src/content/projects";
import { NAV_FORWARD } from "@/src/components/public/PageTransition";
import { type Locale } from "@/src/features/navigation/copy";
import { ProjectIndexStage } from "./ProjectIndexStage";

const TEXT = {
  en: { heading: "All projects" },
  de: { heading: "Alle Projekte" },
} as const;

/**
 * Every published project as one line each. With a mouse, the line under the pointer shows its cover
 * beside it; a project without a cover shows its category and stack instead of an invented picture.
 */
export function ProjectIndex({ projects, locale = "en" }: { projects: Project[]; locale?: Locale }) {
  if (projects.length < 2) return null;
  const base = locale === "de" ? "/de" : "";

  return (
    <ProjectIndexStage className="project-index mt-16 md:mt-24">
      <h3 className="page-eyebrow mb-4 flex items-baseline justify-between">
        <span>{TEXT[locale].heading}</span>
        <span aria-hidden="true">{String(projects.length).padStart(2, "0")}</span>
      </h3>
      <ol className="border-b border-border">
        {projects.map((project, index) => (
          <li key={project.slug} className="border-t border-border">
            <Link
              href={`${base}/projects/${project.slug}`}
              transitionTypes={NAV_FORWARD}
              data-index-row={project.slug}
              className="project-index__row grid grid-cols-[2rem_minmax(0,1fr)_auto] items-baseline gap-x-4 py-5 focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-ring md:grid-cols-[3rem_minmax(0,1fr)_8rem_1.5rem] md:py-7 lg:grid-cols-[3rem_minmax(0,1fr)_14rem_8rem_1.5rem]"
            >
              <span className="font-mono text-xs text-muted-foreground">{String(index + 1).padStart(2, "0")}</span>
              <span className="project-index__title font-serif text-2xl leading-tight tracking-tight sm:text-3xl md:text-4xl lg:text-5xl">{project.title}</span>
              <span className="hidden text-sm text-muted-foreground lg:block">{project.category}</span>
              <span className="font-mono text-xs text-muted-foreground md:text-right">{formatPeriod(project.period, locale)}</span>
              <span className="project-index__arrow hidden text-right md:block" aria-hidden="true">↗</span>
            </Link>
          </li>
        ))}
      </ol>
      <div className="project-index__preview" data-index-preview data-visible="false" aria-hidden="true">
        {projects.map((project) => (
          <div key={project.slug} className="project-index__item" data-index-item={project.slug} data-active="false">
            {project.cover ? (
              <Image src={project.cover.src} alt="" fill sizes="21rem" className="object-cover object-top" />
            ) : (
              <div className="flex h-full flex-col justify-between p-5">
                <p className="page-eyebrow">{project.category}</p>
                <div>
                  <p className="font-serif text-2xl leading-tight">{project.title}</p>
                  <p className="mt-2 font-mono text-xs leading-5 text-muted-foreground">{project.technologies.slice(0, 4).join(" · ")}</p>
                </div>
              </div>
            )}
          </div>
        ))}
      </div>
    </ProjectIndexStage>
  );
}
