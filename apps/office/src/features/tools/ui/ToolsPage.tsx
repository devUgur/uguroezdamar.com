import { Badge, Input } from "@ugur/ui";
import { ActionForm, Submit } from "@/src/ui/ActionForm";
import { Block, Box, Dot, Nothing, Notice, Page, selectField } from "@/src/ui/parts";
import { connectToolServer, refreshToolServer, removeToolServer, updateToolServer } from "../actions";
import type { ToolServer, ToolServers } from "../types";

interface ToolsPageProps {
  data: ToolServers | null;
  team: { id: string; name: string }[];
  canManage: boolean;
  error: string | null;
}

const when = (seconds: number | null) => (seconds ? new Date(seconds * 1000).toLocaleString("de-DE", { timeZone: "Europe/Berlin", dateStyle: "short", timeStyle: "short" }) : "noch nie");
const check = "size-4 rounded border-input accent-primary";
const label = "flex flex-col gap-1 text-sm";

/** Who may use a server, how its calls are approved, and whether strict projects may use it: the same fields for a new and a connected server. */
function Rules({ team, server, canManage }: { team: ToolsPageProps["team"]; server?: ToolServer; canManage: boolean }) {
  return (
    <>
      <fieldset className="flex flex-col gap-1.5 text-sm" disabled={!canManage}>
        <legend className="mb-1 text-sm">Wer die Werkzeuge bekommt</legend>
        <div className="flex flex-wrap gap-x-4 gap-y-1.5">
          {team.map((agent) => (
            <label key={agent.id} className="inline-flex items-center gap-2">
              <input type="checkbox" name="agents" value={agent.id} defaultChecked={server?.agents.includes(agent.id)} className={check} />
              {agent.name}
            </label>
          ))}
        </div>
      </fieldset>
      <label className={label}>
        Freigabe
        <select name="mode" defaultValue={server?.mode ?? "ask"} disabled={!canManage} className={selectField}>
          <option value="ask">Jeder Aufruf wartet auf dich</option>
          <option value="read">Lesende Werkzeuge laufen allein, alles andere wartet auf dich</option>
        </select>
        <span className="text-xs text-muted-foreground">Ob ein Werkzeug nur liest, sagt der Server selbst. Wähle die zweite Möglichkeit nur für einen Server, dem du das glaubst.</span>
      </label>
      <label className="inline-flex items-start gap-2 text-sm">
        <input type="checkbox" name="strictOk" defaultChecked={server?.strictOk} disabled={!canManage} className={`${check} mt-0.5`} />
        <span>
          Auch in Projekten mit strenger Datenrichtlinie
          <span className="block text-xs text-muted-foreground">Der Server sieht, womit ein Werkzeug aufgerufen wird. Ohne Haken bekommen private Projekte seine Werkzeuge nicht.</span>
        </span>
      </label>
    </>
  );
}

function ServerCard({ server, team, canManage }: { server: ToolServer; team: ToolsPageProps["team"]; canManage: boolean }) {
  const state = !server.enabled ? "aus" : server.lastError ? "Fehler" : "verbunden";
  return (
    <Box className="flex min-w-0 flex-col gap-4">
      <header className="flex items-start gap-3">
        <div className="min-w-0 flex-1">
          <h3 className="truncate font-sans text-sm font-medium tracking-normal">{server.label}</h3>
          <p className="truncate font-mono text-xs text-muted-foreground">{server.url}</p>
        </div>
        <Badge variant="outline">
          <Dot tone={state === "verbunden" ? "good" : state === "Fehler" ? "bad" : "quiet"} />
          {state}
        </Badge>
      </header>
      {server.lastError ? <Notice tone="error">{server.lastError}</Notice> : null}
      <details>
        <summary className="cursor-pointer text-sm underline-offset-4 hover:underline">
          {server.tools.length} Werkzeuge <span className="text-xs text-muted-foreground">zuletzt gelesen {when(server.toolsAt)}</span>
        </summary>
        <ul className="mt-2 flex flex-col gap-2 text-sm">
          {server.tools.map((tool) => (
            <li key={tool.name} className="flex flex-col">
              <span className="flex flex-wrap items-center gap-2 font-mono text-xs">
                mcp_{server.name}_{tool.name}
                {tool.readOnly ? <span className="rounded bg-muted px-1.5 py-0.5 font-sans text-[11px]">liest laut Server nur</span> : null}
              </span>
              <span className="text-muted-foreground">{tool.description}</span>
            </li>
          ))}
        </ul>
      </details>
      <ActionForm action={updateToolServer} values={{ serverId: server.id }} className="flex flex-col gap-3 border-t border-border/60 pt-3">
        <Rules team={team} server={server} canManage={canManage} />
        <label className="inline-flex items-center gap-2 text-sm">
          <input type="checkbox" name="enabled" defaultChecked={server.enabled} disabled={!canManage} className={check} />
          Eingeschaltet
        </label>
        {canManage ? (
          <label className={label}>
            Token ersetzen
            <Input name="token" type="password" autoComplete="off" placeholder={server.hasToken ? "gespeichert; leer lassen, um ihn zu behalten" : "keiner gespeichert"} className="h-9" />
          </label>
        ) : null}
        {canManage ? <Submit variant="outline">Speichern</Submit> : null}
      </ActionForm>
      {canManage ? (
        <div className="flex flex-wrap gap-2">
          <ActionForm action={refreshToolServer} values={{ serverId: server.id }}>
            <Submit variant="ghost">Werkzeuge neu lesen</Submit>
          </ActionForm>
          <ActionForm action={removeToolServer} values={{ serverId: server.id }}>
            <Submit variant="ghost" confirm="Wirklich trennen?">
              Trennen
            </Submit>
          </ActionForm>
        </div>
      ) : null}
    </Box>
  );
}

