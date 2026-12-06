import Link from "next/link";
import { LockIcon } from "lucide-react";
import { cn } from "@ugur/core";
import { Badge } from "@ugur/ui";
import { MODE } from "@/src/lib/mode";
import { EnvironmentDot } from "@/src/ui/environment";
import { Block, Nothing, Notice, Page, textLink } from "@/src/ui/parts";
import { registerProject, unregisterProject } from "../actions";
import type { Projects } from "../queries";
import type { EnvironmentOverview, Project, ProjectRun } from "../types";
import { GithubPanel } from "./GithubPanel";
import { RepositoryList } from "./RepositoryList";

interface ProjectsPageProps {
  data: Projects;
  /** What GitHub's way back says. */
  notice?: string;
  error?: string;
}

const WRITES: Record<Project["writeMode"], string> = { "dev-first": "Pull Requests nach dev", "pr-only": "nur Pull Requests" };

/** Dev and production of the project's first app, each a link to the running app, and the open previews (ADR 0063, E2). */
function StageLinks({ projectId, overview }: { projectId: string; overview: EnvironmentOverview | undefined }) {
  const stages = [
    { label: "Dev", cell: overview?.dev },
    { label: "Prod", cell: overview?.production },
  ].filter((stage) => stage.cell?.url);
  const previews = overview?.previews ?? 0;
  if (!stages.length && !previews) return null;
  return (
    // Above the card's own link, which covers the whole card.
    <span className="relative z-10 flex items-center gap-3 text-xs" aria-label={`Umgebungen von ${overview?.app}`}>
      {stages.map(({ label, cell }) => (
        <a key={label} href={cell?.url ?? undefined} target="_blank" rel="noreferrer" title={`${overview?.app} · ${cell?.url}`} className={cn("inline-flex items-center gap-1.5", textLink)}>
          <EnvironmentDot state={cell?.state} />
          {label}
        </a>
      ))}
      {previews ? (
        <Link href={`/settings/projects/${projectId}#umgebungen`} prefetch={false} className={textLink}>
          {previews === 1 ? "1 Vorschau" : `${previews} Vorschauen`}
        </Link>
      ) : null}
    </span>
  );
}

/** One project as a card: key, name, what it is, its repositories, and the way in. */
function ProjectTile({ project, overview, run }: { project: Project; overview: EnvironmentOverview | undefined; run: ProjectRun | undefined }) {
  const [primary, ...more] = project.repositories;
  return (
    <li className="relative flex min-w-0 flex-col gap-3 rounded-lg border border-border/60 bg-card/60 p-4 transition-colors focus-within:ring-2 focus-within:ring-ring hover:border-border">
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <p className="font-mono text-xs text-muted-foreground">{project.key ?? "ohne Kürzel"}</p>
          <h3 className="truncate font-serif text-lg">
            <Link href={`/settings/projects/${project.id}`} className="after:absolute after:inset-0 focus-visible:outline-none">
              {project.name}
            </Link>
          </h3>
        </div>
        <div className="flex shrink-0 items-center gap-1.5">
          {project.visibility === "private" ? <LockIcon aria-label="privat" className="size-3.5 text-muted-foreground" /> : null}
          {run ? (
            <Badge variant={run.mode === "off" ? "outline" : "secondary"} title="Betriebsart">
              {run.pausedReason ? `${MODE[run.mode].label} · pausiert` : MODE[run.mode].label}
            </Badge>
          ) : null}
          <Badge variant="outline">{project.modelPolicy === "strict" ? "Daten streng" : "Daten offen"}</Badge>
        </div>
      </div>
      {project.summary ? <p className="line-clamp-2 text-sm text-muted-foreground">{project.summary}</p> : null}
      <div className="mt-auto flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-muted-foreground">
        <span className="truncate font-mono">{primary?.repo ?? project.repo ?? "ohne Repository"}</span>
        {more.length ? <Badge variant="secondary">+{more.length} {more.length === 1 ? "Repository" : "Repositories"}</Badge> : null}
        <span>· {WRITES[project.writeMode]} · Ziel {project.defaultBranch}</span>
        <span className="ml-auto">
          <StageLinks projectId={project.id} overview={overview} />
        </span>
      </div>
    </li>
  );
}

/** /settings/projects: which repositories the agents may work on, and how they reach GitHub. */
export function ProjectsPage({ data, notice, error }: ProjectsPageProps) {
  const { projects, repositories, app, environments, runs, canManage } = data;
  return (
    <Page title="Projekte" intro="Ein Projekt fasst seine Repositories, Tickets, Sprints und Einstellungen zusammen. Seine Betriebsart sagt, was das Team von selbst tut. Die Agenten schreiben nur im primären Repository eines Projekts, auf eigenen Branches; bei strenger Datenrichtlinie antworten nur Anbieter ohne Datenauswertung.">
      {notice ? <Notice>{notice}</Notice> : null}
      {error ? <Notice tone="error">{error}</Notice> : null}
      <Block title={`Projekte (${projects.value?.length ?? 0})`}>
        {projects.error ? <Notice tone="error">{projects.error}</Notice> : null}
        {projects.value?.length ? (
          <ul className="grid gap-3 @2xl:grid-cols-2 @5xl:grid-cols-3">
            {projects.value.map((project) => (
              <ProjectTile key={project.id} project={project} overview={environments.find((entry) => entry.projectId === project.id)} run={runs.find((entry) => entry.projectId === project.id)} />
            ))}
          </ul>
        ) : projects.value ? (
          <Nothing>Noch kein Projekt registriert.</Nothing>
        ) : null}
      </Block>
      <Block title="GitHub-Verbindung">{app.value ? <GithubPanel app={app.value} canManage={canManage} /> : <Notice tone="error">{app.error}</Notice>}</Block>
      <Block title="Neues Projekt aus einem Repository" hint="Alles, was die GitHub-Verbindung sieht. „Verbinden“ legt ein Projekt an; weitere Repositories ordnest du auf der Projektseite unter Repositories zu.">
        {repositories.value ? <RepositoryList repositories={repositories.value} canManage={canManage} onAdd={registerProject} onRemove={unregisterProject} /> : <Notice tone="error">{repositories.error}</Notice>}
      </Block>
    </Page>
  );
}
