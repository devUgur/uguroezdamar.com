import Link from "next/link";

import { formatPeriod, type Project } from "@/src/content/projects";
import { previewReachable, previewUrl } from "@/src/content/preview";
import { NAV_FORWARD } from "@/src/components/public/PageTransition";
import { type Locale } from "@/src/features/navigation/copy";
import { ProjectIndexStage } from "./ProjectIndexStage";
import { ProjectIndexPreview } from "./ProjectIndexPreview";

const TEXT = {
  en: { heading: "More projects" },
  de: { heading: "Weitere Projekte" },
} as const;

/**
 * The published projects the strip above did not show, one line each. With a mouse, the line under the pointer shows the project beside it:
 * its running deployment where one answers, else its cover, else its name, never an invented picture.
 */
export async function ProjectIndex({ projects, locale = "en" }: { projects: Project[]; locale?: Locale }) {
  if (projects.length === 0) return null;
  const base = locale === "de" ? "/de" : "";
  const live = await Promise.all(
    projects.map(async (project) => {
      const address = previewUrl(project);
      return address && (await previewReachable(address)) ? address : null;
    }),
  );

  return (
    <ProjectIndexStage className="project-index mt-16 md:mt-24">
      <h3 className="page-eyebrow mb-4 flex items-baseline justify-between">
        <span>{TEXT[locale].heading}</span>
        <span aria-hidden="true">{String(projects.length).padStart(2, "0")}</span>
      </h3>
      <ol>
        {projects.map((project, index) => (
          <li key={project.slug}>
            <Link
              href={`${base}/projects/${project.slug}`}
              transitionTypes={NAV_FORWARD}
              data-index-row={project.slug}
              className="project-index__row relative grid grid-cols-[2rem_minmax(0,1fr)_auto] items-baseline gap-x-4 py-5 focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-ring md:grid-cols-[3rem_minmax(0,1fr)_8rem_1.5rem] md:py-7 lg:grid-cols-[3rem_minmax(0,1fr)_14rem_8rem_1.5rem]"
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
        {projects.map((project, index) => (
          <div key={project.slug} className="project-index__item" data-index-item={project.slug} data-active="false">
            <ProjectIndexPreview project={project} live={live[index]} />
          </div>
        ))}
      </div>
    </ProjectIndexStage>
  );
}
