"use client";

import Link from "next/link";
import { useTransition } from "react";
import { CheckIcon, HandIcon, LockIcon, MinusIcon } from "lucide-react";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue, toast } from "@ugur/ui";
import { LEVEL, LEVELS, permissionsIn, writes, type Level, type ProjectPermissions } from "@/src/lib/permissions";
import { withScope } from "@/src/lib/scope";
import { setAgentLimit } from "../../actions";
import type { OfficeScope, PolicyCatalog, ThreadProject } from "../../types";
import { groupTitle } from "../inspector/frame";

interface PermissionsPanelProps {
  /** The agent behind the person: every developer is "developer". */
  agentId: string;
  name: string;
  /** Said where one setting is for several people, e.g. every developer at every seat. */
  shared?: string;
  scope: OfficeScope;
  projects: ThreadProject[];
  policies: PolicyCatalog | null;
  canManage: boolean;
  onChanged: () => void;
}

/** The selects need a value for "no limit". */
const NONE = "none";
type Save = (work: () => Promise<{ ok: boolean; error?: string }>, done: string) => void;

/**
 * What one employee may do without the owner, project by project: the level of the project is the frame for the whole
 * team, a limit narrows it for this employee only. The limits are set here and nowhere else; the level of a project is
 * shown and changed under Berechtigungen (structure plan 3.5). The lists say what follows.
 */
export function PermissionsPanel({ agentId, name, shared, scope, projects, policies, canManage, onChanged }: PermissionsPanelProps) {
  const [pending, startTransition] = useTransition();
  if (!policies) return <p className="text-sm text-muted-foreground">Die Regeln sind gerade nicht lesbar.</p>;
  if (!writes(policies, agentId)) {
    return <p className="text-sm text-muted-foreground">{name} liest, prüft und legt Aufgaben an. Das ändert nichts außerhalb des Office und braucht deshalb nie eine Freigabe.</p>;
  }

  const save: Save = (work, done) =>
    startTransition(async () => {
      const result = await work();
      if (!result.ok) toast.error(result.error ?? "Konnte nicht gespeichert werden.");
      else {
        toast.success(done);
        onChanged();
      }
    });
  const general = policies.limits?.find((limit) => limit.agentId === agentId && limit.projectId === null) ?? null;
  const shown = projects.filter((project) => !scope || project.id === scope);
  const locked = !canManage || pending;

  return (
    <div className="flex flex-col gap-5">
      <p className="text-sm text-muted-foreground">
        Die Stufe eines Projekts gilt für das ganze Team. Für {name} kannst du sie enger ziehen, nie weiter. Was nicht allein läuft, kommt als Freigabe zu dir.
        {shared ? ` ${shared}` : ""}
      </p>

      <section className="flex items-center justify-between gap-3">
        <div className="min-w-0">
          <h3 className="font-sans text-sm font-medium">Grenze in allen Projekten</h3>
          <p className="text-xs text-muted-foreground">{general ? `Höchstens „${LEVEL[general.level].label}“, wo das Projekt mehr erlaubt.` : "Keine: es gilt die Stufe des jeweiligen Projekts."}</p>
        </div>
        <LimitSelect
          label={`Grenze von ${name} in allen Projekten`}
          value={general?.level ?? null}
          none="Keine"
          disabled={locked}
          onChange={(level) => save(() => setAgentLimit(agentId, null, level, general?.version ?? 0), level ? `Grenze: ${LEVEL[level].label}.` : "Grenze entfernt.")}
        />
      </section>

      {shown.length ? null : <p className="text-sm text-muted-foreground">Kein Projekt in diesem Bereich.</p>}
      {shown.map((project) => {
        const here = permissionsIn(policies, agentId, project.id);
        const own = policies.limits?.find((limit) => limit.agentId === agentId && limit.projectId === project.id) ?? null;
        if (!here) return null;
        return (
          <section key={project.id} aria-label={project.name} className="flex flex-col gap-3 rounded-lg border border-border bg-card p-3">
            <div className="flex items-baseline justify-between gap-3">
              <h3 className="min-w-0 truncate font-sans text-sm font-medium">{project.name}</h3>
              <span className="shrink-0 text-xs text-muted-foreground">
                gilt hier: <span className="font-medium text-foreground">{LEVEL[here.level].label}</span>
              </span>
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div className="flex min-w-0 flex-col gap-1 text-xs text-muted-foreground">
                Stufe des Projekts
                <span className="flex h-9 flex-wrap items-center gap-x-2 text-sm text-foreground">
                  {LEVEL[here.projectLevel].label}
                  <Link href={withScope("/settings/autonomy", project.id)} prefetch={false} className="text-xs text-muted-foreground underline underline-offset-2 hover:text-foreground">
                    unter Berechtigungen
                  </Link>
                </span>
              </div>
              <label className="flex min-w-0 flex-col gap-1 text-xs text-muted-foreground">
                Grenze nur hier
                <LimitSelect
                  label={`Grenze von ${name} in ${project.name}`}
                  value={own?.level ?? null}
                  none={general ? "Wie überall" : "Keine"}
                  disabled={locked}
                  onChange={(level) => save(() => setAgentLimit(agentId, project.id, level, own?.version ?? 0), level ? `Grenze in ${project.name}: ${LEVEL[level].label}.` : "Grenze entfernt.")}
                />
              </label>
            </div>
            {here.limitedBy ? <p className="text-xs text-muted-foreground">Das Projekt steht auf „{LEVEL[here.projectLevel].label}“; {name} ist {here.limitedBy === "project" ? "hier" : "überall"} enger gefasst.</p> : null}
            <Rules permissions={here} />
          </section>
        );
      })}
      {canManage ? null : <p className="text-xs text-muted-foreground">Ändern darf nur der Owner.</p>}
    </div>
  );
}

