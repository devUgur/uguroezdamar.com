import Link from "next/link";
import { CheckIcon } from "lucide-react";
import { cn } from "@ugur/core";
import { ALWAYS_YOURS, MODE, MODES, OWNER_MERGES } from "@/src/lib/mode";
import { LEVEL } from "@/src/lib/permissions";
import { withScope } from "@/src/lib/scope";
import { ago } from "@/src/lib/time";
import { ActionForm, InstantChoice } from "@/src/ui/ActionForm";
import { Nothing, Notice, textLink } from "@/src/ui/parts";
import { setProjectMode } from "../mode-actions";
import type { ProjectRun } from "../types";

interface ProjectModeProps {
  /** Null when the agent API does not know the mode yet. */
  run: ProjectRun | null;
  projectId: string;
  canManage: boolean;
}

/**
 * How this project runs (ADR 0071, structure plan S1): off, guided or autonomous, picked here (the card of the project
 * in the office offers the same choice as a shortcut). Below
 * it, what the choice never changes, and what the platform last did by itself or why it stopped.
 */
export function ProjectMode({ run, projectId, canManage }: ProjectModeProps) {
  if (!run) return <Nothing>Diese Agenten-API kennt die Betriebsart noch nicht.</Nothing>;
  return (
    <div className="flex flex-col gap-3">
      <ActionForm action={setProjectMode} values={{ projectId }} aria-label="Betriebsart wählen" className="grid gap-3 @2xl:grid-cols-3">
        {MODES.map((mode) => {
          const chosen = run.mode === mode;
          return (
            <InstantChoice
              key={mode}
              name="mode"
              value={mode}
              chosen={chosen}
              disabled={!canManage}
              className={cn(
                "flex min-w-0 flex-col gap-1 rounded-lg border p-4 text-left transition-colors focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none disabled:cursor-not-allowed disabled:opacity-70",
                chosen ? "border-ring bg-card" : "border-border/60 bg-card/60 hover:border-border",
              )}
            >
              <span className="flex items-center justify-between gap-2 text-sm font-semibold">
                {MODE[mode].label}
                {chosen ? <CheckIcon aria-hidden className="size-4" /> : null}
              </span>
              <span className="text-sm">{MODE[mode].hint}</span>
              <span className="text-xs text-muted-foreground">{MODE[mode].yours}</span>
            </InstantChoice>
          );
        })}
      </ActionForm>
      {run.pausedReason ? (
        <Notice tone="error">
          {run.pausedReason} Wähle „{MODE[run.mode].label}“ erneut, um es wieder einzuschalten.
        </Notice>
      ) : run.mode !== "off" && run.lastNote ? (
        <p className="text-sm">
          <span className="text-muted-foreground">Zuletzt{run.lastTickAt ? ` (${ago(run.lastTickAt)})` : ""}: </span>
          {run.lastNote}
        </p>
      ) : null}
      <p className="text-xs text-muted-foreground">
        {run.ownerMerges ? `${OWNER_MERGES} ` : null}
        {ALWAYS_YOURS}
        {run.autonomy ? ` Stufe dahinter: ${LEVEL[run.autonomy].label}. ` : " "}
        <Link href={withScope("/settings/autonomy", projectId)} className={textLink}>
          Erweitert: Fristen und Grenzen je Mitarbeiter
        </Link>
      </p>
      {canManage ? null : <p className="text-xs text-muted-foreground">Ändern darf nur der Owner.</p>}
    </div>
  );
}
