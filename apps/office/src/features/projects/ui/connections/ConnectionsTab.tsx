import Link from "next/link";
import { Button } from "@ugur/ui";
import { Block, listBox, Notice } from "@/src/ui/parts";
import type { ProjectBindingsData } from "../../connection-queries";
import { shownRows } from "../../connection-types";
import type { Project } from "../../types";
import { BindingItem } from "./BindingItem";

/**
 * Part Verbindungen of a project's file (structure plan S6, ADR 0071): per capability the connection the project uses,
 * where that follows from, and what is wrong with it. Most follow from settings that exist already and are changed
 * there; chosen here is only what several connections could do alike.
 */
export function ConnectionsTab({ project, data }: { project: Project; data: ProjectBindingsData }) {
  if (!data.rows) return <Notice tone="error">{data.error ?? "Die Verbindungen dieses Projekts sind gerade nicht abrufbar."}</Notice>;
  const { shown, rest } = shownRows(data.rows);
  const problems = data.rows.filter((row) => row.problem).length;
  return (
    <>
      {data.failed.map((failed) => (
        <Notice key={failed.plugin} tone="error">
          {failed.label}: {failed.reason} Was unten dazu fehlt, ist nicht gelesen, nicht weg.
        </Notice>
      ))}
      <Block
        title={`Verbindungen (${shown.length})`}
        hint={`Je Fähigkeit: was ${project.name} benutzt und woher das kommt. ${problems ? `${problems === 1 ? "Eine Fähigkeit hat" : `${problems} Fähigkeiten haben`} gerade keine nutzbare Verbindung.` : "Alles Nötige ist angeschlossen."}`}
        aside={
          <Button asChild variant="outline" size="sm">
            <Link href="/settings/connections">Alle Verbindungen</Link>
          </Button>
        }
      >
        <ul className={listBox}>
          {shown.map((row) => (
            <BindingItem key={row.capability} row={row} projectId={project.id} canManage={data.canManage} />
          ))}
        </ul>
        {rest.length ? <p className="text-xs text-muted-foreground">Nicht gebraucht und noch ohne Verbindung: {rest.map((row) => row.label).join(", ")}.</p> : null}
      </Block>
    </>
  );
}
