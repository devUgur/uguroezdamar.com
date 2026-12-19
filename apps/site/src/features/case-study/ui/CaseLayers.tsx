import { projectLayers } from "@/src/content/layers";
import type { Project } from "@/src/content/projects";
import { type Locale } from "@/src/features/navigation/copy";
import { TEXT } from "../text";

/**
 * The home page's cross-section in small: the project's own stack as a section drawing, one plate per layer,
 * from what people see down to where it runs. Only technologies the project lists; no layer is invented.
 */
export function CaseLayers({ project, locale }: { project: Project; locale: Locale }) {
  const layers = projectLayers(project);
  if (layers.length < 2) return null;
  const text = TEXT[locale];
  const live = project.draft || !project.links.live ? null : new URL(project.links.live).host;

  return (
    <section aria-labelledby="case-layers-heading" className="case-layers">
      <p className="page-eyebrow">{text.layers}</p>
      <h2 id="case-layers-heading" className="mt-3 font-serif text-3xl leading-tight tracking-tight md:text-4xl">{text.layersHeading}</h2>
      <ol className="case-layers__stack">
        {layers.map(({ layer, names }, index) => (
          <li key={layer} className="case-layers__plate">
            <span className="case-layers__depth" aria-hidden="true">{String(index + 1).padStart(2, "0")}</span>
            <span className="case-layers__name">{text.layerNames[layer]}</span>
            <span className="case-layers__parts">
              {names.map((name) => <span key={name} className="case-layers__part">{name}</span>)}
              {layer === "delivery" && live ? <span className="case-layers__part case-layers__part--live">{live} · live</span> : null}
            </span>
          </li>
        ))}
      </ol>
    </section>
  );
}
