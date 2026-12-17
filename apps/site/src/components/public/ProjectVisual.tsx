import { ViewTransition } from "react";

import type { Project } from "@/src/content/projects";
import { previewReachable, previewUrl } from "@/src/content/preview";
import { ProjectCover } from "@/src/components/public/ProjectCover";
import { ProjectPreview } from "@/src/components/public/ProjectPreview";
import type { Locale } from "@/src/features/navigation/copy";

const text = {
  en: { live: "Live preview: the frame loads the current deployment.", title: (name: string) => `Live preview of ${name}` },
  de: { live: "Live-Vorschau: Der Rahmen lädt die aktuell ausgelieferte Version.", title: (name: string) => `Live-Vorschau von ${name}` },
} as const;

/**
 * What a project shows of itself: its running deployment when it has one that answers, otherwise its cover image,
 * otherwise nothing. `card` is the still picture in a list, `detail` the frame a reader can scroll.
 */
export async function ProjectVisual({ project, variant, sizes, preload = false, locale = "en" }: { project: Project; variant: "card" | "detail"; sizes: string; preload?: boolean; locale?: Locale }) {
  const address = previewUrl(project);
  const live = address && (await previewReachable(address)) ? { url: address } : null;
  if (!live && !project.cover) return null;

  const image = project.cover ? <ProjectCover cover={project.cover} preload={preload} sizes={sizes} /> : null;
  // Under the frame, an unframed cover shows until the deployment has painted.
  const under = project.cover ? <ProjectCover cover={{ ...project.cover, frame: "none" }} sizes={sizes} /> : undefined;
  const shown = live ? <ProjectPreview url={live.url} title={text[locale].title(project.title)} interactive={variant === "detail"} eager={preload} fallback={under} /> : image;
  // The same picture on the list and on the case study: the browser moves it from one place to the other.
  const visual = <ViewTransition name={`project-${project.slug}-visual`} share="morph" default="none">{shown}</ViewTransition>;
  const caption = live ? text[locale].live : project.cover?.caption;

  if (variant === "card") {
    return (
      <figure className="project-card__cover">
        {visual}
        <figcaption className="min-h-14 px-5 py-2 text-xs leading-5 text-muted-foreground md:px-8">{caption ?? <span aria-hidden="true">&nbsp;</span>}</figcaption>
      </figure>
    );
  }
  return (
    <figure className="mt-10 md:mt-14">
      {visual}
      {caption ? <figcaption className="mt-2 text-xs leading-5 text-muted-foreground">{caption}</figcaption> : null}
    </figure>
  );
}
