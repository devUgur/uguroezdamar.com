import { Foldout } from "@/src/ui/Foldout";
import { Box, listBox, Meter } from "@/src/ui/parts";
import { usd } from "../../format";
import type { FilterOption, WorkLimits } from "../../types";
import { LimitsForm, type LimitValues } from "./LimitsForm";

const NONE: LimitValues = { dailyUsd: null, ticketUsd: null, maxParallel: null, version: 0 };

/** One project: what it spent today, and its own limits where it has some. */
function ProjectLimits({ project, limits, canManage }: { project: FilterOption; limits: WorkLimits; canManage: boolean }) {
  const own = limits.projects.find((entry) => entry.projectId === project.id) ?? NONE;
  const spent = limits.today.byProject?.[project.id] ?? 0;
  const parallel = own.maxParallel ?? limits.defaults.project.maxParallel;
  return (
    <Foldout
      summary={
        <span className="flex flex-wrap items-baseline justify-between gap-x-3 text-sm">
          {project.label}
          <span className="font-mono text-xs tabular-nums text-muted-foreground">
            heute {usd(spent)}
            {own.dailyUsd === null ? "" : ` von ${usd(own.dailyUsd)}`} · {parallel} {parallel === 1 ? "Ticket" : "Tickets"} gleichzeitig{own.version ? " · eigene Limits" : ""}
          </span>
        </span>
      }
    >
      <LimitsForm projectId={project.id} values={own} fallback={limits.defaults.project} canManage={canManage} />
    </Foldout>
  );
}

/** The owner's limits: for everything, and per project on top. */
export function OwnerLimits({ limits, projects, canManage }: { limits: WorkLimits; projects: FilterOption[]; canManage: boolean }) {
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
        <ul className={listBox}>
          {projects.map((project) => (
            <li key={project.id}>
              <ProjectLimits project={project} limits={limits} canManage={canManage} />
            </li>
          ))}
        </ul>
      ) : null}
    </div>
  );
}
