import type { ReactNode } from "react";
import Link from "next/link";
import { ExternalLinkIcon } from "lucide-react";
import { CopyBlock } from "@/src/ui/CopyBlock";
import { short, when } from "@/src/lib/time";
import type { CommitDetail, HistoryCommit } from "../types";
import { ciLabel, CiDot, RefMark, TICKET_STATUS, TicketChip } from "./marks";

const PR_STATE: Record<string, string> = { open: "offen", closed: "geschlossen", merged: "gemergt" };

interface CommitFactsProps {
  commit: HistoryCommit;
  detail: CommitDetail | null;
  integration: string;
  /** Opens another commit of the list, if it is loaded. */
  onPick: (sha: string) => void;
  known: (sha: string) => boolean;
}

function Fact({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="grid grid-cols-[6rem_minmax(0,1fr)] gap-2 text-xs">
      <dt className="text-muted-foreground">{label}</dt>
      <dd className="flex min-w-0 flex-wrap items-center gap-1.5">{children}</dd>
    </div>
  );
}

/** What is known about a commit: message, author, parents, branches, tickets, pull requests and CI. */
export function CommitFacts({ commit, detail, integration, onPick, known }: CommitFactsProps) {
  return (
    <div className="flex flex-col gap-4">
      {commit.body ? <p className="text-sm whitespace-pre-wrap break-words text-muted-foreground">{commit.body}</p> : null}
      <dl className="flex flex-col gap-2">
        <Fact label="Autor">
          {commit.authorName ?? commit.authorLogin ?? "unbekannt"}
          {commit.authorLogin && commit.authorName ? <span className="text-muted-foreground">@{commit.authorLogin}</span> : null}
          {commit.coAuthors.length ? <span className="text-muted-foreground">mit {commit.coAuthors.join(", ")}</span> : null}
        </Fact>
        <Fact label="Zeit">{when(commit.committedAt)}</Fact>
        <Fact label="SHA">
          <CopyBlock command={commit.sha} label="SHA" />
        </Fact>
        <Fact label="Eltern">
          {commit.parents === null ? <span className="text-muted-foreground">noch nicht von GitHub gelesen</span> : commit.parents.length ? null : <span className="text-muted-foreground">keine</span>}
          {commit.parents?.map((parent) =>
            known(parent) ? (
              <button key={parent} type="button" onClick={() => onPick(parent)} className="font-mono underline underline-offset-4">
                {short(parent)}
              </button>
            ) : (
              <span key={parent} className="font-mono text-muted-foreground">{short(parent)}</span>
            ),
          )}
        </Fact>
        {commit.refs.length ? (
          <Fact label="Branches">
            {commit.refs.map((ref) => (
              <RefMark key={`${ref.kind}:${ref.name}`} kind={ref.kind === "tag" ? "tag" : "branch"} name={ref.name} strong={ref.kind === "branch" && ref.name === integration} />
            ))}
          </Fact>
        ) : null}
        <Fact label="CI">
          <CiDot state={commit.ci?.state} />
          {commit.ci ? (
            commit.ci.url ? (
              <a href={commit.ci.url} target="_blank" rel="noreferrer" className="underline underline-offset-4">
                {ciLabel(commit.ci.state)}
              </a>
            ) : (
              ciLabel(commit.ci.state)
            )
          ) : (
            <span className="text-muted-foreground">kein Lauf gesehen</span>
          )}
        </Fact>
      </dl>
      <section aria-label="Tickets" className="flex flex-col gap-1.5">
        <h3 className="text-xs font-semibold">Tickets</h3>
        {commit.tickets.length ? (
          <ul className="flex flex-col gap-1">
            {commit.tickets.map((ticket) => (
              <li key={`${ticket.id}:${ticket.action}`} className="flex min-w-0 items-center gap-2 text-sm">
                <TicketChip ticket={ticket} />
                {ticket.key ? (
                  <Link href={`/t/${ticket.key}`} prefetch={false} className="truncate underline-offset-4 hover:underline">
                    {ticket.title}
                  </Link>
                ) : (
                  <span className="truncate">{ticket.title}</span>
                )}
                <span className="shrink-0 text-xs text-muted-foreground">{[TICKET_STATUS[ticket.status] ?? ticket.status, ticket.action === "close" ? "schließt" : null].filter(Boolean).join(" · ")}</span>
              </li>
            ))}
          </ul>
        ) : (
          <p className="text-xs text-muted-foreground">Dieser Commit nennt kein Ticket.</p>
        )}
      </section>
      {detail?.pullRequests.length ? (
        <section aria-label="Pull Requests" className="flex flex-col gap-1.5">
          <h3 className="text-xs font-semibold">Pull Requests</h3>
          <ul className="flex flex-col gap-1">
            {detail.pullRequests.map((pull) => (
              <li key={pull.number} className="flex min-w-0 items-center gap-2 text-sm">
                <RefMark kind="pull" name={`#${pull.number}`} />
                {pull.url ? (
                  <a href={pull.url} target="_blank" rel="noreferrer" className="inline-flex min-w-0 items-center gap-1 underline-offset-4 hover:underline">
                    <span className="truncate">{pull.title}</span>
                    <ExternalLinkIcon aria-hidden className="size-3 shrink-0" />
                  </a>
                ) : (
                  <span className="truncate">{pull.title}</span>
                )}
                <span className="shrink-0 text-xs text-muted-foreground">
                  {[PR_STATE[pull.state] ?? pull.state, pull.draft ? "Entwurf" : null, pull.headRef && pull.baseRef ? `${pull.headRef} → ${pull.baseRef}` : null].filter(Boolean).join(" · ")}
                </span>
              </li>
            ))}
          </ul>
        </section>
      ) : null}
    </div>
  );
}
