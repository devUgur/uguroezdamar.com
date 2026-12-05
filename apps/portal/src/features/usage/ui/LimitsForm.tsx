import { saveLimits } from "../actions";
import { usd } from "../format";
import type { WorkLimits } from "../types";

interface LimitsFormProps {
  limits: WorkLimits | null;
  canManage: boolean;
}

interface FieldProps {
  name: string;
  label: string;
  hint: string;
  value: number | null;
  fallback: number;
  step: string;
  disabled: boolean;
}

function Field({ name, label, hint, value, fallback, step, disabled }: FieldProps) {
  return (
    <label className="flex flex-col gap-1 text-sm">
      <span className="font-medium">{label}</span>
      <input
        type="number"
        name={name}
        min={0}
        step={step}
        defaultValue={value ?? ""}
        placeholder={String(fallback)}
        disabled={disabled}
        className="rounded-md border border-input bg-background px-3 py-2 tabular-nums focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-60"
      />
      <span className="text-xs text-muted-foreground">{hint}</span>
    </label>
  );
}

/** The owner's limits for all projects: money per day and per ticket, and how many tickets run at the same time. */
export function LimitsForm({ limits, canManage }: LimitsFormProps) {
  if (!limits) return <p className="text-sm text-muted-foreground">Limits are not available: the agent API did not answer.</p>;
  const { tenant, defaults, today, projects } = limits;
  const daily = tenant.dailyUsd ?? defaults.tenant.dailyUsd;
  const parallel = tenant.maxParallel ?? defaults.tenant.maxParallel;
  return (
    <div className="flex flex-col gap-4 rounded-lg border border-border p-4">
      <p className="text-sm text-muted-foreground">
        Today: {usd(today.spentUsd)} of {usd(daily)} spent, {today.runningTickets} of {parallel} tickets running. A reached limit stops new model calls and new tickets; runs on your own machine through a subscription cost nothing here.
      </p>
      <form action={saveLimits} className="grid gap-4 md:grid-cols-[1fr_1fr_1fr_auto] md:items-start">
        <input type="hidden" name="version" value={tenant.version} />
        <Field name="dailyUsd" label="Daily budget, all projects ($)" hint="Empty uses the default." value={tenant.dailyUsd} fallback={defaults.tenant.dailyUsd} step="0.5" disabled={!canManage} />
        <Field name="ticketUsd" label="Budget per ticket ($)" hint="All runs of one ticket together." value={tenant.ticketUsd} fallback={defaults.tenant.ticketUsd} step="0.1" disabled={!canManage} />
        <Field name="maxParallel" label="Tickets at the same time" hint="Per project it is one, unless set otherwise." value={tenant.maxParallel} fallback={defaults.tenant.maxParallel} step="1" disabled={!canManage} />
        {canManage ? (
          <button type="submit" className="rounded-md border border-border px-4 py-2 text-sm transition-colors hover:bg-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring md:mt-6">
            Save limits
          </button>
        ) : null}
      </form>
      {projects.length ? (
        <ul className="flex flex-col gap-1 text-xs text-muted-foreground">
          {projects.map((project) => (
            <li key={project.projectId}>
              {project.projectId}: {project.dailyUsd === null ? "no own daily budget" : `${usd(project.dailyUsd)} per day`}, {project.ticketUsd === null ? "default ticket budget" : `${usd(project.ticketUsd)} per ticket`}, {project.maxParallel ?? defaults.project.maxParallel} at the same time
            </li>
          ))}
        </ul>
      ) : null}
    </div>
  );
}