/** /settings/tools: remote tool servers (MCP) the agents may use, and under which rules. */
export function ToolsPage({ data, team, canManage, error }: ToolsPageProps) {
  const servers = data?.servers ?? [];
  return (
    <Page
      title="Werkzeuge"
      intro="Fremde Werkzeuge für die Agenten, ohne neuen Code: Du verbindest einen MCP-Server, und die Mitarbeiter, die du auswählst, bekommen seine Werkzeuge. Jeder Aufruf läuft durch dieselben Regeln wie die eingebauten: Freigabe, Datenrichtlinie, Budget. Was jede Rolle von Haus aus kann, steht in ihrem Profil."
    >
      {error ? <Notice tone="error">{error}</Notice> : null}
      {data && !data.keyStore ? <Notice>Die Schlüsselablage ist nicht eingerichtet. Server ohne Token lassen sich verbinden; ein Token lässt sich erst speichern, wenn PROVIDER_KEYS_SECRET gesetzt ist.</Notice> : null}
      <Block title={`Verbundene Server (${servers.length})`} hint={data ? `Höchstens ${data.limits.servers} Server. Ein Lauf bekommt höchstens ${data.limits.toolsPerRun} fremde Werkzeuge: Jede Beschreibung geht in jeden Schritt ein und kostet Platz.` : undefined}>
        {servers.length ? (
          <ul className="grid items-start gap-3 @3xl:grid-cols-2">
            {servers.map((server) => (
              <li key={server.id}>
                <ServerCard server={server} team={team} canManage={canManage} />
              </li>
            ))}
          </ul>
        ) : error ? null : (
          <Nothing>Noch kein Server verbunden.</Nothing>
        )}
      </Block>
      {canManage ? (
        <Block title="Server verbinden" hint="Die Adresse eines MCP-Servers, der über https erreichbar ist (Streamable HTTP). Der Token wird verschlüsselt gespeichert und nie wieder angezeigt.">
          <Box>
            <ActionForm action={connectToolServer} clear className="flex flex-col gap-3">
              <div className="grid gap-3 @2xl:grid-cols-2">
                <label className={label}>
                  Kurzname
                  <Input name="name" required pattern="[a-z][a-z0-9]{1,19}" placeholder="z. B. sentry" className="h-9" />
                  <span className="text-xs text-muted-foreground">Kleinbuchstaben und Ziffern. Er steht im Namen jedes Werkzeugs: mcp_sentry_…</span>
                </label>
                <label className={label}>
                  Bezeichnung
                  <Input name="label" maxLength={60} placeholder="z. B. Sentry" className="h-9" />
                </label>
              </div>
              <label className={label}>
                Adresse
                <Input name="url" type="url" required placeholder="https://…/mcp" className="h-9" />
              </label>
              <label className={label}>
                Token (optional)
                <Input name="token" type="password" autoComplete="off" className="h-9" />
              </label>
              <Rules team={team} canManage />
              <Submit>Verbinden und Werkzeuge lesen</Submit>
            </ActionForm>
          </Box>
        </Block>
      ) : (
        <Notice>Verbinden und ändern darf nur der Owner.</Notice>
      )}
    </Page>
  );
}
