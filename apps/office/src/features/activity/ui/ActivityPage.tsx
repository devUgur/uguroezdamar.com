import Link from "next/link";
import { Badge, Button } from "@ugur/ui";
import { tokens, usd } from "@/src/lib/format";
import { chatHref } from "@/src/lib/place";
import { accountText, coderName, codersText, READY_LABEL, readinessOf, type ReadyState } from "@/src/lib/seat";
import { Block, Dot, listBox, Nothing, Notice, Page, Table, textLink } from "@/src/ui/parts";
import { accountUse, seatName, span } from "../accounts";
import type { AccountUse, Activity, ActivityRun, ActivitySeat } from "../types";
import { LiveRefresh } from "./LiveRefresh";
import { PlanQuotaBlock } from "./PlanQuotaBlock";

const TONE: Record<ReadyState, "good" | "quiet" | "bad"> = { ready: "good", working: "good", waiting: "bad", blocked: "bad", offline: "quiet" };
const STATUS: Record<string, string> = { running: "läuft", done: "fertig", failed: "fehlgeschlagen", stopped: "gestoppt", step_limit: "Schrittlimit" };
const KIND: Record<string, string> = { chat: "Gespräch", task: "Ticket", review: "QA-Prüfung" };
const PHASE: Record<string, string> = { source: "holt den Quellstand", coding: "programmiert", verify: "prüft" };
const clock = (ms: number) => new Date(ms).toLocaleString("de-DE", { timeZone: "Europe/Berlin", day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" });

/** With what a run worked: the CLI and its model on a machine, the model alone in the cloud. */
function worker(run: ActivityRun): string {
  return [run.coder ? coderName(run.coder) : null, run.model].filter(Boolean).join(" · ") || "–";
}

/** One workplace right now: what it does, for which project, since when, and the run that counts its tokens. */
function SeatNow({ seat, running, names, now }: { seat: ActivitySeat; running: ActivityRun[]; names: Record<string, string>; now: number }) {
  const { state } = readinessOf({ ...seat, device: null, lastSeenAt: null });
  const with_ = seat.kind === "node" ? codersText(seat.capabilities) : "API-Schlüssel der Anbieter";
  const talk = seat.answering ? running.find((run) => run.threadId === seat.answering) : undefined;
  return (
    <li className="flex flex-col gap-2 p-4">
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
        <p className="min-w-0 flex-1 basis-40 truncate text-sm font-medium">{seat.name}</p>
        <Badge variant="outline">
          <Dot tone={TONE[state]} />
          {READY_LABEL[state]}
        </Badge>
      </div>
      <p className="text-xs text-muted-foreground">{[seat.occupant.name, with_].filter(Boolean).join(" · ")}</p>
      {seat.jobs.map((job) => {
        const run = running.find((entry) => entry.threadId === job.threadId);
        return (
          <p key={job.threadId} className="text-sm">
            <Link href={chatHref(job.threadId, job.projectId)} className={textLink}>
              {job.title}
            </Link>
            <span className="text-muted-foreground">
              {" "}
              · {job.projectId ? (names[job.projectId] ?? job.projectId) : "ohne Projekt"} · {job.status === "waiting_approval" ? "wartet auf deine Freigabe" : (PHASE[job.phase ?? ""] ?? "arbeitet")} · seit {span(now - job.startedAt * 1000)}
              {run ? ` · ${worker(run)} · ${tokens(run.tokensIn)} ein, ${tokens(run.tokensOut)} aus` : ""}
            </span>
          </p>
        );
      })}
      {seat.answering ? (
        <p className="text-sm">
          <Link href={chatHref(seat.answering)} className={textLink}>
            Beantwortet ein Gespräch
          </Link>
          {talk ? <span className="text-muted-foreground"> · {worker(talk)} · seit {span(now - talk.startedAt)}</span> : null}
        </p>
      ) : null}
    </li>
  );
}

function AccountRow({ use }: { use: AccountUse }) {
  return (
    <tr>
      <td>
        <span className="block">{use.mode === "cloud" ? "Cloud" : use.coder ? coderName(use.coder) : "Coding-CLI (älterer Lauf)"}</span>
        <span className="block text-xs text-muted-foreground">{use.mode === "cloud" ? use.label : accountText({ mode: use.mode, label: use.label }, use.coder)}</span>
      </td>
      <td className="text-muted-foreground">{use.seats.join(", ")}</td>
      <td className="text-right tabular-nums">
        {use.runs}
        {use.running ? <span className="block text-xs text-muted-foreground">{use.running} laufen</span> : null}
        {use.failed ? <span className="block text-xs text-destructive">{use.failed} fehlgeschlagen</span> : null}
      </td>
      <td className="text-right tabular-nums">{span(use.activeMs)}</td>
      <td className="text-right font-mono text-xs whitespace-nowrap tabular-nums">
        {tokens(use.tokensIn)} / {tokens(use.tokensOut)}
      </td>
      <td className="text-right font-mono text-xs whitespace-nowrap tabular-nums">{use.mode === "subscription" ? "im Abo" : usd(use.costUsd)}</td>
    </tr>
  );
}

function RunLine({ run, seats, names, now }: { run: ActivityRun; seats: ActivitySeat[]; names: Record<string, string>; now: number }) {
  const what = run.title ?? KIND[run.kind] ?? run.kind;
  return (
    <tr>
      <td className="whitespace-nowrap text-muted-foreground tabular-nums">{clock(run.startedAt)}</td>
      <td>
        <span className="block">{run.threadId ? <Link href={chatHref(run.threadId, run.projectId)} className={textLink}>{what}</Link> : what}</span>
        <span className="block text-xs text-muted-foreground">{[run.title ? (KIND[run.kind] ?? run.kind) : null, run.projectId ? (names[run.projectId] ?? run.projectId) : "ohne Projekt"].filter(Boolean).join(" · ")}</span>
      </td>
      <td>
        <span className="block">{run.agent}</span>
        <span className="block text-xs text-muted-foreground">{seatName(run, seats)}</span>
      </td>
      <td>
        <span className="block">{worker(run)}</span>
        {run.seatId ? <span className="block text-xs text-muted-foreground">{accountText({ mode: run.accountMode ?? "subscription", label: run.account ?? "Abo" }, run.coder)}</span> : null}
      </td>
      <td className={run.status === "failed" ? "text-destructive" : undefined}>
        <span className="block">{STATUS[run.status] ?? run.status}</span>
        <span className="block text-xs text-muted-foreground">{span((run.endedAt ?? now) - run.startedAt)}</span>
      </td>
      <td className="text-right font-mono text-xs whitespace-nowrap tabular-nums">
        {run.seatId && run.accountMode !== "api" ? "im Abo" : usd(run.costUsd)}
        <span className="block text-muted-foreground">
          {tokens(run.tokensIn)} / {tokens(run.tokensOut)}
        </span>
      </td>
      <td className="text-right">
        <Link href={`/settings/usage/runs/${run.id}`} prefetch={false} className={`text-xs ${textLink}`}>
          Schritte
        </Link>
      </td>
    </tr>
  );
}

/** /settings/activity: what happens right now at each workplace, which account pays for it, and every run before. */
export function ActivityPage({ activity }: { activity: Activity }) {
  const { seats, today, recent, names, now, error } = activity;
  const running = today.filter((run) => run.status === "running");
  const accounts = accountUse(today, seats, now);
  return (
    <Page
      title="Aktivität"
      intro="Wer gerade woran arbeitet, an welchem Platz und mit welchem Konto. Darunter jeder Lauf einzeln; die Schritte eines Laufs und das Gespräch dazu sind einen Klick entfernt."
      actions={
        <>
          <LiveRefresh />
          <Button asChild variant="outline" size="sm">
            <Link href="/settings/usage">Verbrauch</Link>
          </Button>
        </>
      }
    >
      {error ? <Notice tone="error">{error}</Notice> : null}

      <Block title="Jetzt" hint="Jeder Arbeitsplatz setzt ein Ticket zur Zeit um oder beantwortet ein Gespräch. Zwei Rechner arbeiten gleichzeitig an zwei Tickets.">
        {seats.length ? (
          <ul className={listBox}>
            {seats.map((seat) => (
              <SeatNow key={seat.id} seat={seat} running={running} names={names} now={now} />
            ))}
          </ul>
        ) : (
          <Nothing>Kein Arbeitsplatz gefunden.</Nothing>
        )}
      </Block>

      <PlanQuotaBlock quota={activity.quota} policy={activity.policy} />

      <Block
        title="Konten heute"
        hint="Läufe seit Mitternacht (UTC), nach dem Konto, über das sie liefen. Rechner mit demselben Kontonamen teilen sich ein Abo und sein Kontingent. Ein Abo kostet nichts je Token; gezählt werden Läufe, Arbeitszeit und Tokens (ein / aus)."
      >
        {accounts.length ? (
          <Table caption="Konten heute" columns={[{ label: "Konto" }, { label: "Arbeitsplätze" }, { label: "Läufe", right: true }, { label: "Arbeitszeit", right: true }, { label: "Tokens", right: true }, { label: "Kosten", right: true }]}>
            {accounts.map((use) => (
              <AccountRow key={use.key} use={use} />
            ))}
          </Table>
        ) : (
          <Nothing>Heute lief noch nichts.</Nothing>
        )}
      </Block>

      <Block
        title="Verlauf"
        hint="Die neuesten Läufe der letzten sieben Tage."
        aside={
          <Link href="/settings/usage/runs" className={`text-xs ${textLink}`}>
            Alle Läufe mit Filter
          </Link>
        }
      >
        {recent.length ? (
          <Table caption="Verlauf" columns={[{ label: "Beginn" }, { label: "Was" }, { label: "Wer, wo" }, { label: "Womit" }, { label: "Stand" }, { label: "Verbrauch", right: true }, { label: "" }]}>
            {recent.map((run) => (
              <RunLine key={run.id} run={run} seats={seats} names={names} now={now} />
            ))}
          </Table>
        ) : (
          <Nothing>Noch kein Lauf in den letzten sieben Tagen.</Nothing>
        )}
      </Block>
    </Page>
  );
}
