"use client";

import { cn } from "@ugur/core";
import { ThreadLink } from "../chat/ThreadLink";
import type { AgentSummary, Approval, OfficeTask, Seat, ThreadProject } from "../../types";
import { ApprovalCard } from "../chat/ApprovalCard";
import { ApprovalContext } from "./ApprovalContext";
import { Panel, textLink } from "./frame";
import type { Selection } from "./selection";

interface ApprovalsViewProps {
  title: string;
  approvals: Approval[];
  people: AgentSummary[];
  seats: Seat[];
  tasks: OfficeTask[];
  projects: ThreadProject[];
  onSelect: (selection: Selection) => void;
  onDecided: (id: string) => void;
  onBack: () => void;
}

/** Everything that waits for Ugur's yes in this scope, decided right here. */
export function ApprovalsView({ title, approvals, people, seats, tasks, projects, onSelect, onDecided, onBack }: ApprovalsViewProps) {
  return (
    <Panel title="Freigaben" kicker={title} subtitle={approvals.length ? `${approvals.length} ${approvals.length === 1 ? "wartet" : "warten"} auf dich` : undefined} onBack={onBack}>
      {approvals.length ? (
        <ul className="flex flex-col gap-4">
          {approvals.map((approval) => (
            <li key={approval.id} className="flex flex-col gap-1">
              <ApprovalCard
                approval={approval}
                onDecided={onDecided}
                context={<ApprovalContext approval={approval} people={people} seats={seats} tasks={tasks} projects={projects} onSelect={onSelect} />}
              />
              {approval.threadId ? (
                <ThreadLink threadId={approval.threadId} className={cn(textLink, "self-end")}>
                  Im Gespräch ansehen
                </ThreadLink>
              ) : null}
            </li>
          ))}
        </ul>
      ) : (
        <p className="text-sm text-muted-foreground">Nichts wartet auf dich.</p>
      )}
    </Panel>
  );
}
