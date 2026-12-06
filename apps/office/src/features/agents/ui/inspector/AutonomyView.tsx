"use client";

import Link from "next/link";
import { useTransition } from "react";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue, toast } from "@ugur/ui";
import { MODE } from "@/src/lib/mode";
import { setProjectAutonomy } from "../../actions";
import type { AutonomyLevel, OfficeScope, PolicyCatalog, ThreadProject } from "../../types";
import { LEVEL_HINT, LEVEL_LABEL } from "../office/autonomy";
import { groupTitle, Panel } from "./frame";

interface AutonomyViewProps {
  scope: OfficeScope;
  projects: ThreadProject[];
  policies: PolicyCatalog | null;
  canManage: boolean;
  onChanged: () => void;
  onBack: () => void;
}

/**
 * What runs without Ugur, per project: its mode (set on the project's page, structure plan S1) and the level behind it.
 * The level is his to set only while the mode is off; otherwise it follows the mode.
 */
export function AutonomyView({ scope, projects, policies, canManage, onChanged, onBack }: AutonomyViewProps) {
  const [pending, startTransition] = useTransition();
  const shown = policies?.projects.filter((entry) => !scope || entry.projectId === scope) ?? [];
  const hard = policies?.classes.filter((rule) => rule.hard) ?? [];

  function change(projectId: string, level: AutonomyLevel, version: number) {
    startTransition(async () => {
      const result = await setProjectAutonomy(projectId, level, version);
      if (!result.ok) toast.error(result.error ?? "Autonomie konnte nicht gespeichert werden.");
      else {
        toast.success(`Autonomie: ${LEVEL_LABEL[level]}.`);
        onChanged();
      }
    });
  }

  return (
    <Panel title="Berechtigungen" kicker="Was ohne dich laufen darf, je Projekt" onBack={onBack}>
      {!policies ? <p className="text-sm text-muted-foreground">Die Regeln sind gerade nicht lesbar.</p> : null}
      {policies && !shown.length ? <p className="text-sm text-muted-foreground">Keine Projekte in diesem Bereich.</p> : null}
      {policies
        ? shown.map((entry) => {
            const name = projects.find((project) => project.id === entry.projectId)?.name ?? entry.projectId;
            const follows = entry.mode && entry.mode !== "off" ? entry.mode : null;
            const automatic = policies.classes.filter((rule) => rule.id !== "read" && rule.id !== "work" && rule.levels[entry.level] === "allow");
            return (
              <section key={entry.projectId} aria-label={name} className="flex flex-col gap-2 rounded-lg border border-border bg-card p-3">
                <div className="flex items-center justify-between gap-3">
                  <h3 className="min-w-0 truncate font-sans text-sm font-medium">{name}</h3>
                  {follows ? (
                    <span className="shrink-0 text-sm">{MODE[follows].label}</span>
                  ) : (
                  <Select value={entry.level} onValueChange={(next) => change(entry.projectId, next as AutonomyLevel, entry.version)} disabled={!canManage || pending}>
                    <SelectTrigger className="h-9 w-40 rounded-md px-3" aria-label={`Autonomie von ${name}`}>
                      <SelectValue>{LEVEL_LABEL[entry.level]}</SelectValue>
                    </SelectTrigger>
                    <SelectContent>
                      {policies.levels.map((option) => (
                        <SelectItem key={option} value={option}>
                          {LEVEL_LABEL[option]}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                  )}
                </div>
                <p className="text-xs text-muted-foreground">
                  {follows ? `${MODE[follows].hint} ${MODE[follows].yours} Stufe dahinter: ${LEVEL_LABEL[entry.level]}.` : `${entry.mode ? "Betriebsart Aus. " : ""}${LEVEL_HINT[entry.level]}`}{" "}
                  <Link href={`/settings/projects/${entry.projectId}`} prefetch={false} className="underline underline-offset-2 hover:text-foreground">
                    Betriebsart ändern
                  </Link>
                </p>
                {scope ? (
                  <p className="text-xs">
                    <span className="text-muted-foreground">Läuft allein: </span>
                    {automatic.length ? automatic.map((rule) => rule.label).join(", ") : "nur Lesen, Prüfen und Aufgaben anlegen"}
                  </p>
                ) : null}
              </section>
            );
          })
        : null}
      {hard.length ? (
        <section className="flex flex-col gap-1 text-xs">
          <h3 className={groupTitle}>Immer mit deiner Freigabe</h3>
          <p>{hard.map((rule) => rule.label).join(", ")}</p>
        </section>
      ) : null}
      {canManage ? null : <p className="text-xs text-muted-foreground">Nur der Owner kann Betriebsart und Stufe ändern.</p>}
    </Panel>
  );
}
