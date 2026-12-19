import type { Project } from "@/src/content/projects";
import { ProjectPanel } from "@/src/components/public/ProjectPanel";
import { PageIntro } from "@/src/components/public/PageIntro";
import { copy, type Locale } from "@/src/features/navigation/copy";

/** Every published project as a panel, in the same grammar as the home page's work strip, one under the other. */
export function ProjectGrid({ projects, locale = "en" }: { projects: Project[]; locale?: Locale }) {
  const firstCoverIndex = projects.findIndex((project) => project.cover);
  const text = copy[locale];

  return (
    <div>
      <PageIntro section={text.project} title={text.projects} description={text.projectDescription} />

      {projects.length === 0 ? (
        <div className="mt-14 max-w-xl space-y-3 border-y border-border py-8 text-sm text-muted-foreground">
          <p className="font-serif text-2xl text-foreground">{text.noProjects}</p>
        </div>
      ) : (
        <ol className="project-list">
          {projects.map((project, index) => (
            <ProjectPanel key={project.slug} project={project} index={index} total={projects.length} preload={index === firstCoverIndex} locale={locale} />
          ))}
        </ol>
      )}
    </div>
  );
}

export default ProjectGrid;
