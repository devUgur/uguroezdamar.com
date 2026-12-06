import { Badge } from "@ugur/ui";
import { ActionForm, Submit } from "@/src/ui/ActionForm";
import { Dot, listBox, Nothing, Table } from "@/src/ui/parts";
import { resetModelHealth } from "../actions";
import type { Catalog, HealthEntry, PreviewEntry } from "../types";
import { ROLES } from "./RoleDefaults";

const percent = new Intl.NumberFormat("de-DE", { style: "percent", maximumFractionDigits: 0 });
const seconds = (ms: number | null) => (ms === null ? "–" : `${(ms / 1000).toLocaleString("de-DE", { maximumFractionDigits: 1 })} s`);
const time = (at: number) => new Date(at).toLocaleTimeString("de-DE", { hour: "2-digit", minute: "2-digit", timeZone: "Europe/Berlin" });

/** The order each role would try right now: what Auto and Auto-Free decided from the catalog and what was learned. */
export function RoutePreview({ preview, catalog }: { preview: PreviewEntry[]; catalog: Catalog }) {
  const short = (id: string) => catalog.providers.find((provider) => provider.id === id)?.shortLabel ?? id;
  return (
    <ul className={listBox}>
      {preview.map((entry) => (
        <li key={entry.alias} className="flex flex-col gap-1.5 p-4">
          <p className="text-sm font-medium">{ROLES[entry.alias] ?? entry.alias}</p>
          {entry.targets.length ? (
            <ol className="flex flex-wrap gap-1.5 text-xs">
              {entry.targets.map((target, index) => (
                <li key={`${target.provider}/${target.model}`} className="inline-flex items-center gap-1.5 rounded-md border border-border/60 px-2 py-1" title={target.note || undefined}>
                  <span className="font-mono text-muted-foreground">{index + 1}</span>
                  <span>
                    {short(target.provider)} {target.model}
                  </span>
                  {target.free ? <Badge variant="outline">kostenlos</Badge> : null}
                </li>
              ))}
            </ol>
          ) : (
            <p className="text-xs text-destructive">Kein Modell verfügbar{entry.skipped ? ` (${entry.skipped} ausgeschlossen)` : ""}.</p>
          )}
        </li>
      ))}
    </ul>
  );
}

function State({ entry }: { entry: HealthEntry }) {
  if (entry.cooldownUntil) return <span className="flex items-center gap-1.5"><Dot tone="bad" />wartet bis {time(entry.cooldownUntil)}</span>;
  if (entry.noTools) return <span className="flex items-center gap-1.5"><Dot tone="quiet" />ohne Werkzeuge</span>;
  return <span className="flex items-center gap-1.5"><Dot tone={entry.reliability >= 0.6 ? "good" : "quiet"} />bereit</span>;
}

const share = (value: number) => value.toLocaleString("de-DE", { maximumFractionDigits: 1 });

/** Quality as the QA judged the model's work; without verdicts the estimate from its name. */
function Quality({ entry }: { entry: HealthEntry }) {
  if (!entry.model || entry.quality === undefined) return <>–</>;
  const judged = entry.judged ?? { good: 0, bad: 0 };
  const verdicts = judged.good + judged.bad >= 0.05;
  return (
    <span className="flex flex-col items-end" title={entry.qualityPrior === undefined ? undefined : `Schätzung aus dem Namen: ${percent.format(entry.qualityPrior)}`}>
      {percent.format(entry.quality)}
      <span className="text-muted-foreground">{verdicts ? `${share(judged.good)} angenommen · ${share(judged.bad)} zurück` : "geschätzt"}</span>
    </span>
  );
}

/** What the platform learned per model: reliability, speed, limits and the QA's verdicts. It feeds the automatic order above. */
export function ModelHealthTable({ health, canManage }: { health: HealthEntry[]; canManage: boolean }) {
  if (!health.length) return <Nothing>Noch nichts gelernt: Die Werte entstehen mit den ersten Modellaufrufen.</Nothing>;
  return (
    <div className="flex flex-col gap-2">
      <Table caption="Gelerntes je Modell" columns={[{ label: "Modell" }, { label: "Zustand" }, { label: "Zuverlässig", right: true }, { label: "Qualität", right: true }, { label: "Antwortzeit", right: true }, { label: "Aufrufe", right: true }]}>
        {health.slice(0, 40).map((entry) => (
          <tr key={`${entry.provider}/${entry.model}`}>
            <td className="max-w-80">
              <span className="block truncate" title={entry.lastError ?? undefined}>
                {entry.providerLabel} {entry.model || "(ganzer Anbieter)"}
              </span>
              {entry.lastError ? <span className="block truncate text-xs text-muted-foreground">{entry.lastError}</span> : null}
              {entry.contextLimit ? <span className="block text-xs text-muted-foreground">Kontext unter {Math.round(entry.contextLimit / 1000)} Tsd. Tokens</span> : null}
            </td>
            <td className="text-xs whitespace-nowrap">
              <State entry={entry} />
            </td>
            <td className="text-right font-mono text-xs tabular-nums">{percent.format(entry.reliability)}</td>
            <td className="text-right font-mono text-xs tabular-nums whitespace-nowrap">
              <Quality entry={entry} />
            </td>
            <td className="text-right font-mono text-xs tabular-nums">{seconds(entry.latencyMs)}</td>
            <td className="text-right font-mono text-xs tabular-nums">{entry.calls}</td>
          </tr>
        ))}
      </Table>
      {canManage ? (
        <ActionForm action={resetModelHealth} className="self-start">
          <Submit variant="ghost" confirm="Alles Gelernte vergessen?">
            Gelerntes zurücksetzen
          </Submit>
        </ActionForm>
      ) : null}
    </div>
  );
}
