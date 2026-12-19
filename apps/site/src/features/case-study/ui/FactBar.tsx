import { formatPeriod, projectLinks, type Project } from "@/src/content/projects";
import { type Locale } from "@/src/features/navigation/copy";
import { TEXT } from "../text";
import { ChapterNav } from "./ChapterNav";

/**
 * "At a glance": role, period, status, stack and links as a mono column that stays beside the reading on wide
 * screens, with the chapters below it. On narrow screens it is a plain block above the text.
 */
export function FactBar({ project, chapters, locale }: { project: Project; chapters: Array<{ id: string; title: string }>; locale: Locale }) {
  const text = TEXT[locale];
  const links = projectLinks(project);
  const all: Array<{ label: string; value: string | null | undefined }> = [
    { label: text.role, value: project.role },
    { label: text.period, value: formatPeriod(project.period, locale) },
    { label: text.status, value: project.status ? text.statuses[project.status] : undefined },
  ];
  const facts = all.filter((fact): fact is { label: string; value: string } => Boolean(fact.value));

  return (
    <aside className="case-facts" aria-label={text.facts}>
      <dl>
        {facts.map((fact) => (
          <div key={fact.label} className="case-facts__row">
            <dt>{fact.label}</dt>
            <dd>{fact.value}</dd>
          </div>
        ))}
        <div className="case-facts__row">
          <dt>{text.stack}</dt>
          <dd>
            <ul className="flex flex-wrap gap-x-3 gap-y-1">
              {project.technologies.map((technology) => <li key={technology}>{technology}</li>)}
            </ul>
          </dd>
        </div>
      </dl>

      {links.length > 0 ? (
        <ul className="mt-6 flex flex-wrap gap-x-6">
          {links.map((link) => (
            <li key={link.url}>
              <a href={link.url} target="_blank" rel="noopener noreferrer" className="link-underline inline-flex min-h-11 items-center gap-2 font-mono text-xs uppercase tracking-[0.13em] focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-ring">
                {link.label} <span aria-hidden="true">↗</span>
              </a>
            </li>
          ))}
        </ul>
      ) : null}

      {chapters.length > 1 ? <ChapterNav chapters={chapters} label={text.chapters} /> : null}
    </aside>
  );
}
