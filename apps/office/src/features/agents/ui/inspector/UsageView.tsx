import type { OfficeBoard, OfficeScope, ThreadProject } from "../../types";
import { usePortalUrl } from "../portal";
import { Panel, textLink } from "./frame";

interface UsageViewProps {
  scope: OfficeScope;
  usage: OfficeBoard["usage"];
  projects: ThreadProject[];
  onBack: () => void;
}

/** Today's spend: the scope's total, and on the company level each project's share. */
export function UsageView({ scope, usage, projects, onBack }: UsageViewProps) {
  const portalUrl = usePortalUrl();
  const total = usage ? (scope ? (usage.byProject[scope] ?? { costUsd: 0, calls: 0 }) : usage) : null;
  const names = new Map(projects.map((project) => [project.id, project.name]));
  const rows = usage && !scope ? Object.entries(usage.byProject).sort(([, left], [, right]) => right.costUsd - left.costUsd) : [];

  return (
    <Panel title="Verbrauch heute" kicker={scope ? (names.get(scope) ?? scope) : "alle Projekte"} onBack={onBack}>
      {total && usage ? (
        <dl className="grid grid-cols-3 gap-3 rounded-lg border border-border bg-card p-3">
          {[
            ["Kosten", `$${total.costUsd.toFixed(2)}`],
            ["Modellaufrufe", String(total.calls)],
            ["Läufe aktiv", String(usage.running)],
          ].map(([label, value]) => (
            <div key={label}>
              <dt className="text-xs text-muted-foreground">{label}</dt>
              <dd className="font-mono text-lg">{value}</dd>
            </div>
          ))}
        </dl>
      ) : (
        <p className="text-sm text-muted-foreground">Der Verbrauch ist gerade nicht lesbar.</p>
      )}

      {rows.length ? (
        <table className="w-full text-sm">
          <caption className="pb-1 text-left text-xs uppercase tracking-wide text-muted-foreground">Je Projekt</caption>
          <thead className="sr-only">
            <tr>
              <th scope="col">Projekt</th>
              <th scope="col">Aufrufe</th>
              <th scope="col">Kosten</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-border">
            {rows.map(([id, row]) => (
              <tr key={id}>
                <th scope="row" className="py-2 text-left font-normal">
                  {names.get(id) ?? id}
                </th>
                <td className="py-2 text-right font-mono text-xs text-muted-foreground">{row.calls}</td>
                <td className="py-2 text-right font-mono">${row.costUsd.toFixed(2)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      ) : null}

      <p className="text-xs text-muted-foreground">Läufe von Claude Code auf deinem Rechner gehen über dein Abo und stehen hier mit $0.</p>
      <a href={`${portalUrl}/usage${scope ? `?project=${encodeURIComponent(scope)}` : ""}`} className={textLink}>
        Verlauf, Modelle und Limits im Portal
      </a>
    </Panel>
  );
}
