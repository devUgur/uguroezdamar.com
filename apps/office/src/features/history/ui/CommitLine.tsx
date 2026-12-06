import { cn } from "@ugur/core";
import type { GraphRow } from "../graph-layout";
import { ago, short, when } from "@/src/lib/time";
import type { HistoryCommit } from "../types";
import { GraphCell } from "./GraphCell";
import { CiDot, RefMark, TicketChip } from "./marks";

interface CommitLineProps {
  commit: HistoryCommit;
  row: GraphRow;
  lanes: number;
  integration: string;
  /** Open pull requests whose head is this commit. */
  pulls: number[];
  active: boolean;
  onOpen: () => void;
}

/** One commit in the list: graph, subject with its marks, CI, author, time and SHA. */
export function CommitLine({ commit, row, lanes, integration, pulls, active, onOpen }: CommitLineProps) {
  const author = commit.authorLogin ?? commit.authorName ?? "unbekannt";
  return (
    <li className="[contain-intrinsic-size:auto_1.75rem] [content-visibility:auto]">
      <button
        type="button"
        data-sha={commit.sha}
        aria-current={active || undefined}
        onClick={onOpen}
        className={cn(
          "flex h-7 w-full items-center gap-3 pr-3 pl-1 text-left text-sm font-normal outline-none hover:bg-muted/60 focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset",
          active && "bg-muted",
        )}
      >
        <GraphCell row={row} lanes={lanes} />
        <span className="flex min-w-0 flex-1 items-center gap-1.5">
          {commit.refs.map((ref) => (
            <RefMark key={`${ref.kind}:${ref.name}`} kind={ref.kind === "tag" ? "tag" : "branch"} name={ref.name} strong={ref.kind === "branch" && ref.name === integration} />
          ))}
          {pulls.map((number) => (
            <RefMark key={number} kind="pull" name={`#${number}`} />
          ))}
          {commit.tickets.map((ticket) => (
            <TicketChip key={`${ticket.id}:${ticket.action}`} ticket={ticket} />
          ))}
          <span className={cn("truncate", row.merge && "text-muted-foreground")}>{commit.subject}</span>
        </span>
        <CiDot state={commit.ci?.state} />
        <span className="hidden w-28 truncate text-xs text-muted-foreground sm:block">{author}</span>
        <time dateTime={new Date(commit.committedAt * 1000).toISOString()} title={when(commit.committedAt)} suppressHydrationWarning className="hidden w-24 truncate text-right text-xs text-muted-foreground md:block">
          {ago(commit.committedAt)}
        </time>
        <span className="w-14 font-mono text-xs text-muted-foreground">{short(commit.sha)}</span>
      </button>
    </li>
  );
}
