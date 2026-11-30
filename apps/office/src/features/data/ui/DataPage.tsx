import Link from "next/link";
import { Block, Box, listBox, Meter, Notice, Page, Stat } from "@/src/ui/parts";
import { count, moment } from "../format";
import type { DataOverview, InfraUsage } from "../types";
import { ReloadButton } from "./ReloadButton";

interface DataPageProps {
  data: DataOverview | null;
  infra: InfraUsage | null;
  /** Where the API answers. */
  api: string | null;
  error: string | null;
}

/** /settings/data: where everything is kept, how much there is, and the way into every table. */
export function DataPage({ data, infra, api, error }: DataPageProps) {
  const rows = data?.groups.flatMap((group) => group.tables).reduce((sum, table) => sum + table.rows, 0) ?? 0;
  return (
    <Page title="Datenbank" intro="Was die Agenten-API gespeichert hat, nur zum Ansehen. Schlüssel, Codes und Laufzeitwerte bleiben verdeckt." actions={data ? <ReloadButton /> : undefined}>
      {error ? <Notice tone="error">{error}</Notice> : null}
      {data ? (
        <>
          <div className="grid gap-3 @xl:grid-cols-2 @4xl:grid-cols-4">
            <Stat label="Umgebung" value={data.environment} hint={api?.replace(/^https?:\/\//, "")} />
            <Stat label="Datenbank" value={data.storage.database} hint={`Region ${data.storage.region}`} />
            <Stat label="Zeilen" value={count(rows)} hint={`${data.groups.flatMap((group) => group.tables).length} Tabellen`} />
            <Stat label="Zuletzt gespeichert" value={data.lastEventAt ? moment(data.lastEventAt) : "noch nichts"} hint="jüngstes Ereignis" />
          </div>
          <Block title="Weitere Ablagen">
            <Box className="grid gap-2 text-sm @xl:grid-cols-2">
              <p>
                <span className="text-muted-foreground">Konfiguration: </span>
                <span className="font-mono text-xs">{data.storage.config}</span>
              </p>
              <p>
                <span className="text-muted-foreground">Dateien: </span>
                <span className="font-mono text-xs">{data.storage.files}</span>
              </p>
            </Box>
          </Block>
          {infra?.available ? (
            <Block title="Auslastung heute" hint="Gegen die Tagesgrenzen des Cloudflare-Plans.">
              <ul className="grid gap-3 @2xl:grid-cols-2">
                {infra.measures.map((measure) => (
                  <li key={measure.key} className="flex flex-col gap-2 rounded-lg border border-border/60 bg-card/60 p-3">
                    <span className="flex items-baseline justify-between gap-2 text-sm">
                      {measure.label}
                      <span className="font-mono text-xs text-muted-foreground">
                        {count(measure.used)} / {count(measure.limit)}
                      </span>
                    </span>
                    <Meter label={`${measure.label} heute`} share={measure.share} warn={measure.warn} />
                  </li>
                ))}
              </ul>
            </Block>
          ) : null}
          <div className="grid items-start gap-6 @3xl:grid-cols-2">
            {data.groups.map((group) => (
              <Block key={group.name} title={group.name}>
                <ul className={listBox}>
                  {group.tables.map((table) => (
                    <li key={table.name}>
                      <Link href={`/settings/data/${table.name}`} prefetch={false} className="flex items-baseline justify-between gap-3 px-4 py-2 text-sm transition-colors hover:bg-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring">
                        <span className="min-w-0 truncate">
                          {table.label} <span className="font-mono text-xs text-muted-foreground">{table.name}</span>
                        </span>
                        <span className="font-mono text-xs text-muted-foreground">{count(table.rows)}</span>
                      </Link>
                    </li>
                  ))}
                </ul>
              </Block>
            ))}
          </div>
        </>
      ) : null}
    </Page>
  );
}
