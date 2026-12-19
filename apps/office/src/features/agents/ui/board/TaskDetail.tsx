"use client";

import { useTransition } from "react";
import { Button, Field, FieldLabel, Select, SelectContent, SelectGroup, SelectItem, SelectTrigger, SelectValue, toast } from "@ugur/ui";
import { openThread, ThreadLink } from "../chat/ThreadLink";
import { startDelivery, startTask, startTaskReview, updateTask } from "../../actions";
import type { AgentSummary, OfficeDelivery, OfficeTask, TaskPatch } from "../../types";
import { AcceptancePanel } from "./AcceptancePanel";
import { DeliveryProgress } from "./DeliveryProgress";
import { STATUS_LABEL } from "./board";
import { TaskClaims } from "./TaskClaims";
import { TaskEnvironments } from "./TaskEnvironments";
import { TaskTimeline } from "./TaskTimeline";
import { useTaskEnvironments } from "./useTaskEnvironments";
import { PRIORITIES, PRIORITY_LABEL } from "./filter";
import { MOVES } from "./transitions";

interface TaskDetailProps {
  task: OfficeTask;
  agents: AgentSummary[];
  /** The task's latest way through the team, if it has one. */
  delivery: OfficeDelivery | null;
  /** Reloads the board after a change. */
  onChanged: () => void;
}

const UNASSIGNED = "__none";
const VERDICT: Record<string, string> = { pass: "bestanden", changes_requested: "Nacharbeit nötig", needs_human: "braucht dich" };

