import { getProjectBySlug } from "@/src/content/projects";
import { CutIntro } from "./CutIntro";
import { CrossSection } from "./CrossSection";

/** R4 prototype: the intro cut open and the cross-section of one real product, for the owner to judge live. */
export async function LabIntroPage() {
  const project = await getProjectBySlug("viralsync", { locale: "en" });
  return (
    <div className="xs-root">
      <CutIntro />
      {project ? <CrossSection project={project} /> : null}
      <div className="site-container flex min-h-[60svh] items-center">
        <p className="font-mono text-xs uppercase tracking-[0.16em] text-muted-foreground">End of prototype · the work follows here</p>
      </div>
    </div>
  );
}
