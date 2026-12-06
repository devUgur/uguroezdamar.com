import Link from "next/link";
import { cn } from "@ugur/core";
import { Badge } from "@ugur/ui";
import { Nothing, Table } from "@/src/ui/parts";
import { STAGE_LABELS, VAULT_STAGES, type CellView, type NameRow } from "../../variable-types";

function Cell({ cell }: { cell: CellView }) {
  if (cell.state === "own") {
    // A plain one is configuration the owner may read; a secret one shows only that it is set.
    return cell.entry.kind === "plain" && cell.entry.value !== undefined ? (
      <span className="block max-w-44 truncate font-mono text-xs" title={cell.entry.value}>
        {cell.entry.value}
      </span>
    ) : (
      <span className="font-mono text-xs tracking-widest" role="img" aria-label="gesetzt, verdeckt">
        ••••••
      </span>
    );
  }
  if (cell.state === "inherited") return <span className="text-xs text-muted-foreground">{cell.label}</span>;
  if (cell.state === "missing") return <Badge variant="outline" className="text-muted-foreground">fehlt</Badge>;
  return (
    <span aria-hidden className="text-xs text-muted-foreground">
      –
    </span>
  );
}

interface VariableTableProps {
  rows: NameRow[];
  /** The address that opens a name in the page. */
  hrefOf: (name: string) => string;
  /** The name that is open. */
  selected?: string;
  empty: string;
}

/** Name × Stufe: what is set where, hidden, and where a stage gets its value from when it has none of its own. */
export function VariableTable({ rows, hrefOf, selected, empty }: VariableTableProps) {
  if (!rows.length) return <Nothing>{empty}</Nothing>;
  return (
    <Table caption="Variablen je Stufe" columns={[{ label: "Name" }, ...VAULT_STAGES.map((stage) => ({ label: STAGE_LABELS[stage] }))]}>
      {rows.map((row) => (
        <tr key={row.name} className={cn(row.name === selected && "bg-accent/60")}>
          <td>
            <span className="flex flex-wrap items-center gap-2">
              <Link href={hrefOf(row.name)} scroll={false} aria-current={row.name === selected ? "true" : undefined} className="font-mono text-xs underline-offset-4 hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">
                {row.name}
              </Link>
              {row.kind === "plain" ? <Badge variant="outline">offen</Badge> : null}
              {row.test ? <Badge variant="outline">Test</Badge> : null}
            </span>
          </td>
          {VAULT_STAGES.map((stage) => (
            <td key={stage}>
              <Cell cell={row.cells[stage]} />
            </td>
          ))}
        </tr>
      ))}
    </Table>
  );
}
