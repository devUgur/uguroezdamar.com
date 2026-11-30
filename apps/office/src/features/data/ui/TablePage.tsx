import Link from "next/link";
import { ArrowLeftIcon, LockIcon } from "lucide-react";
import { Button } from "@ugur/ui";
import { Nothing, Notice, Page } from "@/src/ui/parts";
import { cellText } from "../format";
import type { DataTable } from "../types";
import { ReloadButton } from "./ReloadButton";

interface TablePageProps {
  data: DataTable | null;
  error: string | null;
}

/** /settings/data/[table]: the rows of one table, newest first. A long cell opens on click. */
export function TablePage({ data, error }: TablePageProps) {
  const base = data ? `/settings/data/${data.table.name}` : "/settings/data";
  return (
    <Page
      title={data?.table.label ?? "Tabelle"}
      intro={data ? `${data.table.group} · ${data.table.name}` : undefined}
      actions={
        <>
          <Button asChild variant="outline" size="sm">
            <Link href="/settings/data">
              <ArrowLeftIcon />
              Alle Tabellen
            </Link>
          </Button>
          <ReloadButton />
        </>
      }
    >
      {error ? <Notice tone="error">{error}</Notice> : null}
      {data?.rows.length ? (
        <>
          <div className="overflow-x-auto rounded-lg border border-border/60 bg-card/60 [scrollbar-width:thin]">
            <table className="w-full text-xs">
              <caption className="sr-only">{data.table.label}</caption>
              <thead className="text-left text-muted-foreground">
                <tr>
                  {data.columns.map((column) => (
                    <th key={column.name} scope="col" className="px-3 py-2 font-mono font-normal whitespace-nowrap">
                      {column.name}
                      {column.protected ? <LockIcon aria-label="geschützt" className="ml-1 inline size-3" /> : null}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {data.rows.map((row, index) => (
                  <tr key={data.offset + index} className="border-t border-border/60 align-top hover:bg-accent/50">
                    {row.map((value, at) => {
                      const column = data.columns[at]?.name ?? "";
                      const text = cellText(column, value);
                      return (
                        <td key={column} className="max-w-72 px-3 py-2">
                          {text.length > 60 ? (
                            <details>
                              <summary className="cursor-pointer list-none truncate [&::-webkit-details-marker]:hidden">{text.slice(0, 60)} …</summary>
                              <pre className="mt-1 max-h-72 w-72 overflow-auto rounded bg-muted p-2 font-mono break-words whitespace-pre-wrap">{text}</pre>
                            </details>
                          ) : (
                            <span className="whitespace-nowrap">{text}</span>
                          )}
                        </td>
                      );
                    })}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <nav aria-label="Seiten" className="flex items-center justify-between gap-3 text-xs text-muted-foreground">
            {data.offset > 0 ? (
              <Link href={`${base}?offset=${Math.max(0, data.offset - data.pageSize)}`} className="underline underline-offset-4">
                Neuere
              </Link>
            ) : (
              <span />
            )}
            <span>
              Zeilen {data.offset + 1} bis {data.offset + data.rows.length}
            </span>
            {data.more ? (
              <Link href={`${base}?offset=${data.offset + data.pageSize}`} className="underline underline-offset-4">
                Ältere
              </Link>
            ) : (
              <span />
            )}
          </nav>
        </>
      ) : data ? (
        <Nothing>Diese Tabelle ist leer.</Nothing>
      ) : null}
    </Page>
  );
}
