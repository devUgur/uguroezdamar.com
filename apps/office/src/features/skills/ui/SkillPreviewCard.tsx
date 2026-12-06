"use client";

import { Badge } from "@ugur/ui";
import { ActionForm, Submit } from "@/src/ui/ActionForm";
import { Box, Labeled, Notice, selectField, textLink } from "@/src/ui/parts";
import { installSkill } from "../actions";
import type { Named, SkillPreview } from "../types";
import {
  countLabel,
  FindingList,
  RemovedList,
  sourceUrl,
  summaryLine,
} from "./Findings";

interface SkillPreviewCardProps {
  preview: Extract<SkillPreview, { kind: "skill" }>;
  /** What was pasted, stored with the source. */
  input: string;
  team: Named[];
  projects: Named[];
  agentId: string | null;
  projectId?: string | null;
  onInstalled: () => void;
}

const kb = (bytes: number) => `${Math.max(1, Math.round(bytes / 1024))} KB`;

/** One checked skill before it is installed: where it comes from, what was removed and found, and for whom it goes in. */
export function SkillPreviewCard({
  preview,
  input,
  team,
  projects,
  agentId,
  projectId = null,
  onInstalled,
}: SkillPreviewCardProps) {
  const { source, skill, findings } = preview;
  return (
    <Box className="flex flex-col gap-4">
      <header className="flex flex-col gap-1">
        <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
          <h3 className="font-mono text-sm font-medium">
            {skill.name || "ohne Namen"}
          </h3>
          <Badge variant={preview.blocked ? "destructive" : "outline"}>
            {preview.blocked ? "nicht installierbar" : countLabel(findings)}
          </Badge>
        </div>
        <p className="text-sm text-muted-foreground">{skill.description}</p>
      </header>
      <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-1 text-sm">
        <dt className="text-muted-foreground">Quelle</dt>
        <dd className="min-w-0 truncate">
          <a
            href={sourceUrl(source, source.commit)}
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
          {source.ref} @ {source.commit.slice(0, 7)}
        </dd>
        <dt className="text-muted-foreground">Lizenz</dt>
        <dd>{source.license ?? "keine angegeben"}</dd>
        <dt className="text-muted-foreground">Umfang</dt>
        <dd>
          {preview.files.length}{" "}
          {preview.files.length === 1 ? "Datei" : "Dateien"},{" "}
          {kb(preview.bytes)}
        </dd>
      </dl>

      {preview.blocked ? (
        <Notice tone="error">
          Die Prüfung hat kritische Befunde. Dieser Stand lässt sich nicht
          installieren.
        </Notice>
      ) : null}
      <section aria-label="Befunde" className="flex flex-col gap-2">
        <h4 className="font-sans text-xs font-medium tracking-normal text-muted-foreground">
          Befunde
        </h4>
        <FindingList findings={findings} />
      </section>
      {preview.removed.length ? (
        <details open={preview.removed.length <= 6}>
          <summary className={summaryLine}>
            Entfernt ({preview.removed.length})
          </summary>
          <div className="mt-2">
            <RemovedList removed={preview.removed} />
          </div>
        </details>
      ) : (
        <p className="text-sm text-muted-foreground">Nichts entfernt.</p>
      )}
      <details>
        <summary className={summaryLine}>
          Übernommene Dateien ({preview.files.length})
        </summary>
        <ul className="mt-2 flex flex-col gap-1 font-mono text-xs">
          {preview.files.map((file) => (
            <li key={file.path}>
              {file.path}{" "}
              <span className="text-muted-foreground">{kb(file.bytes)}</span>
            </li>
          ))}
        </ul>
      </details>

      {preview.blocked ? null : (
        <ActionForm
          action={installSkill}
          onSuccess={onInstalled}
          values={{
            source: JSON.stringify(source),
            contentHash: preview.contentHash,
            url: input,
          }}
          className="flex flex-col gap-3 border-t border-border/60 pt-3"
        >
          <div className="grid gap-3 @2xl:grid-cols-2">
            <Labeled label="Für">
              <select
                name="agentId"
                defaultValue={agentId ?? ""}
                className={selectField}
              >
                <option value="">Alle Mitarbeiter</option>
                {team.map((member) => (
                  <option key={member.id} value={member.id}>
                    {member.name}
                  </option>
                ))}
              </select>
            </Labeled>
            <Labeled label="In">
              <select
                name="projectId"
                defaultValue={projectId ?? ""}
                className={selectField}
              >
                <option value="">Allen Projekten</option>
                {projects.map((project) => (
                  <option key={project.id} value={project.id}>
                    {project.name}
                  </option>
                ))}
              </select>
            </Labeled>
          </div>
          <p className="text-xs text-muted-foreground">
            Installiert wird genau der Stand {source.commit.slice(0, 7)}. Neuere
            Stände bietet die Plattform später an; sie übernimmt nie selbst.
          </p>
          <div>
            <Submit>Installieren</Submit>
          </div>
        </ActionForm>
      )}
    </Box>
  );
}
