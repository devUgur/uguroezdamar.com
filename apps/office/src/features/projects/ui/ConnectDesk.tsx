"use client";

import { useCallback, useEffect, useState, useTransition } from "react";
import { RefreshCwIcon } from "lucide-react";
import { Button, Skeleton } from "@ugur/ui";
import type { FormAction } from "@/src/lib/action";
import { Block, Notice } from "@/src/ui/parts";
import { loadConnections, registerProject, unregisterProject } from "../actions";
import type { Connections } from "../types";
import { GithubPanel } from "./GithubPanel";
import { RepositoryList } from "./RepositoryList";

/**
 * Connecting repositories from inside the office. What GitHub shows is asked for when the desk opens, not with every
 * page. GitHub is the one source there is; another one would be a second block with the same list.
 */
export function ConnectDesk() {
  const [data, setData] = useState<Connections | null>(null);
  const [failure, setFailure] = useState<string | null>(null);
  const [pending, start] = useTransition();
  const load = useCallback(
    () =>
      start(async () => {
        const answer = await loadConnections().catch(() => ({ error: "Die Verbindung ließ sich nicht laden. Bitte noch einmal versuchen." }));
        if ("error" in answer) setFailure(answer.error);
        else {
          setFailure(null);
          setData(answer);
        }
      }),
    [],
  );
  useEffect(load, [load]);

  /** The list follows as soon as the change is made. */
  const thenLoad = (action: FormAction): FormAction => async (previous, form) => {
    const state = await action(previous, form);
    if (state.ok) load();
    return state;
  };

  if (!data) {
    return failure ? (
      <div className="flex flex-col items-start gap-3">
        <Notice tone="error">{failure}</Notice>
        <Button type="button" variant="outline" size="sm" onClick={load} disabled={pending}>
          Noch einmal versuchen
        </Button>
      </div>
    ) : (
      <div role="status" aria-label="Repositories werden geladen" className="mx-auto flex max-w-5xl flex-col gap-3">
        <Skeleton className="h-24" />
        <Skeleton className="h-72" />
      </div>
    );
  }

  return (
    <div className="mx-auto flex max-w-5xl flex-col gap-8">
      {failure ? <Notice tone="error">{failure}</Notice> : null}
      <Block title="GitHub" hint="Die Verbindung, über die das Team liest, Branches anlegt und Pull Requests öffnet.">
        {data.app.value ? <GithubPanel app={data.app.value} canManage={data.canManage} from="office" /> : <Notice tone="error">{data.app.error}</Notice>}
      </Block>
      <Block
        title="Repositories"
        hint="Alles, was die Verbindung sieht. Schreiben darf das Team nur in verbundenen Repositories, auf eigenen Branches."
        aside={
          <Button type="button" variant="ghost" size="icon-sm" onClick={load} disabled={pending} aria-label="Neu laden">
            <RefreshCwIcon className={pending ? "motion-safe:animate-spin" : undefined} />
          </Button>
        }
      >
        {data.repositories.value ? (
          <RepositoryList repositories={data.repositories.value} canManage={data.canManage} onAdd={thenLoad(registerProject)} onRemove={thenLoad(unregisterProject)} />
        ) : (
          <Notice tone="error">{data.repositories.error}</Notice>
        )}
      </Block>
    </div>
  );
}
