"use client";

import { cn } from "@ugur/core";
import { ThreadLink } from "../chat/ThreadLink";
import type { Approval } from "../../types";
import { ApprovalCard } from "../chat/ApprovalCard";
import { Panel, textLink } from "./frame";

interface ApprovalsViewProps {
  title: string;
  approvals: Approval[];
  onDecided: (id: string) => void;
  onBack: () => void;
}

/** Everything that waits for Ugur's yes in this scope, decided right here. */
export function ApprovalsView({ title, approvals, onDecided, onBack }: ApprovalsViewProps) {
  return (
    <Panel title="Freigaben" kicker={title} onBack={onBack}>
      {approvals.length ? (
        <ul className="flex flex-col gap-4">
          {approvals.map((approval) => (
            <li key={approval.id} className="flex flex-col gap-1">
              <ApprovalCard approval={approval} onDecided={onDecided} />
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
