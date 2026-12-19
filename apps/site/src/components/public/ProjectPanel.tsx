import Link from "next/link";
import { ViewTransition } from "react";

import { formatPeriod, type Project } from "@/src/content/projects";
import { ProjectVisual } from "@/src/components/public/ProjectVisual";
import { ProjectPlaceholder } from "@/src/components/public/ProjectPlaceholder";
import { NAV_FORWARD } from "@/src/components/public/PageTransition";
import { type Locale } from "@/src/features/navigation/copy";

const TEXT = {
  en: { caseStudy: "Case study", view: "View" },
  de: { caseStudy: "Fallstudie", view: "Ansehen" },
} as const;

/**
 * One project as a panel: its running deployment or cover large, then number, title in the display face and the
 * role in one line. The title link covers the whole panel. The home page's work strip runs them sideways, the
 * project index lists them.
 */
export function ProjectPanel({ project, index, total, preload, locale = "en" }: { project: Project; index: number; total: number; preload: boolean; locale?: Locale }) {
  const href = `${locale === "de" ? "/de" : ""}/projects/${project.slug}`;
  const period = formatPeriod(project.period, locale);
  const number = (value: number) => String(value).padStart(2, "0");

  return (
    <li className="work-panel" data-work-panel>
      <article className="work-panel__card" data-cursor={TEXT[locale].view}>
        <div className="work-panel__visual" data-work-visual>
          <ProjectVisual
            project={project}
            variant="card"
            preload={preload}
            locale={locale}
            sizes="(max-width: 767px) 85vw, 52vw"
            placeholder={<ProjectPlaceholder project={project} />}
          />
        </div>
        <div className="work-panel__body" data-work-body>
          <p className="work-panel__meta">
            <span><span className="text-signal">{number(index + 1)}</span> / {number(total)}</span>
            <span>{[project.category, period].filter(Boolean).join(" · ")}</span>
          </p>
          <ViewTransition name={`project-${project.slug}-title`} share="morph" default="none">
            <h3 className="work-panel__title">
              <Link href={href} transitionTypes={NAV_FORWARD} className="project-card__link">{project.title}</Link>
            </h3>
          </ViewTransition>
          {project.role ? <p className="mt-4 max-w-md text-sm leading-6 text-muted-foreground md:text-base md:leading-7">{project.role}</p> : null}
          <span className="work-panel__cta" aria-hidden="true">{TEXT[locale].caseStudy} <span>↗</span></span>
        </div>
      </article>
    </li>
  );
}
