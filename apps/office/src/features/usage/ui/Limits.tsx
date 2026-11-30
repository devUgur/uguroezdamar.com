import { Input } from "@ugur/ui";
import { ActionForm, Submit } from "@/src/ui/ActionForm";
import { Box, Labeled, Meter, Nothing } from "@/src/ui/parts";
import { saveLimits } from "../actions";
import { usd } from "../format";
import type { FilterOption, WorkLimits } from "../types";

interface LimitValues {
  dailyUsd: number | null;
  ticketUsd: number | null;
  maxParallel: number | null;
  version: number;
}

interface LimitsFormProps {
  /** Empty: for everything. */
  projectId: string;
  values: LimitValues;
  fallback: { dailyUsd: number | null; ticketUsd: number | null; maxParallel: number };
  canManage: boolean;
}

function LimitsForm({ projectId, values, fallback, canManage }: LimitsFormProps) {
  const number = (name: "dailyUsd" | "ticketUsd" | "maxParallel", label: string, step: string) => (
    <Labeled label={label}>
      <Input type="number" name={name} min={0} step={step} defaultValue={values[name] ?? ""} placeholder={fallback[name] === null ? "kein eigenes" : String(fallback[name])} disabled={!canManage} className="h-9" />
    </Labeled>
  );
  return (
    <ActionForm action={saveLimits} values={{ projectId, version: values.version }} className="grid items-end gap-3 @xl:grid-cols-[1fr_1fr_1fr_auto]" aria-label={projectId ? `Limits von ${projectId}` : "Limits für alle Projekte"}>
      {number("dailyUsd", "Je Tag ($)", "0.5")}
      {number("ticketUsd", "Je Ticket ($)", "0.1")}
      {number("maxParallel", "Tickets gleichzeitig", "1")}
      {canManage ? <Submit className="h-9">Speichern</Submit> : null}
    </ActionForm>
  );
}

const NONE: LimitValues = { dailyUsd: null, ticketUsd: null, maxParallel: null, version: 0 };

/** The owner's limits: for everything, and per project on top. */
export function Limits({ limits, projects, canManage }: { limits: WorkLimits | null; projects: FilterOption[]; canManage: boolean }) {
  if (!limits) return <Nothing>Die Limits sind gerade nicht lesbar.</Nothing>;
  const { tenant, defaults, today } = limits;
  const daily = tenant.dailyUsd ?? defaults.tenant.dailyUsd;
  const parallel = tenant.maxParallel ?? defaults.tenant.maxParallel;
  const share = daily > 0 ? today.spentUsd / daily : 1;
  return (
    <div className="flex flex-col gap-3">
      <Box className="flex flex-col gap-4">
        <div className="flex flex-col gap-2">
          <p className="flex flex-wrap justify-between gap-2 text-sm">
            <span>
              Heute {usd(today.spentUsd)} von {usd(daily)}
            </span>
            <span className="text-muted-foreground">
              {today.runningTickets} von {parallel} Tickets laufen
            </span>
          </p>
          <Meter label="Verbrauch heute" share={share} warn={share >= 0.8} />
        </div>
        <LimitsForm projectId="" values={tenant} fallback={defaults.tenant} canManage={canManage} />
      </Box>
      {projects.length ? (
        <details className="rounded-lg border border-border/60 bg-card/60">
          <summary className="cursor-pointer px-4 py-3 text-sm font-medium">Eigene Limits je Projekt</summary>
          <ul className="divide-y divide-border/60 border-t border-border/60">
            {projects.map((project) => (
              <li key={project.id} className="flex flex-col gap-2 p-4">
                <span className="text-sm">{project.label}</span>
                <LimitsForm projectId={project.id} values={limits.projects.find((entry) => entry.projectId === project.id) ?? NONE} fallback={defaults.project} canManage={canManage} />
              </li>
            ))}
          </ul>
        </details>
      ) : null}
    </div>
  );
}