/** One task on the board: what it is about and everything Ugur can do with it, each step checked again by the API. */
export function TaskDetail({ task, agents, delivery, onChanged }: TaskDetailProps) {
  const [pending, startTransition] = useTransition();
  const deployed = useTaskEnvironments(task.id, task.updatedAt);

  function run(work: () => Promise<{ ok: boolean; error?: string; threadId?: string }>, success: string) {
    startTransition(async () => {
      const result = await work();
      if (!result.ok) {
        toast.error(result.error ?? "Aktion fehlgeschlagen.");
        return;
      }
      toast.success(success);
      onChanged();
      if (result.threadId) openThread(result.threadId);
    });
  }
  const patch = (change: TaskPatch, success: string) => run(() => updateTask(task.id, change), success);
  // Without an assignment the ticket shows the role it was planned for: the team's code step goes to it (O3).
  const planned = task.agent ? null : (agents.find((agent) => agent.id === task.role) ?? null);
  const assigned = task.agent ?? planned;
  // „Allein mit“ needs an assignment; a planned role alone goes with the team.
  const agentName = task.agent?.name ?? "Team";
  const moveButtons = (moves: (typeof MOVES)[OfficeTask["status"]]) =>
    moves.map((move) => (
      <Button key={move.to} variant="secondary" disabled={pending} onClick={() => patch({ status: move.to }, `${STATUS_LABEL[move.to]}.`)}>
        {move.label}
      </Button>
    ));

  return (
    <>
      {/* What waits for Ugur comes first, above the ticket's long text. */}
      {task.status === "qa" ? <AcceptancePanel task={task} viaTeam={delivery?.status === "awaiting_acceptance"} previews={deployed?.previews ?? []} pending={pending} run={run} /> : null}
      {task.description ? <p className="whitespace-pre-line text-sm text-muted-foreground">{task.description}</p> : null}
      <section className="flex flex-col gap-1">
        <h3 className="font-sans text-sm font-medium">Abnahmekriterien</h3>
        <p className="whitespace-pre-line text-sm">{task.acceptanceCriteria ?? "Keine. Ohne Kriterien kann QA nicht bestehen."}</p>
      </section>
      <TaskClaims claims={task.claims ?? []} />
      <TaskEnvironments deployed={deployed} />
      {task.latestReview ? (
        <p className="text-sm">
          QA: {task.latestReview.verdict ? VERDICT[task.latestReview.verdict] : task.latestReview.status === "running" ? "läuft" : task.latestReview.status}
          {task.latestReview.summary ? <span className="text-muted-foreground"> · {task.latestReview.summary}</span> : null}
        </p>
      ) : null}

      <div className="grid grid-cols-2 gap-3">
        <Field>
          <FieldLabel htmlFor="task-agent">Zuständig</FieldLabel>
          <Select value={assigned?.id ?? UNASSIGNED} onValueChange={(value) => patch({ agentId: value === UNASSIGNED ? null : value }, "Zuständigkeit gespeichert.")} disabled={pending || task.status === "in_progress"}>
            <SelectTrigger id="task-agent" className="h-9 w-full rounded-md px-3">
              <SelectValue>{task.agent?.name ?? (planned ? `${planned.name} (geplant)` : "niemand")}</SelectValue>
            </SelectTrigger>
            <SelectContent>
              <SelectGroup>
                <SelectItem value={UNASSIGNED}>niemand</SelectItem>
                {agents.map((agent) => (
                  <SelectItem key={agent.id} value={agent.id}>
                    {agent.name}
                  </SelectItem>
                ))}
              </SelectGroup>
            </SelectContent>
          </Select>
        </Field>
        <Field>
          <FieldLabel htmlFor="task-priority">Priorität</FieldLabel>
          <Select value={task.priority} onValueChange={(value) => patch({ priority: value as OfficeTask["priority"] }, "Priorität gespeichert.")} disabled={pending}>
            <SelectTrigger id="task-priority" className="h-9 w-full rounded-md px-3">
              <SelectValue>{PRIORITY_LABEL[task.priority]}</SelectValue>
            </SelectTrigger>
            <SelectContent>
              <SelectGroup>
                {PRIORITIES.map((entry) => (
                  <SelectItem key={entry} value={entry}>
                    {PRIORITY_LABEL[entry]}
                  </SelectItem>
                ))}
              </SelectGroup>
            </SelectContent>
          </Select>
        </Field>
      </div>

      <div className="flex flex-col gap-2">
        {task.status === "ready" ? (
          <>
            <Button disabled={pending} onClick={() => run(() => startDelivery(task.id), "Das Team übernimmt.")}>
              Mit dem Team umsetzen
            </Button>
            <Button variant="secondary" disabled={pending} onClick={() => run(() => startTask(task.id), `${agentName} legt los.`)}>
              Allein mit {agentName}
            </Button>
          </>
        ) : null}
        {task.status === "review" ? (
          <Button disabled={pending} onClick={() => run(() => startTaskReview(task.id), "QA-Reviewer prüft.")}>
            An QA übergeben
          </Button>
        ) : null}
        {/* In QA the decision is the panel's; blocking and the like are seldom needed and wait behind "Weitere Aktionen". */}
        {task.status === "qa" ? (
          <details className="text-sm">
            <summary className="cursor-pointer text-muted-foreground">Weitere Aktionen</summary>
            <div className="mt-2 flex flex-wrap gap-2">{moveButtons(MOVES.qa.filter((move) => move.to !== "in_progress"))}</div>
          </details>
        ) : (
          <div className="flex flex-wrap gap-2">{moveButtons(MOVES[task.status])}</div>
        )}
      </div>

      {delivery ? <DeliveryProgress delivery={delivery} agents={agents} onChanged={onChanged} decidedElsewhere={task.status === "qa"} /> : null}

      {task.threadId ? (
        <ThreadLink threadId={task.threadId} className="text-sm underline underline-offset-4">
          Gespräch zur Aufgabe öffnen
        </ThreadLink>
      ) : null}
      <TaskTimeline key={task.id} taskId={task.id} />
      {task.ownerOrder ? <p className="text-xs text-muted-foreground">Dein Auftrag an den Assistenten: läuft selbstständig bis zum Merge, solange die Vollmacht das erlaubt.</p> : null}
      {task.completionNote ? <p className="text-xs text-muted-foreground">Abnahme: {task.completionNote}</p> : null}
    </>
  );
}
