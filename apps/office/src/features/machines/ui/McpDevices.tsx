import { ActionForm, Submit } from "@/src/ui/ActionForm";
import { Box, listBox, Nothing } from "@/src/ui/parts";
import { removeMcpDevice } from "../actions";
import type { Machines } from "../types";
import { AddMcpDevice } from "./AddMcpDevice";

const day = (seconds: number) => new Date(seconds * 1000).toLocaleDateString("de-DE", { timeZone: "Europe/Berlin" });

/**
 * The devices on which Claude Code or Claude Desktop use the platform as an MCP server (ADR 0058, B6): there one talks
 * to Claude, and initiatives, answers and plans arise here. Each device has its own token; revoking one ends only it.
 */
export function McpDevices({ mcp }: { mcp: Machines["mcp"] }) {
  return (
    <Box className="flex flex-col gap-4">
      <p className="text-sm text-muted-foreground">
        Werkzeuge: Projekte lesen, Vorhaben starten, Rückfragen beantworten, Pläne lesen und ändern lassen, Skills der Agenten. Freigeben bleibt hier im Office.
        {mcp.endpoint ? <> Adresse: <code className="font-mono text-xs">{mcp.endpoint}</code></> : null}
      </p>
      {mcp.devices.length ? (
        <ul className={listBox}>
          {mcp.devices.map((device) => (
            <li key={device.id} className="flex flex-wrap items-center justify-between gap-3 px-4 py-3 text-sm">
              <span className="min-w-0">
                <span className="font-medium">{device.name}</span>
                <span className="text-muted-foreground"> · seit {day(device.createdAt)}{device.lastUsedAt ? `, zuletzt ${day(device.lastUsedAt)}` : ", noch nicht benutzt"}</span>
              </span>
              <ActionForm action={removeMcpDevice} values={{ deviceId: device.id }}>
                <Submit variant="outline" confirm="Wirklich widerrufen">Widerrufen</Submit>
              </ActionForm>
            </li>
          ))}
        </ul>
      ) : (
        <Nothing>Noch kein Gerät.</Nothing>
      )}
      <AddMcpDevice />
    </Box>
  );
}
