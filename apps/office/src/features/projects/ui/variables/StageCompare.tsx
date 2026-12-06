import { Button } from "@ugur/ui";
import { projectFile } from "@/src/lib/scope";
import { Labeled, Nothing, selectField, Table } from "@/src/ui/parts";
import { originLabel, STAGE_LABELS, TARGETS, type StageDiff, type StageDiffRow, type Target } from "../../variable-types";

function StageSelect({ name, label, value }: { name: string; label: string; value: Target }) {
  return (
    <Labeled label={label}>
      <select name={name} defaultValue={value} className={selectField}>
        {TARGETS.map((target) => (
          <option key={target} value={target}>
            {STAGE_LABELS[target]}
          </option>
        ))}
      </select>
    </Labeled>
  );
}

function verdict(row: StageDiffRow): string {
  if (row.same === null) return "fehlt auf einer Stufe";
  return row.same ? "gleich" : "verschieden";
}

/** Two stages side by side: which names each has and whether the values match. The API compares; no value is sent. */
export function StageCompare({ projectId, diff }: { projectId: string; diff: StageDiff | null }) {
  const differing = diff?.rows.filter((row) => row.same !== true) ?? [];
  return (
    <div className="flex flex-col gap-3">
      <form method="get" action={projectFile(projectId)} className="grid items-end gap-3 rounded-lg border border-border/60 bg-card/60 p-4 @2xl:grid-cols-[1fr_1fr_auto]" aria-label="Stufen vergleichen">
        <input type="hidden" name="tab" value="variables" />
        <StageSelect name="a" label="Stufe" value={diff?.a ?? "development"} />
        <StageSelect name="b" label="verglichen mit" value={diff?.b ?? "production"} />
        <Button type="submit" variant="outline" size="sm">
          Vergleichen
        </Button>
      </form>
      {diff ? (
        diff.rows.length ? (
          <>
            <p className="text-sm text-muted-foreground" role="status">
              {diff.rows.length - differing.length} gleich, {differing.length} verschieden oder fehlend.
            </p>
            <Table caption={`${STAGE_LABELS[diff.a]} und ${STAGE_LABELS[diff.b]} im Vergleich`} columns={[{ label: "Name" }, { label: STAGE_LABELS[diff.a] }, { label: STAGE_LABELS[diff.b] }, { label: "Wert" }]}>
              {diff.rows.map((row) => (
                <tr key={row.name}>
                  <td className="font-mono text-xs">{row.name}</td>
                  <td className="text-xs text-muted-foreground">{row.a ? originLabel(row.a, diff.a) : "fehlt"}</td>
                  <td className="text-xs text-muted-foreground">{row.b ? originLabel(row.b, diff.b) : "fehlt"}</td>
                  <td className={row.same === true ? "text-xs text-muted-foreground" : "text-xs font-medium"}>{verdict(row)}</td>
                </tr>
              ))}
            </Table>
          </>
        ) : (
          <Nothing>Keine der beiden Stufen hat eine Variable.</Nothing>
        )
      ) : null}
    </div>
  );
}
