"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { Button, Spinner, toast } from "@ugur/ui";
import { listBox } from "@/src/ui/parts";
import { loadMoreCommits } from "../actions";
import { layoutGraph, topoOrder } from "../graph-layout";
import type { HistoryFilter, LogPage, RefsView } from "../types";
import { CommitLine } from "./CommitLine";
import { CommitSheet } from "./CommitSheet";

interface HistoryListProps {
  projectId: string;
  filter: HistoryFilter;
  first: LogPage;
  refs: RefsView | null;
  selected: string | null;
}

const typing = (target: EventTarget | null) => target instanceof HTMLElement && (target.isContentEditable || ["INPUT", "TEXTAREA", "SELECT"].includes(target.tagName));

/** The graph as a list: click or Enter opens a commit, j and k move, / searches, Esc closes (plan 7.1). */
export function HistoryList({ projectId, filter, first, refs, selected }: HistoryListProps) {
  const [commits, setCommits] = useState(first.commits);
  const [next, setNext] = useState(first.next);
  const [loading, setLoading] = useState(false);
  const [cursor, setCursor] = useState<string | null>(selected);
  const [open, setOpen] = useState(Boolean(selected));

  const ordered = useMemo(() => topoOrder(commits), [commits]);
  const layout = useMemo(() => layoutGraph(ordered), [ordered]);
  const bySha = useMemo(() => new Map(ordered.map((commit) => [commit.sha, commit])), [ordered]);
  const pulls = useMemo(() => {
    const heads = new Map<string, number[]>();
    for (const pull of refs?.pullRequests ?? []) if (pull.headSha) heads.set(pull.headSha, [...(heads.get(pull.headSha) ?? []), pull.number]);
    return heads;
  }, [refs]);
  const integration = refs?.integration ?? "dev";

  const pick = useCallback((sha: string | null, show = true) => {
    setCursor(sha);
    setOpen(show && Boolean(sha));
    const url = new URL(window.location.href);
    if (sha && show) url.searchParams.set("sha", sha);
    else url.searchParams.delete("sha");
    window.history.replaceState(null, "", url);
    if (sha) document.querySelector(`[data-sha="${sha}"]`)?.scrollIntoView({ block: "nearest" });
  }, []);

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.metaKey || event.ctrlKey || event.altKey || typing(event.target)) return;
      if (event.key === "/") {
        event.preventDefault();
        document.getElementById("history-search")?.focus();
        return;
      }
      if (event.key !== "j" && event.key !== "k" && event.key !== "Enter") return;
      if (event.key === "Enter") {
        if (!cursor || open) return;
        event.preventDefault();
        pick(cursor);
        return;
      }
      const index = cursor ? ordered.findIndex((commit) => commit.sha === cursor) : -1;
      const target = ordered[Math.min(Math.max(index + (event.key === "j" ? 1 : -1), 0), ordered.length - 1)];
      if (!target) return;
      event.preventDefault();
      pick(target.sha, open);
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [cursor, open, ordered, pick]);

  async function more() {
    if (!next) return;
    setLoading(true);
    const answer = await loadMoreCommits(projectId, filter, next);
    setLoading(false);
    if ("error" in answer) {
      toast.error(answer.error);
      return;
    }
    setCommits((current) => [...current, ...answer.commits.filter((commit) => !current.some((known) => known.sha === commit.sha))]);
    setNext(answer.next);
  }

  return (
    <div className="flex flex-col gap-3">
      <ul aria-label="Commits" className={`${listBox} divide-y-0 py-1`}>
        {ordered.map((commit, index) => {
          const row = layout.rows[index];
          return row ? <CommitLine key={commit.sha} commit={commit} row={row} lanes={layout.lanes} integration={integration} pulls={pulls.get(commit.sha) ?? []} active={commit.sha === cursor} onOpen={() => pick(commit.sha)} /> : null;
        })}
      </ul>
      <div className="flex items-center justify-between gap-3 text-xs text-muted-foreground">
        <span>
          {ordered.length} Commits{next ? "" : ", mehr gibt es nicht"} · <kbd className="font-mono">j</kbd>/<kbd className="font-mono">k</kbd> wechseln, <kbd className="font-mono">Enter</kbd> öffnet, <kbd className="font-mono">/</kbd> sucht
        </span>
        {next ? (
          <Button type="button" variant="outline" size="sm" onClick={more} disabled={loading}>
            {loading ? <Spinner /> : null}
            Ältere laden
          </Button>
        ) : null}
      </div>
      <CommitSheet
        projectId={projectId}
        commit={cursor ? (bySha.get(cursor) ?? null) : null}
        open={open}
        integration={integration}
        onClose={() => pick(cursor, false)}
        onPick={(sha) => pick(sha)}
        known={(sha) => bySha.has(sha)}
      />
    </div>
  );
}
