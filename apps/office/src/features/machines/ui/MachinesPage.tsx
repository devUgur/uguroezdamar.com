import { CopyBlock } from "@/src/ui/CopyBlock";
import { Block, Box, Notice, Page } from "@/src/ui/parts";
import { MODEL_RULE } from "@/src/lib/seat";
import { connectSteps } from "../setup";
import type { Machines } from "../types";
import { McpDevices } from "./McpDevices";
import { SeatCard } from "./SeatCard";

/** /settings/machines: the workplaces where tickets are implemented, what they lack, and how to add one. */
export function MachinesPage({ data }: { data: Machines }) {
  const { seats, names, stage, origin, canManage, error, mcp } = data;
  return (
    <Page
      title="Rechner"
      intro="Jeder verbundene Computer ist ein Arbeitsplatz mit eigenem Entwickler und setzt ein Ticket zur Zeit um, mit dem Coding-CLI deines Abos. Verbunden heißt noch nicht arbeitsbereit: Jeder Platz sagt, was ihm fehlt. Ist keiner frei, übernimmt der Entwickler in der Cloud."
    >
      {error ? <Notice tone="error">{error}</Notice> : null}
      <Block title={`Arbeitsplätze (${seats.length})`} hint={MODEL_RULE}>
        <ul className="grid items-start gap-3 @3xl:grid-cols-2">
          {seats.map((seat) => (
            <li key={seat.id}>
              <SeatCard seat={seat} stage={stage} names={names} canManage={canManage} />
            </li>
          ))}
        </ul>
      </Block>
      {canManage ? (
        <Block title="Rechner oder Server verbinden" hint="Geht auf Windows, macOS und Linux, auch auf einem gemieteten Server.">
          <Box>
            <ol className="flex flex-col gap-6">
              {connectSteps(stage, origin).map((step, index) => (
                <li key={step.title} className="grid grid-cols-[auto_1fr] gap-x-3 gap-y-2">
                  <span aria-hidden className="flex size-6 items-center justify-center rounded-full border border-border/60 font-mono text-xs">
                    {index + 1}
                  </span>
                  <h3 className="font-sans text-sm leading-6 font-medium tracking-normal">{step.title}</h3>
                  <div className="col-start-2 flex min-w-0 flex-col gap-2">
                    <p className="max-w-prose text-sm text-muted-foreground">{step.text}</p>
                    {step.commands.map((command) => (
                      <CopyBlock key={command} command={command} label={step.title} />
                    ))}
                  </div>
                </li>
              ))}
            </ol>
          </Box>
        </Block>
      ) : (
        <Notice>Verbinden und entfernen darf nur der Owner.</Notice>
      )}
      {canManage ? (
        <Block title={`Claude Code und Claude Desktop (${mcp.devices.length})`} hint="Die Plattform als MCP-Server: im Gespräch mit Claude auf deinem Gerät Vorhaben starten und Rückfragen beantworten.">
          <McpDevices mcp={mcp} />
        </Block>
      ) : null}
    </Page>
  );
}
