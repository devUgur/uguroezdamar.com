import { Block, Nothing, Stat, Table } from "@/src/ui/parts";
import type { Rework } from "../types";

interface ReworkBlockProps {
  rework: Rework;
  days: number;
  projects: Record<string, string>;
}

const STATE: Record<string, string> = { open: "offen", passed: "belegt", failed: "nicht erfüllt", unverifiable: "nicht prüfbar" };

/** Rework per ticket (hardening plan H5c): the rounds back to the developer, and the claims that caused them. */
export function ReworkBlock({ rework, days, projects }: ReworkBlockProps) {
  return (
    <Block title="Nacharbeit je Ticket" hint="Wie oft ein Ticket zurück an den Entwickler ging (Rückgabe der QA oder Merge-Konflikt) und welche Prüfaussage die QA dabei nicht erfüllt fand. Eine Aussage, die oft zurückkommt, war zu ungenau geplant oder zu groß.">
      <div className="grid gap-3 sm:grid-cols-3">
        <Stat label="Tickets in Lieferung" value={rework.tickets} />
        <Stat label="Mit Nacharbeit" value={rework.reworked} hint={rework.tickets ? `${Math.round((rework.reworked / rework.tickets) * 100)} %` : undefined} />
        <Stat label="Runden je Ticket" value={rework.meanRounds === null ? "–" : rework.meanRounds.toLocaleString("de-DE")} hint={`${rework.rounds} Runden gesamt`} />
      </div>
      {rework.list.length ? (
        <Table caption="Nacharbeit je Ticket" columns={[{ label: "Ticket" }, { label: "Projekt" }, { label: "Runden", right: true }, { label: "Nicht erfüllte Aussagen" }]}>
          {rework.list.map((ticket) => (
            <tr key={ticket.taskId}>
              <td>{ticket.title}</td>
              <td>{ticket.projectId ? (projects[ticket.projectId] ?? ticket.projectId) : "–"}</td>
              <td className="text-right tabular-nums">{ticket.rounds}</td>
              <td className="text-muted-foreground">
                {ticket.claims.length ? ticket.claims.map((claim) => `${claim.key} ${claim.failures}× (jetzt ${STATE[claim.state] ?? claim.state})`).join(", ") : "–"}
              </td>
            </tr>
          ))}
        </Table>
      ) : (
        <Nothing>In den letzten {days} Tagen ging kein Ticket zurück.</Nothing>
      )}
    </Block>
  );
}
