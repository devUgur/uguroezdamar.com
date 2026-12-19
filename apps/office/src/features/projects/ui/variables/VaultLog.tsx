import { ago, when } from "@/src/lib/time";
import { Nothing, Table } from "@/src/ui/parts";
import { isVaultStage, STAGE_LABELS, type VaultAuditEntry } from "../../variable-types";

const ACTIONS: Record<string, string> = {
  set: "gesetzt",
  delete: "gelöscht",
  reveal: "aufgedeckt",
  restore: "zurückgesetzt",
  deliver: "ausgeliefert",
  token_created: "Token angelegt",
  token_revoked: "Token widerrufen",
  group_attached: "Gruppe eingebunden",
  group_detached: "Gruppe gelöst",
};

/** Who did what to which name on which stage. The log holds no value, so neither does this table. */
export function VaultLog({ entries }: { entries: VaultAuditEntry[] }) {
  if (!entries.length) return <Nothing>Noch nichts protokolliert.</Nothing>;
  return (
    <Table caption="Protokoll des Tresors" columns={[{ label: "Wann" }, { label: "Wer" }, { label: "Was" }, { label: "Name" }, { label: "Stufe" }, { label: "Hinweis" }]}>
      {entries.map((entry) => (
        <tr key={entry.id}>
          <td className="text-xs whitespace-nowrap text-muted-foreground">
            <time dateTime={new Date(entry.at * 1000).toISOString()} title={when(entry.at)}>
              {ago(entry.at)}
            </time>
          </td>
          <td className="text-xs">{entry.actor}</td>
          <td className="text-xs">{ACTIONS[entry.action] ?? entry.action}</td>
          <td className="font-mono text-xs">{entry.name ?? "–"}</td>
          <td className="text-xs text-muted-foreground">{entry.stage && isVaultStage(entry.stage) ? STAGE_LABELS[entry.stage] : "–"}</td>
          <td className="text-xs text-muted-foreground">{entry.detail ?? ""}</td>
        </tr>
      ))}
    </Table>
  );
}