function LimitSelect({ label, value, none, disabled, onChange }: { label: string; value: Level | null; none?: string; disabled: boolean; onChange: (level: Level | null) => void }) {
  return (
    <Select value={value ?? NONE} onValueChange={(next) => onChange(next === NONE ? null : (next as Level))} disabled={disabled}>
      <SelectTrigger className="h-9 w-full min-w-32 rounded-md px-3 text-sm text-foreground" aria-label={label}>
        <SelectValue>{value ? LEVEL[value].label : none}</SelectValue>
      </SelectTrigger>
      <SelectContent>
        {none ? <SelectItem value={NONE}>{none}</SelectItem> : null}
        {LEVELS.map((level) => (
          <SelectItem key={level} value={level}>
            {LEVEL[level].label}
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
  );
}

/** What follows from the level: alone, with an approval, always with one, and what the platform adds. */
function Rules({ permissions }: { permissions: ProjectPermissions }) {
  const groups = [
    { title: "Allein", icon: CheckIcon, items: permissions.alone },
    { title: "Mit deiner Freigabe", icon: HandIcon, items: permissions.asks },
    { title: "Immer mit deiner Freigabe, auf jeder Stufe", icon: LockIcon, items: permissions.always },
  ].filter((group) => group.items.length);
  return (
    <div className="flex flex-col gap-2.5">
      {groups.map(({ title, icon: Icon, items }) => (
        <div key={title} className="flex flex-col gap-1">
          <h4 className={groupTitle}>{title}</h4>
          <ul className="flex flex-col gap-0.5 text-sm">
            {items.map((item) => (
              <li key={item} className="flex items-start gap-2">
                <Icon aria-hidden className="mt-0.5 size-3.5 shrink-0 text-muted-foreground" />
                {item}
              </li>
            ))}
          </ul>
        </div>
      ))}
      {permissions.automations.map((rule) => (
        <p key={rule.id} className="flex items-start gap-2 border-t border-border pt-2.5 text-sm">
          {rule.on ? <CheckIcon aria-hidden className="mt-0.5 size-3.5 shrink-0 text-muted-foreground" /> : <MinusIcon aria-hidden className="mt-0.5 size-3.5 shrink-0 text-muted-foreground" />}
          <span>
            {rule.label}
            {rule.on ? "" : ": hier nicht."}
            {rule.note ? <span className="block text-xs text-muted-foreground">{rule.note}</span> : null}
          </span>
        </p>
      ))}
    </div>
  );
}
