import type { Project } from "@/src/content/projects";

/**
 * The stage of a project that has no approved picture: its name set as type on the site's line grid, never an
 * invented screenshot. Decorative, because the card repeats the same words right below.
 */
export function ProjectPlaceholder({ project }: { project: Project }) {
  return (
    <div className="project-card__stage project-card__stage--type" aria-hidden="true">
      <span className="project-card__type-title">{project.title}</span>
    </div>
  );
}
