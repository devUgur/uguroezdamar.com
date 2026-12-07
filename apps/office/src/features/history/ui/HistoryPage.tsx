import Link from "next/link";
import { ArrowLeftIcon, RefreshCwIcon } from "lucide-react";
import { Button } from "@ugur/ui";
import { ActionForm, Submit } from "@/src/ui/ActionForm";
import { Nothing, Notice, Page } from "@/src/ui/parts";
import { syncHistory } from "../actions";
import { CodeNav } from "./CodeNav";
import type { HistoryView } from "../types";
import { FilterBar } from "./FilterBar";
import { HistoryList } from "./HistoryList";
import { SyncStatus } from "./SyncStatus";

/** /settings/projects/[id]/history: the project's commit graph with tickets, pull requests and CI (ADR 0062, N6). */
export function HistoryPage({ view }: { view: HistoryView }) {
  const filtered = Boolean(view.filter.q || view.filter.ticket || view.filter.author || view.filter.unlinked);
  return (
    <Page
      title={`Verlauf · ${view.projectName}`}
      intro="Alle Commits des Haupt-Repositorys mit Branches, Tickets, Pull Requests und CI. Ein Klick zeigt Dateien und Diff."
      actions={
        <>
          {view.canManage ? (
            <ActionForm action={syncHistory} values={{ projectId: view.projectId }}>
              <Submit variant="outline">
                <RefreshCwIcon />
                Neu einlesen
              </Submit>
            </ActionForm>
          ) : null}
          <Button asChild variant="outline" size="sm">
            <Link href={`/settings/projects/${view.projectId}`}>
              <ArrowLeftIcon />
              Projekt
            </Link>
          </Button>
        </>
      }
    >
      <CodeNav projectId={view.projectId} current="history" />
      {view.error ? <Notice tone="error">{view.error}</Notice> : null}
      <div className="flex flex-col gap-3">
        <SyncStatus refs={view.refs} health={view.health} />
        <FilterBar projectId={view.projectId} filter={view.filter} />
      </div>
      {view.page.commits.length ? (
        <HistoryList key={JSON.stringify(view.filter)} projectId={view.projectId} filter={view.filter} first={view.page} refs={view.refs} selected={view.selected} />
      ) : view.error ? null : filtered ? (
        <Nothing>Kein Commit passt zu diesem Filter.</Nothing>
      ) : (
        <Nothing>
          Noch keine Commits im Spiegel. Er füllt sich mit jedem Push über die GitHub App (Ereignis „Push“ muss abonniert sein) und im 15-Minuten-Takt;
          {view.canManage ? " „Neu einlesen“ holt die Geschichte sofort." : " der Owner kann ihn neu einlesen."}
        </Nothing>
      )}
    </Page>
  );
}
