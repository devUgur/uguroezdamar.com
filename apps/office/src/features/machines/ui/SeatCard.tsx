import Link from "next/link";
import { CloudIcon, MonitorIcon } from "lucide-react";
import { Badge, Button } from "@ugur/ui";
import { chatHref } from "@/src/lib/place";
import { ActionForm, Submit } from "@/src/ui/ActionForm";
import { CopyBlock } from "@/src/ui/CopyBlock";
import { Box, Dot } from "@/src/ui/parts";
import { removeMachine } from "../actions";
import { codersText, deviceText, READY_LABEL, readinessOf, seenText, twinText, type ReadyState } from "@/src/lib/seat";
import { missing, nodeId, when } from "../setup";
import type { Seat, Stage } from "../types";

interface SeatCardProps {
  seat: Seat;
  stage: Stage;
  names: Record<string, string>;
  canManage: boolean;
}

const TONE: Record<ReadyState, "good" | "quiet" | "bad"> = { ready: "good", working: "good", waiting: "bad", blocked: "bad", offline: "quiet" };
const RUN: Record<string, string> = { done: "fertig", failed: "fehlgeschlagen", stopped: "gestoppt", running: "läuft", step_limit: "Schrittgrenze" };

/** One workplace: the machine, what it works on, what it still lacks and what it did last. */
export function SeatCard({ seat, stage, names, canManage }: SeatCardProps) {
  const online = seat.status === "online";
  const { state } = readinessOf(seat);
  const isNode = seat.kind === "node";
  const lacks = missing(seat, stage);
  const project = (id: string | null) => (id ? (names[id] ?? id) : "alle Projekte");
  const Icon = isNode ? MonitorIcon : CloudIcon;
  return (
    <Box className="flex min-w-0 flex-col gap-4">
      <header className="flex items-start gap-3">
        <Icon aria-hidden className="mt-0.5 size-5 shrink-0 text-muted-foreground" />
        <div className="min-w-0 flex-1">
          <h3 className="truncate font-sans text-sm font-medium tracking-normal">{seat.name}</h3>
          <p className="text-xs text-muted-foreground">{[seat.occupant.name, deviceText(seat.device), isNode ? project(seat.projectId) : "immer da"].filter(Boolean).join(" · ")}</p>
        </div>
        <Badge variant="outline">
          <Dot tone={TONE[state]} />
          {READY_LABEL[state]}
        </Badge>
      </header>

      {seat.jobs.length ? (
        <ul className="flex flex-col gap-1 text-sm">
          {seat.jobs.map((job) => (
            <li key={job.threadId}>
              <Link href={chatHref(job.threadId)} className="underline-offset-4 hover:underline">
                {job.title}
              </Link>
              <span className="text-muted-foreground"> · {project(job.projectId)}</span>
            </li>
          ))}
        </ul>
      ) : (
        <p className="text-sm text-muted-foreground">
          {state === "ready" ? "Nimmt das nächste Ticket." : state === "blocked" ? "Verbunden, nimmt aber kein Ticket. Was fehlt, steht unten." : seat.lastSeenAt ? `Zuletzt da: ${when(seat.lastSeenAt * 1000)}` : "Noch nie verbunden."}
          {online && isNode && seat.lastSeenAt ? ` Letztes Lebenszeichen: ${seenText(seat.lastSeenAt, Date.now())}` : null}
        </p>
      )}

      {isNode && codersText(seat.capabilities) ? <p className="text-sm text-muted-foreground">Programmiert mit deinem Abo: {codersText(seat.capabilities)}</p> : null}

      {seat.sameMachineAs ? (
        <p role="status" className="border-t border-border/60 pt-3 text-sm">
          <span className="font-medium">Doppelt gekoppelt.</span> <span className="text-muted-foreground">{twinText(seat.sameMachineAs)}</span>
        </p>
      ) : null}

      {lacks.map((entry) => (
        <div key={entry.label} className="flex min-w-0 flex-col gap-1.5 border-t border-border/60 pt-3">
          <p className="text-sm">
            <span className="font-medium">{entry.label}.</span> <span className="text-muted-foreground">{entry.hint}</span>
          </p>
          {entry.command ? <CopyBlock command={entry.command} label={entry.label} /> : null}
        </div>
      ))}

      {seat.recent.length ? (
        <ul className="flex flex-col gap-1 border-t border-border/60 pt-3 text-xs text-muted-foreground">
          {seat.recent.slice(0, 3).map((run) => (
            <li key={run.runId} className="flex justify-between gap-3">
              <span className="min-w-0 truncate">{run.title ?? "Ohne Ticket"}</span>
              <span className={run.status === "failed" ? "shrink-0 text-destructive" : "shrink-0"}>
                {RUN[run.status] ?? run.status} · {when(run.startedAt)}
              </span>
            </li>
          ))}
        </ul>
      ) : null}

      <div className="flex flex-wrap gap-2">
        <Button asChild variant="outline" size="sm">
          <Link href={`/?select=seat:${encodeURIComponent(seat.id)}`}>Im Büro zeigen</Link>
        </Button>
        {isNode && canManage ? (
          <ActionForm action={removeMachine} values={{ nodeId: nodeId(seat) }}>
            <Submit variant="ghost" confirm="Wirklich entfernen?">
              Entfernen
            </Submit>
          </ActionForm>
        ) : null}
      </div>
    </Box>
  );
}
