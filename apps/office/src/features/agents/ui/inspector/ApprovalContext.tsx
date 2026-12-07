"use client";

import type { ReactNode } from "react";
import { ChevronRightIcon } from "lucide-react";
import { ago, when } from "@/src/lib/time";
import type { AgentSummary, Approval, OfficeTask, Seat, ThreadProject } from "../../types";
import { STATUS_LABEL } from "../board/board";
import { branchOf, ruleOf } from "../chat/approval";
import { AgentAvatar } from "../hud/AgentAvatar";
import { Facts, mono } from "../office/ConfigParts";
import { DEVELOPER, personOfThread, seatOf } from "../office/seats";
import type { Selection } from "./selection";

interface ApprovalContextProps {
  approval: Approval;
  /** Who is seen in the office: the agents, with one developer per seat. */
  people: AgentSummary[];
  seats: Seat[];
  tasks: OfficeTask[];
  projects: ThreadProject[];
  onSelect: (selection: Selection) => void;
}

const opener = "rounded-sm text-left underline-offset-4 hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring";

function Moment({ seconds }: { seconds: number }) {
  return <time dateTime={new Date(seconds * 1000).toISOString()}>{`${ago(seconds)} · ${when(seconds)}`}</time>;
}

/** Everything around an approval: who asks, in which project, for which ticket, at which machine, why, and until when. */
export function ApprovalContext({ approval, people, seats, tasks, projects, onSelect }: ApprovalContextProps) {
  const personId = personOfThread(seats, approval.agentId, approval.threadId ?? undefined, approval.seatId);
  const person = people.find((entry) => entry.id === personId) ?? people.find((entry) => entry.id === approval.agentId) ?? null;
  const seat = approval.agentId === DEVELOPER ? seatOf(seats, personId) : null;
  const task = tasks.find((entry) => entry.id === approval.taskId) ?? (approval.threadId ? tasks.find((entry) => entry.threadId === approval.threadId) : undefined) ?? null;
  const project = projects.find((entry) => entry.id === approval.projectId) ?? null;
  const branch = branchOf(approval);
  const rule = ruleOf(approval);

  const rows: [string, ReactNode][] = [];
  if (approval.projectId || approval.repo) {
    rows.push([
      "Projekt",
      <span key="project" className="flex flex-col">
        <span>{project?.name ?? approval.projectId ?? "unbekannt"}</span>
        {approval.repo ? <span className="font-mono text-xs text-muted-foreground">{approval.repo}</span> : null}
      </span>,
    ]);
  } else rows.push(["Projekt", <span key="project" className="text-muted-foreground">Firma, ohne Projekt</span>]);
  if (task) {
    rows.push([
      "Ticket",
      <button key="task" type="button" className={opener} onClick={() => onSelect({ kind: "task", id: task.id })}>
        {task.key ? <span className="font-mono text-xs">{task.key} </span> : null}
        {task.title}
        <span className="text-muted-foreground"> · {STATUS_LABEL[task.status]}</span>
      </button>,
    ]);
  }
  if (seat) rows.push(["Rechner", `${seat.kind === "cloud" ? "Cloud" : seat.name} · ${seat.status === "online" ? "online" : "offline"}`]);
  if (branch) rows.push(["Branch", mono(branch)]);
  if (rule) rows.push(["Warum", rule]);
  if (approval.expiresAt) rows.push(["Läuft ab", <Moment key="expires" seconds={approval.expiresAt} />]);

  return (
    <div className="flex flex-col gap-3 border-y border-border py-3">
      {person ? (
        <button
          type="button"
          className="flex items-center gap-2.5 rounded-md p-1 text-left transition-colors hover:bg-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
          onClick={() => onSelect(seat ? { kind: "seat", id: seat.id } : { kind: "agent", id: person.id })}
        >
          <AgentAvatar agent={person} size="sm" />
          <span className="flex min-w-0 flex-1 flex-col">
            <span className="truncate font-medium">{person.name}</span>
            <span className="text-xs text-muted-foreground">{approval.createdAt ? <>fragt an · {ago(approval.createdAt)}</> : "fragt an"}</span>
          </span>
          <ChevronRightIcon aria-hidden className="size-4 text-muted-foreground" />
        </button>
      ) : null}
      <Facts rows={rows} />
    </div>
  );
}
