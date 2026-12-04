"use client";

import Link from "next/link";
import { useEffect, useState, type ReactNode } from "react";
import { Skeleton } from "@ugur/ui";
import type { AgentPanelProps } from "@/src/ui/agentPanels";
import { textLink } from "@/src/ui/parts";
import { loadAgentSkills } from "../actions";
import type { Named, SkillsOverview } from "../types";
import { InstallCard } from "./InstallCard";
import { SkillImport } from "./SkillImport";

type Loaded = { data: SkillsOverview; projects: Named[]; canManage: boolean };

function Part({
  title,
  hint,
  children,
}: {
  title: string;
  hint?: ReactNode;
  children: ReactNode;
}) {
  return (
    <section aria-label={title} className="flex min-w-0 flex-col gap-2">
      <div className="flex flex-col gap-0.5">
        <h3 className="font-sans text-sm font-semibold tracking-normal">
          {title}
        </h3>
        {hint ? <p className="text-xs text-muted-foreground">{hint}</p> : null}
      </div>
      {children}
    </section>
  );
}

/**
 * The skills tab of an agent in the inspector (ADR 0068, O7b): what reaches this agent, the same cards as on
 * /settings/skills, and adding one for it. It loads its own data and loads again after every change.
 */
export function AgentSkills({
  agentId,
  agentName,
  projectId,
  canManage,
}: AgentPanelProps) {
  const [loaded, setLoaded] = useState<Loaded | null>(null);
  const [failed, setFailed] = useState<string | null>(null);
  const [reload, setReload] = useState(0);
  const again = () => setReload((count) => count + 1);

  useEffect(() => {
    let cancelled = false;
    loadAgentSkills(agentId).then(
      (answer) => !cancelled && setLoaded(answer),
      (error: unknown) =>
        !cancelled &&
        setFailed(
          error instanceof Error
            ? error.message
            : "Skills konnten nicht geladen werden.",
        ),
    );
    return () => {
      cancelled = true;
    };
  }, [agentId, reload]);

  if (!loaded)
    return failed ? (
      <p className="text-sm text-destructive">{failed}</p>
    ) : (
      <Skeleton className="h-32 w-full" />
    );
  const { data, projects } = loaded;
  const team = [{ id: agentId, name: agentName }];
  const manage = canManage && loaded.canManage;
  const builtin = data.builtin;

  return (
    <div className="flex flex-col gap-6">
      <Part
        title={`Installiert (${data.installs.length})`}
        hint="Auch die Skills, die für alle Mitarbeiter gelten."
      >
        {data.installs.length ? (
          <ul className="flex flex-col gap-3">
            {data.installs.map((install) => (
              <li key={install.id}>
                <InstallCard
                  install={install}
                  team={team}
                  projects={projects}
                  steps={data.steps}
                  canManage={manage}
                  onChanged={again}
                />
              </li>
            ))}
          </ul>
        ) : (
          <p className="text-sm text-muted-foreground">
            Für {agentName} ist noch kein Skill installiert.
          </p>
        )}
      </Part>

      {manage ? (
        <Part
          title="Skill hinzufügen"
          hint="Prüfen liest den Skill und zeigt die Befunde; installiert wird erst mit deinem Klick."
        >
          <SkillImport
            team={team}
            projects={projects}
            agentId={agentId}
            projectId={projectId}
            onInstalled={again}
          />
        </Part>
      ) : null}

      {builtin.length ? (
        <Part
          title={`Eingebaut (${builtin.length})`}
          hint="Gehören zur Plattform und haben bei gleichem Namen Vorrang."
        >
          <ul className="flex flex-col gap-2 text-sm">
            {builtin.map((skill) => (
              <li key={skill.id} className="flex flex-col">
                <span className="font-mono text-xs">{skill.id}</span>
                <span className="text-muted-foreground">
                  {skill.description}
                </span>
              </li>
            ))}
          </ul>
        </Part>
      ) : null}

      <p className="text-xs text-muted-foreground">
        Alle Skills aller Mitarbeiter:{" "}
        <Link href="/settings/skills" className={textLink}>
          Einstellungen → Skills
        </Link>
      </p>
    </div>
  );
}
