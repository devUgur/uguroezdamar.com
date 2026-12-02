import { Input } from "@ugur/ui";
import { ActionForm, Submit } from "@/src/ui/ActionForm";
import { Labeled } from "@/src/ui/parts";
import { savePlanRules } from "../../actions";
import type { PlanRules } from "../../types";

/**
 * How the platform spends the plans on the machines (ADR 0059, Z2): what share of each week stays with the owner, and in
 * which hours work starts that nobody watches. Conversations with the owner are never held back.
 */
export function PlanRulesForm({ rules, canManage }: { rules: PlanRules; canManage: boolean }) {
  const end = (rules.windowStartHour + rules.windowHours) % 24;
  return (
    <div className="flex flex-col gap-3">
      <ActionForm action={savePlanRules} values={{ version: rules.version }} className="grid items-end gap-3 @xl:grid-cols-[1fr_1fr_1fr_auto]" aria-label="Regeln der Abos">
        <Labeled label="Reserve für dich (%)" hint="Anteil jeder Woche, den die Plattform nicht anrührt">
          <Input type="number" name="reservePercent" min={0} max={90} step={1} defaultValue={rules.reservePercent} disabled={!canManage} className="h-9" />
        </Labeled>
        <Labeled label="Arbeit ohne dich ab (Uhr)" hint={rules.timeZone}>
          <Input type="number" name="windowStartHour" min={0} max={23} step={1} defaultValue={rules.windowStartHour} disabled={!canManage} className="h-9" />
        </Labeled>
        <Labeled label="für Stunden" hint={rules.windowHours >= 24 ? "rund um die Uhr" : `bis ${end} Uhr`}>
          <Input type="number" name="windowHours" min={1} max={24} step={1} defaultValue={rules.windowHours} disabled={!canManage} className="h-9" />
        </Labeled>
        {canManage ? <Submit className="h-9">Speichern</Submit> : null}
      </ActionForm>
      <p className="text-xs text-muted-foreground">
        Je Klasse startet Arbeit über ein Abo nur bis zu einer Auslastung des 5-Stunden-Fensters: Tickets bis 85 %, Planung bis 70 %, Hintergrund bis 50 %. Über die Woche verteilt die Plattform den Rest gleichmäßig, mit einem Tag Vorlauf. Gespräche mit dir laufen immer. Wartet ein Ticket auf das Abo, geht es nicht in die Cloud.
      </p>
    </div>
  );
}
