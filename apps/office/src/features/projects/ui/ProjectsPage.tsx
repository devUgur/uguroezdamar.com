import Link from "next/link";
import { LockIcon } from "lucide-react";
import { cn } from "@ugur/core";
import { Badge, Button } from "@ugur/ui";
import { MODE } from "@/src/lib/mode";
import { projectFile } from "@/src/lib/scope";
import { EnvironmentDot } from "@/src/ui/environment";
import { Block, Box, Nothing, Notice, Page, textLink } from "@/src/ui/parts";
import type { Projects } from "../queries";
import { rankOrder } from "../rank";
import type { EnvironmentOverview, Project, ProjectRun } from "../types";
import { ProjectRanking } from "./ProjectRanking";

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
        <Link href={`${projectFile(projectId, "apps")}#umgebungen`} prefetch={false} className={textLink}>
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
            <Link href={projectFile(project.id)} className="after:absolute after:inset-0 focus-visible:outline-none">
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

/**
 * /settings/projects: every project of the firm, each the way into its file. Repositories are connected in the
 * office's own window and nowhere else (structure plan 3.5); this page leads there.
 */
export function ProjectsPage({ data, notice, error }: ProjectsPageProps) {
  const { projects, environments, runs, canManage } = data;
  const ranked = rankOrder(projects.value ?? []);
  return (
    <Page title="Projekte" intro="Ein Projekt fasst seine Repositories, Tickets, Sprints und Einstellungen zusammen. Seine Betriebsart sagt, was das Team von selbst tut. Die Agenten schreiben nur im primären Repository eines Projekts, auf eigenen Branches; bei strenger Datenrichtlinie antworten nur Anbieter ohne Datenauswertung.">
      {notice ? <Notice>{notice}</Notice> : null}
      {error ? <Notice tone="error">{error}</Notice> : null}
      <Block title={`Projekte (${projects.value?.length ?? 0})`}>
        {projects.error ? <Notice tone="error">{projects.error}</Notice> : null}
        {projects.value?.length ? (
          <ul className="grid gap-3 @2xl:grid-cols-2 @5xl:grid-cols-3">
            {ranked.map((project) => (
              <ProjectTile key={project.id} project={project} overview={environments.find((entry) => entry.projectId === project.id)} run={runs.find((entry) => entry.projectId === project.id)} />
            ))}
          </ul>
        ) : projects.value ? (
          <Nothing>Noch kein Projekt registriert.</Nothing>
        ) : null}
      </Block>
      {ranked.length > 1 ? (
        <Block title="Rangfolge" hint="Wenn Tickets um einen freien Platz konkurrieren, geht das höhere Projekt vor. Innerhalb eines Sprints ordnen Priorität, Meilenstein und Größe.">
          <ProjectRanking projects={ranked} canManage={canManage} />
        </Block>
      ) : null}
      {canManage ? (
        <Block title="Neues Projekt" hint="Neu anlegen lässt die Projektfabrik Repository, Projekt und Dev-Umgebung bauen, nach einem Plan, den du einmal freigibst. Ein vorhandenes Repository verbindest du im Projekte-Fenster des Büros; weitere Repositories eines Projekts ordnest du in seiner Akte zu.">
          <div className="grid gap-3 @2xl:grid-cols-2">
            <Box className="flex flex-wrap items-center justify-between gap-3">
              <p className="text-sm text-muted-foreground">Aus einem Satz entsteht ein Projekt mit laufender Dev-Adresse.</p>
              <Button asChild size="sm">
                <Link href="/settings/projects/new">Neu anlegen</Link>
              </Button>
            </Box>
            <Box className="flex flex-wrap items-center justify-between gap-3">
              <p className="text-sm text-muted-foreground">Ein Repository verbinden macht daraus ein Projekt.</p>
              <Button asChild variant="outline" size="sm">
                <Link href="/?view=projects">Im Büro verbinden</Link>
              </Button>
            </Box>
          </div>
        </Block>
      ) : null}
    </Page>
  );
}
