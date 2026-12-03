import { GitBranchIcon, GitPullRequestIcon, TagIcon } from "lucide-react";
import { cn } from "@ugur/core";
import type { CommitTicket } from "../types";

const CI_TONE: Record<string, string> = { success: "bg-room-qa", failure: "bg-destructive", pending: "bg-chart-4" };
const CI_LABEL: Record<string, string> = { success: "CI grün", failure: "CI rot", pending: "CI läuft" };

/** The CI state of a commit as a dot; nothing when no CI ran. */
export function CiDot({ state }: { state: string | null | undefined }) {
  if (!state) return <span aria-hidden className="size-2 shrink-0" />;
  return <span role="img" aria-label={CI_LABEL[state] ?? state} title={CI_LABEL[state] ?? state} className={cn("size-2 shrink-0 rounded-full", CI_TONE[state] ?? "bg-muted-foreground/40")} />;
}

export const ciLabel = (state: string) => CI_LABEL[state] ?? state;

const TICKET_TONE: Record<string, string> = { done: "bg-room-qa", blocked: "bg-destructive", review: "bg-chart-2", qa: "bg-chart-2", in_progress: "bg-chart-4" };
export const TICKET_STATUS: Record<string, string> = { backlog: "Backlog", ready: "Bereit", in_progress: "In Arbeit", review: "Review", qa: "QA", blocked: "Blockiert", done: "Erledigt" };

/** A ticket a commit names: its key, with a dot in the color of its status. */
export function TicketChip({ ticket }: { ticket: CommitTicket }) {
  const label = ticket.key ?? ticket.title.slice(0, 24);
  return (
    <span title={`${ticket.title} · ${TICKET_STATUS[ticket.status] ?? ticket.status}${ticket.action === "close" ? " · schließt" : ""}`} className="inline-flex shrink-0 items-center gap-1 rounded-sm border border-border/60 px-1 font-mono text-[11px] leading-4 text-muted-foreground">
      <span aria-hidden className={cn("size-1.5 rounded-full", TICKET_TONE[ticket.status] ?? "bg-muted-foreground/40")} />
      {label}
    </span>
  );
}

/** A branch, tag or pull request on a commit. The integration branch stands out. */
export function RefMark({ kind, name, strong = false }: { kind: "branch" | "tag" | "pull"; name: string; strong?: boolean }) {
  const Icon = kind === "tag" ? TagIcon : kind === "pull" ? GitPullRequestIcon : GitBranchIcon;
  return (
    <span className={cn("inline-flex max-w-48 shrink-0 items-center gap-1 rounded-sm px-1 font-mono text-[11px] leading-4", strong ? "bg-foreground text-background" : "bg-muted text-foreground")}>
      <Icon aria-hidden className="size-3 shrink-0" />
      <span className="truncate">{name}</span>
    </span>
  );
}
