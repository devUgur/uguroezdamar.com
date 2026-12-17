import Image from "next/image";

import type { Project } from "@/src/content/projects";

/**
 * What the project index shows beside the pointer for one project: its running deployment in a browser frame when it
 * has one that answers, its cover image otherwise, and its name as type when there is neither. The deployment is not
 * loaded with the page: `ProjectIndexStage` sets the frame's `src` from `data-src` once a mouse reaches the list.
 */
export function ProjectIndexPreview({ project, live }: { project: Project; live: string | null }) {
  const cover = project.cover ? <Image src={project.cover.src} alt="" fill sizes="30rem" className="object-cover object-top" /> : null;

  if (!live && !cover) {
    return (
      <div className="project-card__stage--type flex h-full flex-col">
        <span className="project-card__type-title">{project.title}</span>
      </div>
    );
  }

  return (
    <div className="project-cover__browser h-full">
      <div className="project-cover__browser-bar">
        <span className="project-cover__browser-controls"><i /><i /><i /></span>
        <span className="project-cover__browser-slot project-preview__address">{live ? new URL(live).hostname : project.title}</span>
        <span className="flex justify-end">{live ? <span className="project-card__live-dot" /> : null}</span>
      </div>
      <div className="project-cover__browser-screen project-preview__screen">
        {cover}
        {live ? (
          <iframe
            data-src={live}
            title=""
            sandbox="allow-scripts allow-same-origin"
            referrerPolicy="no-referrer"
            scrolling="no"
            tabIndex={-1}
            className="project-preview__frame project-preview__frame--still project-index__frame"
          />
        ) : null}
      </div>
    </div>
  );
}
