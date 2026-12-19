"use client";

import type { ReactNode } from "react";
import Link from "next/link";
import { MessageSquareIcon, SlidersHorizontalIcon } from "lucide-react";
import { Button, Empty, EmptyDescription, EmptyHeader, EmptyTitle } from "@ugur/ui";
import { BLOCKER, codersText, memoryText, platformText, readinessOf, seenText, twinText } from "@/src/lib/seat";
import type { OfficeDelivery, Seat, SeatRun } from "../../types";
import { runningStep } from "../board/progress";
import { StepProgress } from "../board/StepProgress";
import { ThreadLink } from "../chat/ThreadLink";
import { Facts } from "../office/ConfigParts";
import { isWaiting } from "../office/seats";
import { groupTitle, rowButton, rowList } from "./frame";
import type { Selection } from "./selection";

interface SeatWorkProps {
  seat: Seat;
  deliveries: OfficeDelivery[];
  projectName: (id: string | null) => string;
  onSelect: (selection: Selection) => void;
}

const RUN_STATUS: Record<string, string> = {
  done: "fertig",
  failed: "fehlgeschlagen",
  stopped: "gestoppt",
  step_limit: "Schrittgrenze erreicht",
};

const time = (ms: number) =>
  new Date(ms).toLocaleString("de-DE", {
    dateStyle: "short",
    timeStyle: "short",
  });

/** What the machine itself reported with its last sign of life; nothing here is typed in by hand. */
function deviceRows(
  { kind, device, capabilities, projectId, lastSeenAt, status }: Seat,
  projectName: SeatWorkProps["projectName"],
): [string, ReactNode][] {
  const rows: [string, ReactNode][] = [];
  if (device?.hostname) rows.push(["Computer", device.hostname]);
  if (device?.platform)
    rows.push([
      "System",
      [platformText(device.platform), device.architecture]
        .filter(Boolean)
        .join(" · "),
    ]);
  if (device?.logicalCpus)
    rows.push(["Prozessor", `${device.logicalCpus} Kerne`]);
  if (device?.memoryBytes)
    rows.push(["Speicher", memoryText(device.memoryBytes)]);
  if (capabilities) {
    rows.push([
      "Programmiert mit",
      codersText(capabilities) ?? "kein Abo angemeldet",
    ]);
    rows.push(["Docker", capabilities.containers ? "läuft" : "läuft nicht"]);
  }
  rows.push([
    "Arbeitet für",
    projectId ? projectName(projectId) : "alle Projekte",
  ]);
  if (kind === "node" && lastSeenAt)
    rows.push([
      status === "offline" ? "Zuletzt da" : "Lebenszeichen",
      status === "offline"
        ? time(lastSeenAt * 1000)
        : seenText(lastSeenAt, Date.now()),
    ]);
  return rows;
}

function Run({
  run,
  onSelect,
}: {
  run: SeatRun;
  onSelect: SeatWorkProps["onSelect"];
}) {
  const { taskId } = run;
  const text = (
    <>
      <span className="line-clamp-2 text-sm">{run.title ?? "Ohne Ticket"}</span>
      <span className="text-xs text-muted-foreground">
        {RUN_STATUS[run.status] ?? run.status} · {time(run.startedAt)}
        {run.endedAt
          ? ` · ${Math.max(1, Math.round((run.endedAt - run.startedAt) / 60_000))} Min.`
          : ""}
      </span>
    </>
  );
  if (!taskId)
    return <div className="flex flex-col gap-0.5 px-3 py-2.5">{text}</div>;
  return (
    <button
      type="button"
      onClick={() => onSelect({ kind: "task", id: taskId })}
      className={rowButton}
    >
      {text}
    </button>
  );
}

/** The workplace itself: what runs there now, what the place lacks, the machine as it reported itself, and its last runs. */
export function SeatWork({ seat, deliveries, projectName, onSelect }: SeatWorkProps) {
  const { state: ready, blockers } = readinessOf(seat);
  return (
    <>
          {seat.jobs.map((job) => {
            const step = runningStep(
              deliveries.find((delivery) => delivery.taskId === job.taskId),
            );
            return (
              <section
                key={job.threadId}
                aria-label="Laufender Auftrag"
                className="flex flex-col gap-3 rounded-lg border border-border bg-card p-3"
              >
                <button
                  type="button"
                  onClick={() => onSelect({ kind: "task", id: job.taskId })}
                  className="flex flex-col gap-0.5 rounded-sm text-left hover:underline hover:underline-offset-4 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                >
                  <span className="text-xs text-muted-foreground">
                    {isWaiting(job)
                      ? "Wartet auf deine Freigabe"
                      : "Läuft gerade"}{" "}
                    · {projectName(job.projectId)}
                  </span>
                  <span className="text-sm">{job.title}</span>
                </button>
                {step ? <StepProgress step={step} /> : null}
                {/* The run step by step, as it happens on this machine or in the cloud (ADR 0049). */}
                <div className="flex flex-wrap gap-2">
                  {isWaiting(job) ? (
                    <Button
                      type="button"
                      size="sm"
                      onClick={() => onSelect({ kind: "approvals" })}
                    >
                      Freigabe ansehen
                    </Button>
                  ) : null}
                  <Button asChild variant="outline" size="sm">
                    <ThreadLink threadId={job.threadId}>
                      <MessageSquareIcon data-icon="inline-start" />
                      Live-Protokoll
                    </ThreadLink>
                  </Button>
                </div>
              </section>
            );
          })}

          {seat.sameMachineAs || (ready !== "offline" && blockers.length) ? (
            <section
              aria-label="Was diesem Platz fehlt"
              className="flex flex-col gap-2 rounded-lg border border-destructive/40 bg-destructive/10 p-3 text-sm"
            >
              {seat.sameMachineAs ? (
                <p>{twinText(seat.sameMachineAs)}</p>
              ) : null}
              {ready === "offline"
                ? null
                : blockers.map((blocker) => (
                    <p key={blocker}>
                      <span className="font-medium">
                        {BLOCKER[blocker].label}.
                      </span>{" "}
                      {BLOCKER[blocker].hint}
                    </p>
                  ))}
              {ready !== "offline" && blockers.length ? (
                <Link
                  href="/settings/machines"
                  className="self-start underline underline-offset-4"
                >
                  Befehle unter Einstellungen → Rechner
                </Link>
              ) : null}
            </section>
          ) : null}

          <section className="flex flex-col gap-2">
            <h3 className={groupTitle}>
              {seat.kind === "cloud" ? "Umgebung" : "Gerät"}
            </h3>
            <Facts rows={deviceRows(seat, projectName)} />
          </section>

          <section className="flex flex-col gap-2">
            <h3 className={groupTitle}>Letzte Läufe</h3>
            {seat.recent.length ? (
              <ul className={rowList}>
                {seat.recent.map((run) => (
                  <li key={run.runId}>
                    <Run run={run} onSelect={onSelect} />
                  </li>
                ))}
              </ul>
            ) : (
              <Empty className="border p-4">
                <EmptyHeader>
                  <EmptyTitle className="text-sm">
                    Noch nichts gelaufen
                  </EmptyTitle>
                  <EmptyDescription className="text-xs">
                    Aufträge dieses Platzes erscheinen hier.
                  </EmptyDescription>
                </EmptyHeader>
              </Empty>
            )}
          </section>

          <div className="flex flex-wrap gap-2">
            <Button asChild variant="ghost" size="sm">
              <Link href="/settings/machines">
                <SlidersHorizontalIcon data-icon="inline-start" />
                Rechner verwalten
              </Link>
            </Button>
          </div>
    </>
  );
}
