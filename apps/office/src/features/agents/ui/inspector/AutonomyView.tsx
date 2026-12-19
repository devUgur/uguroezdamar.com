"use client";

import Link from "next/link";
import { MODE } from "@/src/lib/mode";
import { projectFile, withScope } from "@/src/lib/scope";
import type { OfficeScope, PolicyCatalog, ThreadProject } from "../../types";
import { LEVEL_HINT, LEVEL_LABEL } from "../office/autonomy";
import { groupTitle, Panel } from "./frame";

interface AutonomyViewProps {
  scope: OfficeScope;
  projects: ThreadProject[];
  policies: PolicyCatalog | null;
  canManage: boolean;
  onBack: () => void;
}

const link = "underline underline-offset-2 hover:text-foreground";

/**
 * What runs without Ugur, per project: its mode and the level behind it. Shown here, changed elsewhere (structure plan
 * 3.5): the mode in the project's file, the level, while the mode is off, under Berechtigungen.
 */
export function AutonomyView({ scope, projects, policies, canManage, onBack }: AutonomyViewProps) {
  const shown = policies?.projects.filter((entry) => !scope || entry.projectId === scope) ?? [];
  const hard = policies?.classes.filter((rule) => rule.hard) ?? [];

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
                  <span className="shrink-0 text-sm">{follows ? MODE[follows].label : `Aus · ${LEVEL_LABEL[entry.level]}`}</span>
                </div>
                <p className="text-xs text-muted-foreground">
                  {follows ? `${MODE[follows].hint} ${MODE[follows].yours} Stufe dahinter: ${LEVEL_LABEL[entry.level]}.` : LEVEL_HINT[entry.level]}
                </p>
                {scope ? (
                  <p className="text-xs">
                    <span className="text-muted-foreground">Läuft allein: </span>
                    {automatic.length ? automatic.map((rule) => rule.label).join(", ") : "nur Lesen, Prüfen und Aufgaben anlegen"}
                  </p>
                ) : null}
                <p className="flex flex-wrap gap-x-3 gap-y-1 text-xs text-muted-foreground">
                  <Link href={projectFile(entry.projectId)} prefetch={false} className={link}>
                    Betriebsart ändern
                  </Link>
                  {follows ? null : (
                    <Link href={withScope("/settings/autonomy", entry.projectId)} prefetch={false} className={link}>
                      Stufe ändern
                    </Link>
                  )}
                </p>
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
