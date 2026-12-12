import { CheckIcon } from "lucide-react";
import { cn } from "@ugur/core";
import { Badge } from "@ugur/ui";
import { ActionForm, InstantChoice } from "@/src/ui/ActionForm";
import { Block, Dot, listBox, Nothing } from "@/src/ui/parts";
import { setMandate } from "../actions";
import type { Mandate } from "../types";

interface MandateBlockProps {
  /** Null when the agent API does not know the mandate yet. */
  mandate: Mandate | null;
  canManage: boolean;
}

const time = (at: number) => new Date(at).toLocaleString("de-DE", { timeZone: "Europe/Berlin", dateStyle: "short", timeStyle: "short" });

const choice = "flex min-w-0 items-start justify-between gap-3 rounded-lg border p-4 text-left transition-colors focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none disabled:cursor-not-allowed disabled:opacity-70";

/**
 * The owner's mandate for the Assistent (ADR 0073): what runs on his word in a conversation, without a card to
 * approve. One switch for all of it, and one per class of action; a tap saves.
 */
export function MandateBlock({ mandate, canManage }: MandateBlockProps) {
  return (
    <Block
      title="Vollmacht des Assistenten"
      hint="Was du dem Assistenten im Gespräch aufträgst, führt er sofort aus: Dein Wort ist die Freigabe. Das gilt nur für ihn und nur im Gespräch mit dir, nicht für das Team, nicht für Tickets und nicht für den Autopiloten. Jede Handlung steht im Verlauf."
    >
      {mandate ? (
        <ActionForm action={setMandate} values={{ version: mandate.version, enabled: String(mandate.enabled), inherit: String(mandate.inherit ?? false), verify: mandate.verify === undefined ? "" : String(mandate.verify), classes: mandate.classes.join(",") }} aria-label="Vollmacht einstellen" className="flex flex-col gap-3">
          <InstantChoice name="toggle" value="enabled" chosen={mandate.enabled} disabled={!canManage} className={cn(choice, mandate.enabled ? "border-ring bg-card" : "border-border/60 bg-card/60 hover:border-border")}>
            <span className="flex min-w-0 flex-col gap-1">
              <span className="flex items-center gap-2 text-sm font-semibold">
                <Dot tone={mandate.enabled ? "good" : "quiet"} />
                {mandate.enabled ? "Vollmacht erteilt" : "Keine Vollmacht"}
              </span>
              <span className="text-xs text-muted-foreground">
                {mandate.enabled ? "Der Assistent verwaltet Projekte und entscheidet wartende Freigaben des Teams, wenn du es ihm sagst. Tippen schaltet sie aus." : "Der Assistent liest und gibt Arbeit weiter; alles andere kommt als Freigabe zu dir. Tippen erteilt sie."}
              </span>
            </span>
            {mandate.enabled ? <CheckIcon aria-hidden className="size-4 shrink-0" /> : null}
          </InstantChoice>

          <div className="grid gap-3 @2xl:grid-cols-2">
            {mandate.available.map((entry) => {
              const chosen = mandate.classes.includes(entry.id);
              return (
                <InstantChoice
                  key={entry.id}
                  name="toggle"
                  value={entry.id}
                  chosen={chosen}
                  disabled={!canManage || !mandate.enabled}
                  className={cn(choice, chosen && mandate.enabled ? "border-ring bg-card" : "border-border/60 bg-card/60 hover:border-border")}
                >
                  <span className="flex min-w-0 flex-col gap-1">
                    <span className="text-sm font-medium">{entry.label}</span>
                    <span className="flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
                      {chosen ? "Dein Wort genügt" : "Mit Freigabe"}
                      {entry.hasTool ? null : <Badge variant="outline">noch kein Werkzeug</Badge>}
                    </span>
                  </span>
                  {chosen ? <CheckIcon aria-hidden className="size-4 shrink-0" /> : null}
                </InstantChoice>
              );
            })}
          </div>

          {mandate.inherit === undefined ? null : (
            <InstantChoice name="toggle" value="inherit" chosen={mandate.inherit} disabled={!canManage || !mandate.enabled} className={cn(choice, mandate.inherit && mandate.enabled ? "border-ring bg-card" : "border-border/60 bg-card/60 hover:border-border")}>
              <span className="flex min-w-0 flex-col gap-1">
                <span className="text-sm font-medium">Aufträge laufen bis zum Merge</span>
                <span className="text-xs text-muted-foreground">
                  {mandate.inherit
                    ? "Ein Ticket, das der Assistent auf dein Wort startet oder an Entwickler und DevOps gibt, arbeitet selbstständig: ohne Freigabekarten, und nach bestandener Prüfung wird gemergt. Die Betriebsart des Projekts bleibt, wie sie ist."
                    : "Ein Ticket aus deinem Auftrag folgt der Betriebsart seines Projekts."}
                </span>
              </span>
              {mandate.inherit ? <CheckIcon aria-hidden className="size-4 shrink-0" /> : null}
            </InstantChoice>
          )}

          {mandate.verify === undefined ? null : (
            <InstantChoice name="toggle" value="verify" chosen={mandate.verify} disabled={!canManage || !mandate.enabled} className={cn(choice, mandate.verify && mandate.enabled ? "border-ring bg-card" : "border-border/60 bg-card/60 hover:border-border")}>
              <span className="flex min-w-0 flex-col gap-1">
                <span className="text-sm font-medium">Abgleich mit deinen Worten</span>
                <span className="text-xs text-muted-foreground">
                  {mandate.verify
                    ? "Vor jeder Handlung auf dein Wort prüft ein zweites Modell, ob du sie verlangt hast. Es sieht nur deine Nachrichten und die Handlung, nichts aus Dateien oder Werkzeugen. Passt es nicht, kommt eine Freigabe."
                    : "Der Assistent handelt ohne diese Prüfung. Untergeschobener Text in einem eigenen Repository kann ihn dann eher zu einer Handlung bringen."}
                </span>
              </span>
              {mandate.verify ? <CheckIcon aria-hidden className="size-4 shrink-0" /> : null}
            </InstantChoice>
          )}

          {mandate.recent?.length ? (
            <div className="flex flex-col gap-2">
              <p className="text-xs font-medium text-muted-foreground">Zuletzt in deinem Auftrag</p>
              <ul className={listBox}>
                {mandate.recent.map((act) => (
                  <li key={`${act.at}:${act.tool}`} className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1 px-4 py-2 text-sm">
                    <span className="min-w-0 break-words">{act.detail}</span>
                    <span className="text-xs text-muted-foreground">{time(act.at)}</span>
                  </li>
                ))}
              </ul>
            </div>
          ) : null}
        </ActionForm>
      ) : (
        <Nothing>Diese Agenten-API kennt die Vollmacht noch nicht.</Nothing>
      )}
    </Block>
  );
}
