import { Badge } from "@ugur/ui";
import { ActionForm, Submit } from "@/src/ui/ActionForm";
import { Box, Dot, selectField, textLink } from "@/src/ui/parts";
import { removeSkill, saveSkillSteps, switchSkill } from "../actions";
import type { InstalledSkill, Named } from "../types";
import {
  countLabel,
  FindingList,
  RemovedList,
  sourceUrl,
  summaryLine,
} from "./Findings";

interface InstallCardProps {
  install: InstalledSkill;
  team: Named[];
  projects: Named[];
  steps: { id: string; label: string }[];
  canManage: boolean;
  /** For a view that loaded its data itself (the inspector): read it again after a change. */
  onChanged?: () => void;
}

const nameOf = (list: Named[], id: string | null, all: string) =>
  id ? (list.find((entry) => entry.id === id)?.name ?? id) : all;
const day = (seconds: number) =>
  new Date(seconds * 1000).toLocaleDateString("de-DE", {
    timeZone: "Europe/Berlin",
    dateStyle: "medium",
  });

/** Per step: follow the install, or switch it on or off there. The narrower setting wins. */
function StepSwitches({
  install,
  steps,
  canManage,
  onChanged,
}: Pick<InstallCardProps, "install" | "steps" | "canManage" | "onChanged">) {
  const changed = Object.keys(install.steps).length;
  return (
    <details>
      <summary className={summaryLine}>
        Je Schritt{" "}
        <span className="text-xs text-muted-foreground">
          {changed ? `${changed} abweichend` : "wie die Installation"}
        </span>
      </summary>
      <ActionForm
        action={saveSkillSteps}
        onSuccess={onChanged}
        values={{ installId: install.id }}
        className="mt-3 flex flex-col gap-3"
      >
        <div className="grid gap-x-4 gap-y-2 @2xl:grid-cols-2">
          {steps.map((step) => {
            const value = install.steps[step.id];
            return (
              <label
                key={step.id}
                className="flex items-center justify-between gap-3 text-sm"
              >
                <span className="min-w-0 truncate">{step.label}</span>
                <select
                  name={`step:${step.id}`}
                  defaultValue={value === undefined ? "" : value ? "on" : "off"}
                  disabled={!canManage}
                  className={`${selectField} w-36 shrink-0`}
                >
                  <option value="">wie die Installation</option>
                  <option value="on">an</option>
                  <option value="off">aus</option>
                </select>
              </label>
            );
          })}
        </div>
        {canManage ? (
          <div>
            <Submit variant="outline">Schritte speichern</Submit>
          </div>
        ) : null}
      </ActionForm>
    </details>
  );
}

/** One installed skill: what it is, where it comes from, for whom it applies, and its switches. */
export function InstallCard({
  install,
  team,
  projects,
  steps,
  canManage,
  onChanged,
}: InstallCardProps) {
  const { source, version } = install;
  return (
    <Box className="flex min-w-0 flex-col gap-3">
      <header className="flex items-start gap-3">
        <div className="min-w-0 flex-1">
          <h3 className="truncate font-mono text-sm font-medium">
            {install.name}
          </h3>
          <p className="mt-1 line-clamp-2 text-sm text-muted-foreground">
            {install.description}
          </p>
        </div>
        <Badge variant="outline">
          <Dot tone={install.enabled ? "good" : "quiet"} />
          {install.enabled ? "an" : "aus"}
        </Badge>
      </header>
      <p className="text-sm">
        Für{" "}
        <span className="font-medium">
          {nameOf(team, install.agentId, "alle Mitarbeiter")}
        </span>{" "}
        in{" "}
        <span className="font-medium">
          {nameOf(projects, install.projectId, "allen Projekten")}
        </span>
      </p>
      <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-1 text-sm">
        <dt className="text-muted-foreground">Quelle</dt>
        <dd className="min-w-0 truncate">
          <a
            href={sourceUrl(source, version.commit)}
            target="_blank"
            rel="noreferrer"
            className={`${textLink} font-mono text-xs`}
          >
            {source.owner}/{source.repo}
            {source.path ? `/${source.path}` : ""}
          </a>
        </dd>
        <dt className="text-muted-foreground">Stand</dt>
        <dd className="font-mono text-xs">
          {source.ref} @ {version.commit.slice(0, 7)}{" "}
          <span className="font-sans text-muted-foreground">
            · seit {day(install.createdAt)}
          </span>
        </dd>
        <dt className="text-muted-foreground">Lizenz</dt>
        <dd>{source.license ?? "keine angegeben"}</dd>
      </dl>
      <details>
        <summary className={summaryLine}>
          Prüfung{" "}
          <span className="text-xs text-muted-foreground">
            {countLabel(version.findings)}, {version.removed.length} entfernt
          </span>
        </summary>
        <div className="mt-2 flex flex-col gap-3">
          <FindingList findings={version.findings} />
          <RemovedList removed={version.removed} />
        </div>
      </details>
      <StepSwitches
        install={install}
        steps={steps}
        canManage={canManage}
        onChanged={onChanged}
      />
      {canManage ? (
        <div className="flex flex-wrap gap-2 border-t border-border/60 pt-3">
          <ActionForm
            action={switchSkill}
            onSuccess={onChanged}
            values={{
              installId: install.id,
              enabled: String(!install.enabled),
            }}
          >
            <Submit variant="outline">
              {install.enabled ? "Ausschalten" : "Einschalten"}
            </Submit>
          </ActionForm>
          <ActionForm
            action={removeSkill}
            onSuccess={onChanged}
            values={{ installId: install.id }}
          >
            <Submit variant="ghost" confirm="Wirklich entfernen?">
              Entfernen
            </Submit>
          </ActionForm>
        </div>
      ) : null}
    </Box>
  );
}
