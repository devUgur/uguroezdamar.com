"use client";

import { useState, useTransition } from "react";
import Link from "next/link";
import { ChevronRightIcon } from "lucide-react";
import { cn } from "@ugur/core";
import { textLink } from "@/src/ui/parts";
import { loadOrderTrail } from "../../actions";
import type { OrderMark, OrderTrail as Trail, TaskStatus } from "../../types";
import { STATUS_LABEL } from "../board/board";
import { orderLine, pullState } from "./orderWords";

/**
 * What became of a message of the owner, right under it: one quiet line with the numbers, and on a tap the tickets
 * and pull requests themselves. Loaded only when opened, and again each time, so an open trail is never stale.
 */
export function OrderTrail({ order }: { order: OrderMark }) {
  const [open, setOpen] = useState(false);
  const [trail, setTrail] = useState<Trail | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, startLoading] = useTransition();

  function toggle() {
    const next = !open;
    setOpen(next);
    if (!next) return;
    startLoading(async () => {
      const result = await loadOrderTrail(order.id);
      if (result.ok) setTrail(result.trail);
      setError(result.ok ? null : result.error);
    });
  }

  return (
    <div className="flex max-w-[min(42rem,85%)] flex-col items-end gap-1.5 text-xs text-muted-foreground">
      <button
        type="button"
        aria-expanded={open}
        onClick={toggle}
        className="inline-flex items-center gap-1 rounded-md py-1 hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring pointer-coarse:py-2.5"
      >
        <ChevronRightIcon aria-hidden className={cn("size-3 transition-transform", open && "rotate-90")} />
        <span>Daraus wurde: {orderLine(order)}</span>
      </button>
      {open ? (
        <div className="flex w-full flex-col gap-2 rounded-lg border border-border bg-card p-3 text-left">
          {error ? <p className="text-destructive">{error}</p> : null}
          {!trail && loading ? <p role="status">lädt …</p> : null}
          {trail ? <TrailLists trail={trail} /> : null}
        </div>
      ) : null}
    </div>
  );
}

function TrailLists({ trail }: { trail: Trail }) {
  const failed = trail.runs.filter((run) => run.status === "failed").length;
  return (
    <>
      {trail.tasks.length ? (
        <ul aria-label="Tickets" className="flex flex-col gap-1.5">
          {trail.tasks.map((task) => (
            <li key={task.id} className="flex items-baseline justify-between gap-3">
              {task.key ? (
                <Link href={`/t/${task.key}`} prefetch={false} className={cn("min-w-0 truncate text-foreground", textLink)}>
                  {task.key} · {task.title}
                </Link>
              ) : (
                <span className="min-w-0 truncate text-foreground">{task.title}</span>
              )}
              <span className="shrink-0">{STATUS_LABEL[task.status as TaskStatus] ?? task.status}</span>
            </li>
          ))}
        </ul>
      ) : null}
      {trail.pullRequests.length ? (
        <ul aria-label="Pull Requests" className="flex flex-col gap-1.5">
          {trail.pullRequests.map((pull) => (
            <li key={`${pull.projectId}#${pull.number}`} className="flex items-baseline justify-between gap-3">
              {pull.url ? (
                <a href={pull.url} target="_blank" rel="noreferrer" className={cn("min-w-0 truncate text-foreground", textLink)}>
                  Pull Request #{pull.number}{pull.title ? ` · ${pull.title}` : ""}
                </a>
              ) : (
                <span className="min-w-0 truncate text-foreground">Pull Request #{pull.number}</span>
              )}
              <span className="shrink-0">{pullState(pull.state)}</span>
            </li>
          ))}
        </ul>
      ) : null}
      {failed ? <p className="text-destructive">{failed === 1 ? "Ein Lauf ist gescheitert." : `${failed} Läufe sind gescheitert.`}</p> : null}
      {!trail.tasks.length && !trail.pullRequests.length ? <p>Noch kein Ticket und kein Pull Request.</p> : null}
    </>
  );
}
