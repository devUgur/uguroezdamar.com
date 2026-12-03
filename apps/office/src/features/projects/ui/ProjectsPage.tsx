import Link from "next/link";
import { LockIcon } from "lucide-react";
import { cn } from "@ugur/core";
import { Badge, Button } from "@ugur/ui";
import { ActionForm, Submit } from "@/src/ui/ActionForm";
import { EnvironmentDot } from "@/src/ui/environment";
import { Block, listBox, Nothing, Notice, Page, textLink } from "@/src/ui/parts";
import { registerProject, unregisterProject } from "../actions";
import type { Projects } from "../queries";
import type { EnvironmentOverview, Project } from "../types";
import { GithubPanel } from "./GithubPanel";
import { RepositoryList } from "./RepositoryList";

interface ProjectsPageProps {
  data: Projects;
  /** What GitHub's way back says. */
  notice?: string;
  error?: string;
}

const WRITES: Record<Project["writeMode"], string> = { "dev-first": "agent/-Branches, Pull Requests nach dev, Release per Pull Request", "pr-only": "nur agent/-Branches und Pull Requests" };

/** Dev and production of the project's first app, each a link to the running app (ADR 0063, E2). */
function StageLinks({ overview }: { overview: EnvironmentOverview | undefined }) {
  const stages = [
    { label: "Dev", cell: overview?.dev },
    { label: "Prod", cell: overview?.production },
  ].filter((stage) => stage.cell?.url);
  if (!stages.length) return null;
  return (
    <span className="flex items-center gap-3 text-xs" aria-label={`Umgebungen von ${overview?.app}`}>
      {stages.map(({ label, cell }) => (
        <a key={label} href={cell?.url ?? undefined} target="_blank" rel="noreferrer" title={`${overview?.app} · ${cell?.url}`} className={cn("inline-flex items-center gap-1.5", textLink)}>
          <EnvironmentDot state={cell?.state} />
          {label}
        </a>
      ))}
    </span>
  );
}

function ProjectRow({ project, overview, canManage }: { project: Project; overview: EnvironmentOverview | undefined; canManage: boolean }) {
  return (
    <li className="flex flex-wrap items-center gap-x-4 gap-y-2 p-4">
      <div className="min-w-0 flex-1 basis-60">
        <p className="flex items-center gap-2 text-sm font-medium">
          <Link href={`/settings/projects/${project.id}`} className="truncate underline-offset-4 hover:underline">
            {project.name}
          </Link>
          {project.visibility === "private" ? <LockIcon aria-label="privat" className="size-3.5 shrink-0 text-muted-foreground" /> : null}
          <Badge variant="outline">{project.modelPolicy === "strict" ? "Daten streng" : "Daten offen"}</Badge>
        </p>
        <p className="truncate text-xs text-muted-foreground">
          <span className="font-mono">{project.repo ?? "ohne Repository"}</span> · {WRITES[project.writeMode]} · Ziel {project.defaultBranch}
        </p>
      </div>
      <StageLinks overview={overview} />
      <Button asChild variant="outline" size="sm">
        <Link href={`/settings/projects/${project.id}`}>Öffnen</Link>
      </Button>
      {canManage && project.id !== "uguroezdamar" ? (
        <ActionForm action={unregisterProject} values={{ projectId: project.id }}>
          <Submit variant="ghost" confirm="Wirklich entfernen?">
            Entfernen
          </Submit>
        </ActionForm>
      ) : null}
    </li>
  );
}

/** /settings/projects: which repositories the agents may work on, and how they reach GitHub. */
export function ProjectsPage({ data, notice, error }: ProjectsPageProps) {
  const { projects, repositories, app, environments, canManage } = data;
  return (
    <Page title="Projekte" intro="Schreiben dürfen die Agenten nur in registrierten Projekten, auf eigenen Branches und nach den Berechtigungen des Projekts. In Projekten mit strenger Datenrichtlinie antworten nur Anbieter ohne Datenauswertung.">
      {notice ? <Notice>{notice}</Notice> : null}
      {error ? <Notice tone="error">{error}</Notice> : null}
      <Block title={`Projekte (${projects.value?.length ?? 0})`}>
        {projects.error ? <Notice tone="error">{projects.error}</Notice> : null}
        {projects.value?.length ? (
          <ul className={listBox}>
            {projects.value.map((project) => (
              <ProjectRow key={project.id} project={project} overview={environments.find((entry) => entry.projectId === project.id)} canManage={canManage} />
            ))}
          </ul>
        ) : projects.value ? (
          <Nothing>Noch kein Projekt registriert.</Nothing>
        ) : null}
      </Block>
      <Block title="GitHub-Verbindung">{app.value ? <GithubPanel app={app.value} canManage={canManage} /> : <Notice tone="error">{app.error}</Notice>}</Block>
      <Block title="Repository hinzufügen" hint="Alles, was die GitHub-Verbindung sieht. Sehen heißt noch nicht schreiben: Erst als Projekt arbeiten die Agenten darin.">
        {repositories.value ? <RepositoryList repositories={repositories.value} canManage={canManage} onAdd={registerProject} onRemove={unregisterProject} /> : <Notice tone="error">{repositories.error}</Notice>}
      </Block>
    </Page>
  );
}
