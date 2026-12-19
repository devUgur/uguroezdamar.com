import { ExternalLinkIcon } from "lucide-react";
import { EnvironmentDot, environmentLabel, hostOf, STAGE_LABEL } from "@/src/ui/environment";
import { listBox, Nothing, textLink } from "@/src/ui/parts";
import type { EnvironmentSlot, ProjectEnvironments } from "../types";

const STAGES = ["production", "dev"] as const;

function Address({ stage, slot }: { stage: (typeof STAGES)[number]; slot: EnvironmentSlot | undefined }) {
  return (
    <span className="flex min-w-0 items-center gap-2 text-sm">
      <span className="w-20 shrink-0 text-xs text-muted-foreground">{STAGE_LABEL[stage]}</span>
      <EnvironmentDot state={slot?.state} />
      {slot?.url ? (
        <a href={slot.url} target="_blank" rel="noreferrer" title={slot.url} className={`${textLink} min-w-0 truncate`}>
          {hostOf(slot.url)}
          <ExternalLinkIcon aria-hidden className="ml-1 inline size-3 align-baseline" />
        </a>
      ) : (
        <span className="truncate text-muted-foreground">{environmentLabel(slot?.state)}</span>
      )}
    </span>
  );
}

/**
 * Where the project runs (structure plan 3.5): production and dev of each app, as links. Everything else about the
 * environments (previews, commits, tickets a deployment brought) is in the part "Apps und Umgebungen".
 */
export function Addresses({ data }: { data: ProjectEnvironments | null }) {
  if (!data) return <Nothing>Die Adressen sind gerade nicht abrufbar.</Nothing>;
  if (!data.apps.length) return <Nothing>Noch keine App mit einer Adresse. Sobald GitHub ein Deployment meldet, steht sie hier.</Nothing>;
  return (
    <ul className={listBox}>
      {data.apps.map((app) => (
        <li key={app.id} className="grid items-center gap-x-4 gap-y-1.5 px-4 py-3 @2xl:grid-cols-[10rem_1fr_1fr]">
          <span className="truncate font-mono text-sm">{app.id}</span>
          {STAGES.map((stage) => (
            <Address key={stage} stage={stage} slot={app.environments.find((slot) => slot.stage === stage)} />
          ))}
        </li>
      ))}
    </ul>
  );
}
