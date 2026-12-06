import Link from "next/link";
import { ArrowLeftIcon, GitCommitHorizontalIcon, KanbanSquareIcon, MessageSquareIcon } from "lucide-react";
import { Button } from "@ugur/ui";
import { ActionForm, Submit } from "@/src/ui/ActionForm";
import { Block, Notice, Page } from "@/src/ui/parts";
import { startProjectChat } from "../actions";
import type { ProjectDetail, ProjectTab } from "../queries";
import type { Project } from "../types";
import { Knowledge } from "./Knowledge";
import { OverviewTab } from "./OverviewTab";
import { PlanningTab } from "./PlanningTab";
import { ProjectTabs } from "./ProjectTabs";
import { RepositoriesTab } from "./RepositoriesTab";
import { SettingsTab } from "./SettingsTab";

function Actions({ project, canManage }: { project: Project; canManage: boolean }) {
  return (
    <>
      <Button asChild variant="outline" size="sm">
        <Link href="/settings/projects">
          <ArrowLeftIcon />
          Alle Projekte
        </Link>
      </Button>
      <Button asChild variant="outline" size="sm">
        <Link href={`/?project=${project.id}&view=board`}>
          <KanbanSquareIcon />
          Tafel
        </Link>
      </Button>
      {project.repo ? (
        <Button asChild variant="outline" size="sm">
          <Link href={`/settings/projects/${project.id}/history`}>
            <GitCommitHorizontalIcon />
            Verlauf
          </Link>
        </Button>
      ) : null}
      {canManage ? (
        <ActionForm action={startProjectChat} values={{ projectId: project.id }}>
          <Submit size="sm">
            <MessageSquareIcon />
            Chat starten
          </Submit>
        </ActionForm>
      ) : null}
    </>
  );
}

function intro(project: Project): string {
  const repositories = project.repositories.length;
  const where = repositories > 1 ? `${repositories} Repositories` : (project.repo ?? "ohne Repository");
  return `${where} · ${project.visibility === "private" ? "privat" : "öffentlich"} · Ziel ${project.defaultBranch}`;
}

function Body({ tab, project, data }: { tab: ProjectTab; project: Project; data: ProjectDetail }) {
  switch (tab) {
    case "repositories":
      return <RepositoriesTab project={project} connections={data.connections} canManage={data.canManage} />;
    case "planning":
      return <PlanningTab project={project} data={data} />;
    case "knowledge":
      return (
        <Block
          title="Wissen & Gedächtnis"
          hint="Was die Agenten über dieses Projekt wissen: Dokumentation, Entscheidungen, erledigte Aufgaben."
          aside={
            <Button asChild variant="outline" size="sm">
              <Link href={`/settings/projects/${project.id}/graph`}>Wissensgraph</Link>
            </Button>
          }
        >
          <Knowledge projectId={project.id} data={data} />
        </Block>
      );
    case "settings":
      return <SettingsTab project={project} canManage={data.canManage} />;
    default:
      return <OverviewTab project={project} data={data} />;
  }
}

/** /settings/projects/[id]: one project in parts (`?tab=`): overview, repositories, planning, knowledge, settings. */
export function ProjectPage({ data, tab }: { data: ProjectDetail; tab: ProjectTab }) {
  const { project, error } = data;
  const backlog = data.tasks.filter((task) => task.status !== "done").length;
  return (
    <Page
      title={project ? (project.key ? `${project.name} · ${project.key}` : project.name) : "Projekt"}
      intro={project ? intro(project) : undefined}
      actions={project ? <Actions project={project} canManage={data.canManage} /> : null}
    >
      {error ? <Notice tone="error">{error}</Notice> : null}
      {project ? (
        <>
          <ProjectTabs projectId={project.id} active={tab} counts={{ repositories: project.repositories.length, planning: backlog }} />
          <Body tab={tab} project={project} data={data} />
        </>
      ) : null}
    </Page>
  );
}
