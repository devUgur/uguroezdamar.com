import Link from "next/link";
import { ViewTransition, type ReactNode } from "react";

import { chapters as chaptersOf } from "@/src/content/headings";
import type { Project } from "@/src/content/projects";
import { ArticleShell } from "@/src/components/public/ArticleShell";
import { NAV_BACK, PageTransition } from "@/src/components/public/PageTransition";
import { ProjectVisual } from "@/src/components/public/ProjectVisual";
import { type Locale } from "@/src/features/navigation/copy";
import { TEXT } from "../text";
import { CaseLayers } from "./CaseLayers";
import { FactBar } from "./FactBar";
import { NextProject } from "./NextProject";

/**
 * A case study in the R4 template: the title across the page, the picture, then the facts beside the reading
 * (contributions, numbered chapters from the MDX, the project's layers) and the next project as the ending.
 */
export function CaseStudy({ project, body, next, locale = "en" }: { project: Project; body: ReactNode; next: Project | null; locale?: Locale }) {
  const text = TEXT[locale];
  const chapters = chaptersOf(project.body);

  return (
    <PageTransition>
      <article className="case-study">
        <header className="site-container pt-16 md:pt-24">
          <p className="page-eyebrow">
            <Link href={locale === "de" ? "/de/projects" : "/projects"} transitionTypes={NAV_BACK} className="link-underline">{text.projects}</Link>
            <span className="mx-2" aria-hidden="true">/</span>
            {project.category}
            {project.draft ? <span className="ml-3 border border-foreground/30 px-2 py-0.5 text-foreground">{text.draft}</span> : null}
          </p>
          <ViewTransition name={`project-${project.slug}-title`} share="morph" default="none">
            <h1 className="case-study__title">{project.title}</h1>
          </ViewTransition>
          <p className="mt-8 max-w-2xl text-lg leading-8 text-muted-foreground md:ml-[calc(100%/12*5)] md:text-xl md:leading-9">{project.summary}</p>
        </header>

        <div className="site-container">
          <ProjectVisual project={project} variant="detail" preload locale={locale} sizes="(max-width: 1280px) 100vw, 1200px" />
        </div>

        <div className="site-container mt-14 grid grid-cols-1 gap-14 md:mt-20 md:grid-cols-12 md:gap-8">
          <div className="md:col-span-4">
            <FactBar project={project} chapters={chapters} locale={locale} />
          </div>

          <div className="case-study__body md:col-span-7 md:col-start-6">
            {project.contributions.length > 0 ? (
              <section aria-labelledby="contributions-heading" className="mb-16">
                <h2 id="contributions-heading" className="font-serif text-3xl leading-tight tracking-tight md:text-4xl">{text.contributions}</h2>
                <ol className="case-contributions">
                  {project.contributions.map((contribution, index) => (
                    <li key={contribution}>
                      <span aria-hidden="true">{String(index + 1).padStart(2, "0")}</span>
                      <p>{contribution}</p>
                    </li>
                  ))}
                </ol>
              </section>
            ) : null}
            <ArticleShell>{body}</ArticleShell>
            <CaseLayers project={project} locale={locale} />
          </div>
        </div>
      </article>
      {next ? <NextProject project={next} locale={locale} /> : null}
    </PageTransition>
  );
}
