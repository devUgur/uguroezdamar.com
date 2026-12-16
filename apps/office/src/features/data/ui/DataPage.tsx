import Link from "next/link";
import { Block, Box, listBox, Notice, Page, Stat, textLink } from "@/src/ui/parts";
import { QuotaList } from "@/src/ui/quota/QuotaList";
import type { InfraUsage } from "@/src/ui/quota/types";
import { count, moment } from "../format";
import type { DataOverview } from "../types";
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
            <Block
              title="Auslastung"
              hint={`Gegen die Mengen des Plans (${infra.plan?.label ?? "unbekannt"}). Aufklappen zeigt Tage, Datenbanken und Preise.`}
              aside={
                <Link href="/settings/usage/infrastructure" className={`text-xs ${textLink}`}>
                  Alle Dienste
                </Link>
              }
            >
              <QuotaList quotas={infra.quotas} days={infra.days} services={["D1", "KV"]} />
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
                          {table.kept ? <span className="block truncate text-xs text-muted-foreground">{`Gelöscht nach ${table.kept.days} Tagen: ${table.kept.what}`}</span> : null}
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
