import Link from "next/link";
import { ArrowLeftIcon } from "lucide-react";
import { Button } from "@ugur/ui";
import { Notice, Page } from "@/src/ui/parts";
import type { GraphView } from "../types";
import { Inspector } from "./Inspector";
import { NodeList } from "./NodeList";
import { TypeNav } from "./TypeNav";

/** /settings/projects/[id]/graph: the knowledge graph of a project, by type, as a list and around one node (ADR 0056, G2). */
export function GraphPage({ view }: { view: GraphView }) {
  const total = Object.values(view.summary?.nodes ?? {}).reduce((sum, count) => sum + count, 0);
  const edges = Object.values(view.summary?.edges ?? {}).reduce((sum, count) => sum + count, 0);
  return (
    <Page
      title={`Wissensgraph · ${view.projectName}`}
      intro={`${total} Knoten, ${edges} Beziehungen. Aus Tickets, Läufen, Commits, Pull Requests und der Dokumentation; jede Beziehung nennt ihren Beleg.`}
      actions={
        <Button asChild variant="outline" size="sm">
          <Link href={`/settings/projects/${view.projectId}`}>
            <ArrowLeftIcon />
            Projekt
          </Link>
        </Button>
      }
    >
      {view.error ? <Notice tone="error">{view.error}</Notice> : null}
      <div className="grid min-w-0 gap-6 lg:grid-cols-[12rem_minmax(0,1fr)_minmax(0,1.4fr)]">
        <TypeNav view={view} />
        <NodeList view={view} />
        <Inspector view={view} />
      </div>
    </Page>
  );
}
