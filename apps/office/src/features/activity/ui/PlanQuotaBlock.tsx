import Link from "next/link";
import { Badge } from "@ugur/ui";
import { usd } from "@/src/lib/format";
import { coderName } from "@/src/lib/seat";
import { Block, Dot, listBox, Meter, Nothing, textLink } from "@/src/ui/parts";
import type { PlanGate, PlanPolicy, PlanQuota, PlanWindow } from "../types";

/** A window counts as nearly full from here on; the same share the host's limits warn at. */
const WARN_PERCENT = 70;
const clock = (ms: number) => new Date(ms).toLocaleString("de-DE", { timeZone: "Europe/Berlin", weekday: "short", hour: "2-digit", minute: "2-digit" });

function reset(window: PlanWindow): string | null {
  if (window.resetsAt === null) return null;
  return window.resetKnown ? `Reset ${clock(window.resetsAt)}` : `Reset spätestens ${clock(window.resetsAt)} (geschätzt)`;
}

/** One window: the plan's own share once it reported one, else how much the platform's runs used of a learned ceiling. */
function WindowLine({ label, window, hits }: { label: string; window: PlanWindow; hits: number }) {
  if (window.measured && window.usedPercent !== null) return <MeasuredLine label={label} window={window} percent={window.usedPercent} />;
  const used = `≈ ${usd(window.units)}`;
  const of = window.ceiling === null ? null : `von ≈ ${usd(window.ceiling)}`;
  return (
    <div className="flex flex-col gap-1.5">
      <p className="flex items-baseline justify-between gap-3 text-sm">
        {label}
        <span className="font-mono text-xs tabular-nums text-muted-foreground">{window.usedPercent === null ? "Decke unbekannt" : `${window.usedPercent} %`}</span>
      </p>
      {window.ceiling === null ? null : <Meter label={`${label}: ${window.usedPercent ?? 0} %`} share={window.units / window.ceiling} warn={(window.usedPercent ?? 0) >= WARN_PERCENT} />}
      <p className="text-xs tabular-nums text-muted-foreground">
        <span className="text-foreground">{used}</span> {of ? `${of} (gelernt aus ${hits === 1 ? "einem Treffer" : `${hits} Treffern`})` : "API-Gegenwert"}
        {reset(window) ? ` · ${reset(window)}` : ""}
      </p>
    </div>
  );
}

/** A window as the plan reported it: includes what the owner used elsewhere on the same plan. */
function MeasuredLine({ label, window, percent }: { label: string; window: PlanWindow; percent: number }) {
  return (
    <div className="flex flex-col gap-1.5">
      <p className="flex items-baseline justify-between gap-3 text-sm">
        {label}
        <span className="font-mono text-xs tabular-nums text-muted-foreground">{percent} %</span>
      </p>
      <Meter label={`${label}: ${percent} %`} share={percent / 100} warn={percent >= WARN_PERCENT} />
      <p className="text-xs tabular-nums text-muted-foreground">
        vom Abo gemeldet{reset(window) ? ` · ${reset(window)}` : ""}
      </p>
    </div>
  );
}

const REPORT_WORDS: Record<"warning" | "rejected", string> = { warning: "Abo warnt: bald an der Grenze", rejected: "Abo meldet: Grenze erreicht" };

/** Which classes of work the plan takes now, and the first reason one waits (ADR 0059, Z2). */
function Gates({ gates }: { gates: PlanGate[] }) {
  const held = gates.find((gate) => !gate.ok && gate.text);
  return (
    <div className="flex flex-col gap-1.5">
      <ul className="flex flex-wrap gap-x-4 gap-y-1 text-xs" aria-label="Was das Abo jetzt übernimmt">
        {gates.map((gate) => (
          <li key={gate.klass} className="flex items-center gap-1.5">
            <Dot tone={gate.ok ? "good" : "bad"} />
            {gate.label}
            <span className="sr-only">{gate.ok ? "läuft" : "wartet"}</span>
          </li>
        ))}
      </ul>
      {held ? <p className="text-xs text-muted-foreground">{held.text}</p> : null}
    </div>
  );
}

function AccountQuota({ quota }: { quota: PlanQuota }) {
  return (
    <li className="flex flex-col gap-3 p-4">
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
        <p className="min-w-0 flex-1 basis-40 truncate text-sm font-medium">
          {coderName(quota.coder)} · {quota.account}
        </p>
        {quota.limit && quota.limit.status !== "allowed" ? <Badge variant="outline">{REPORT_WORDS[quota.limit.status]}</Badge> : null}
        {quota.pausedUntil ? <Badge variant="outline">pausiert bis {clock(quota.pausedUntil)}</Badge> : null}
      </div>
      <div className="grid gap-4 @2xl:grid-cols-2">
        <WindowLine label="5-Stunden-Fenster" window={quota.session} hits={quota.hits} />
        <WindowLine label="Woche" window={quota.week} hits={quota.hits} />
      </div>
      {quota.gates?.length ? <Gates gates={quota.gates} /> : null}
    </li>
  );
}

/** The owner's rules in one sentence, with the way to change them. */
function PolicyLine({ policy }: { policy: PlanPolicy }) {
  const hours = policy.windowHours >= 24 ? "rund um die Uhr" : `von ${policy.windowStartHour} bis ${(policy.windowStartHour + policy.windowHours) % 24} Uhr`;
  return (
    <p className="text-xs text-muted-foreground">
      {policy.reservePercent} % jeder Woche bleiben dir. Arbeit ohne dich startet {hours}; Tickets bis 85 %, Planung bis 70 %, Hintergrund bis 50 % des 5-Stunden-Fensters.{" "}
      <Link href="/settings/usage/limits" className={textLink}>
        Ändern
      </Link>
    </p>
  );
}

/** How full each plan is, as far as the platform's own runs show it, and what it takes now (ADR 0059, Z1 and Z2). */
export function PlanQuotaBlock({ quota, policy }: { quota: PlanQuota[]; policy: PlanPolicy | null }) {
  return (
    <Block
      title="Kontingent der Abos"
      hint="Wie voll das 5-Stunden-Fenster und die Woche jedes Abos sind. „Vom Abo gemeldet“ heißt: Claude Code hat den Stand bei einem Lauf mitgeschickt, dein eigener Chat mit demselben Abo ist darin enthalten. Sonst schätzt die Plattform aus ihren eigenen Läufen (API-Gegenwert) und lernt die Decke, sobald ein Abo „Limit“ meldet; das ist eine Untergrenze. Wartet eine Arbeit auf das Abo, geht sie nicht teuer in die Cloud."
    >
      {policy ? <PolicyLine policy={policy} /> : null}
      {quota.length ? (
        <ul className={listBox}>
          {quota.map((entry) => (
            <AccountQuota key={`${entry.coder}|${entry.account}`} quota={entry} />
          ))}
        </ul>
      ) : (
        <Nothing>Noch kein Lauf über ein Abo.</Nothing>
      )}
    </Block>
  );
}
