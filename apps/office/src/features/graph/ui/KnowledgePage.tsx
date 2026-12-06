import Link from "next/link";
import { Block, Nothing, Notice, Page, Table, textLink } from "@/src/ui/parts";
import type { KnowledgeRow } from "../queries";

const count = (value: number | null) => (value === null ? "–" : value.toLocaleString("de-DE"));

/** /settings/knowledge: the knowledge graph of every project, one click away. */
export function KnowledgePage({ rows, scoped, error }: { rows: KnowledgeRow[]; scoped: boolean; error: string | null }) {
  return (
    <Page
      title="Wissen"
      intro="Je Projekt ein Wissensgraph: Tickets, Sprints, Läufe, Prüfungen, Pull Requests, Commits, Dateien und Dokumente, und was sie verbindet. Er entsteht aus dem, was ohnehin gespeichert ist; die Agenten fragen ihn mit graph_neighbors ab. Was ein einzelner Mitarbeiter sich merkt, steht in seinem Profil."
    >
      {error ? <Notice tone="error">{error}</Notice> : null}
      <Block title={scoped ? "Wissensgraph des Projekts" : `Projekte (${rows.length})`}>
        {rows.length ? (
          <Table caption="Wissensgraph je Projekt" columns={[{ label: "Projekt" }, { label: "Knoten", right: true }, { label: "Beziehungen", right: true }, { label: "Tickets", right: true }, { label: "Läufe", right: true }, { label: "Dateien", right: true }, { label: "" }]}>
            {rows.map((row) => (
              <tr key={row.projectId}>
                <td>
                  <Link href={`/settings/projects/${encodeURIComponent(row.projectId)}/graph`} className={textLink}>
                    {row.name}
                  </Link>
                </td>
                <td className="text-right tabular-nums">{count(row.nodes)}</td>
                <td className="text-right tabular-nums">{count(row.edges)}</td>
                <td className="text-right tabular-nums">{count(row.tickets)}</td>
                <td className="text-right tabular-nums">{count(row.runs)}</td>
                <td className="text-right tabular-nums">{count(row.files)}</td>
                <td className="text-right">
                  <Link href={`/settings/projects/${encodeURIComponent(row.projectId)}`} className="text-xs text-muted-foreground underline-offset-4 hover:underline">
                    Projekt
                  </Link>
                </td>
              </tr>
            ))}
          </Table>
        ) : error ? null : (
          <Nothing>Noch kein Projekt.</Nothing>
        )}
      </Block>
    </Page>
  );
}
