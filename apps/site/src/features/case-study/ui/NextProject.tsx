import Link from "next/link";
import { ViewTransition } from "react";

import type { Project } from "@/src/content/projects";
import { ProjectVisual } from "@/src/components/public/ProjectVisual";
import { NAV_FORWARD } from "@/src/components/public/PageTransition";
import { type Locale } from "@/src/features/navigation/copy";
import { TEXT } from "../text";

/**
 * The end of a case study is the start of the next one: its title across the width and its picture, which open
 * as they scroll in. Title and picture carry the same transition names as on the next page, so they move there.
 */
export function NextProject({ project, locale }: { project: Project; locale: Locale }) {
  const href = `${locale === "de" ? "/de" : ""}/projects/${project.slug}`;
  return (
    <section aria-labelledby="next-project-heading" className="case-next">
      <div className="site-container">
        <p className="page-eyebrow">{TEXT[locale].next}</p>
        <div className="case-next__card group" data-cursor={TEXT[locale].open}>
          <ViewTransition name={`project-${project.slug}-title`} share="morph" default="none">
            <h2 id="next-project-heading" className="case-next__title">
              <Link href={href} transitionTypes={NAV_FORWARD} className="project-card__link focus-visible:outline-2 focus-visible:outline-offset-8 focus-visible:outline-ring">
                {project.title} <span className="case-next__arrow text-signal" aria-hidden="true">→</span>
              </Link>
            </h2>
          </ViewTransition>
          <p className="mt-4 max-w-xl text-sm leading-6 text-muted-foreground md:text-base md:leading-7">{project.summary}</p>
          {/* Without a picture the large title is the ending; an empty stage would only repeat it. */}
          <div className="case-next__visual">
            <ProjectVisual project={project} variant="card" locale={locale} sizes="(max-width: 767px) 100vw, 60vw" />
          </div>
        </div>
      </div>
    </section>
  );
}
