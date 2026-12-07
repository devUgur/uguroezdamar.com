import Link from "next/link";
import { Button } from "@ugur/ui";
import { SECTIONS } from "@/src/lib/settingsMenu";
import { Block, listBox, Nothing, Notice, Page, Stat } from "@/src/ui/parts";
import type { ConnectionsData } from "../../connection-queries";
import { byPlugin, tally, type ConnectionsView, type ListedConnection, type PluginInfo } from "../../connection-types";
import { CapabilityTable } from "./CapabilityTable";
import { ConnectionItem } from "./ConnectionItem";

const ORDER: Record<ListedConnection["state"], number> = { error: 0, warning: 1, unknown: 2, ok: 3 };

function Summary({ view }: { view: ConnectionsView }) {
  const count = tally(view.connections);
  return (
    <div className="grid grid-cols-2 gap-3 @2xl:grid-cols-4">
      <Stat label="Verbindungen" value={view.connections.length} hint={`${count.ok} bereit`} />
      <Stat label="Gestört" value={count.error} alert={count.error > 0} hint={count.error ? "mit Grund, unten rot" : "keine"} />
      <Stat label="Gerade nicht nutzbar" value={count.warning} hint="z. B. Rechner aus oder Server abgeschaltet" />
      <Stat label="Ungeprüft" value={count.unknown} hint="gelten als nutzbar" />
    </div>
  );
}

function PluginBlock({ plugin, connections, view, canManage }: { plugin: PluginInfo; connections: ListedConnection[]; view: ConnectionsView; canManage: boolean }) {
  const place = SECTIONS.find((section) => section.path === plugin.manage)?.label;
  const capabilityLabel = (id: string) => view.capabilities.find((capability) => capability.id === id)?.label ?? id;
  const sorted = [...connections].sort((a, b) => ORDER[a.state] - ORDER[b.state]);
  return (
    <Block
      title={`${plugin.label} (${connections.length})`}
      hint={`${plugin.text} ${plugin.cost.text}`}
      aside={
        <Button asChild variant="outline" size="sm">
          <Link href={plugin.manage}>{place ? `Verwalten unter ${place}` : "Verwalten"}</Link>
        </Button>
      }
    >
      {sorted.length ? (
        <ul className={listBox}>
          {sorted.map((connection) => (
            <ConnectionItem key={connection.id} connection={connection} capabilityLabel={capabilityLabel} canCheck={canManage && plugin.canCheck && connection.owner === "account"} />
          ))}
        </ul>
      ) : (
        <Nothing>Keine Verbindung dieser Art. Angelegt wird sie {place ? `unter ${place}` : "an ihrem Ort"}.</Nothing>
      )}
    </Block>
  );
}

/**
 * /settings/connections (structure plan S6, ADR 0071): everything that hangs on the account, in one place, with its
 * state and the projects that use it. Each connection is still set up where it always was; this page links there.
 */
export function ConnectionsPage({ data }: { data: ConnectionsData }) {
  const { view } = data;
  return (
    <Page
      title="Verbindungen"
      intro="Alles, was am Konto hängt: Modellanbieter, Coding-CLIs auf deinen Rechnern, GitHub, MCP-Server und wohin Apps ausgeliefert werden. Jede wird dort angelegt, wo sie schon immer steht; hier siehst du Zustand und Nutzung an einer Stelle."
    >
      {data.error ? <Notice tone="error">{data.error}</Notice> : null}
      {view ? (
        <>
          {view.failed.map((failed) => (
            <Notice key={failed.plugin} tone="error">
              {failed.label}: {failed.reason} Diese Verbindungen fehlen unten, sie sind nicht weg.
            </Notice>
          ))}
          <Summary view={view} />
          {byPlugin(view).map(({ plugin, connections }) => (
            <PluginBlock key={plugin.id} plugin={plugin} connections={connections} view={view} canManage={data.canManage} />
          ))}
          <Block title="Fähigkeiten" hint="Was ein Projekt benutzen kann. Für eine Fähigkeit ohne Plugin gibt es noch nichts anzuschließen; sie kommt mit ihrem Plugin dazu.">
            <CapabilityTable capabilities={view.capabilities} plugins={view.plugins} />
          </Block>
        </>
      ) : null}
    </Page>
  );
}
