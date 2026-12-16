import { Input } from "@ugur/ui";
import { ActionForm, Submit } from "@/src/ui/ActionForm";
import { Box, Labeled, selectField } from "@/src/ui/parts";
import { setRouting } from "../actions";
import type { Priority, RoutingMode, RoutingPolicy } from "../types";

const MODES: { id: RoutingMode; label: string; hint: string }[] = [
  { id: "manual", label: "Fest", hint: "Je Rolle das gewählte Modell, dann die eingebaute Reihenfolge." },
  { id: "auto", label: "Auto", hint: "Alle Modelle mit Schlüssel; Qualität, Tempo, Preis und gelernte Zuverlässigkeit entscheiden." },
  { id: "free", label: "Auto-Free", hint: "Kostenlose Modelle aller Anbieter zuerst; mit dem Haken unten antwortet nach drei Ausfällen ein bezahltes." },
];

const PRIORITIES: { id: Priority; label: string }[] = [
  { id: "balanced", label: "Ausgewogen" },
  { id: "quality", label: "Qualität zuerst" },
  { id: "speed", label: "Tempo zuerst" },
  { id: "cost", label: "Preis zuerst" },
];

const check = "size-4 accent-primary";

/** Mode, priority and limits of the automatic choice (ADR 0066). One setting for all roles. */
export function RoutingSettings({ routing, canManage }: { routing: RoutingPolicy; canManage: boolean }) {
  return (
    <Box>
      <ActionForm action={setRouting} className="flex flex-col gap-4" aria-label="Modellauswahl">
        <fieldset className="flex flex-col gap-2" disabled={!canManage}>
          <legend className="pb-1 text-xs font-medium text-muted-foreground">Modus</legend>
          <div className="grid gap-2 @2xl:grid-cols-3">
            {MODES.map((mode) => (
              <label key={mode.id} className="cursor-pointer">
                <input type="radio" name="mode" value={mode.id} defaultChecked={routing.mode === mode.id} className="peer sr-only" />
                <span className="flex h-full flex-col gap-1 rounded-md border border-border p-3 text-sm transition-colors peer-checked:border-primary peer-checked:bg-primary/10 peer-focus-visible:ring-2 peer-focus-visible:ring-ring">
                  <span className="font-medium">{mode.label}</span>
                  <span className="text-xs text-muted-foreground">{mode.hint}</span>
                </span>
              </label>
            ))}
          </div>
        </fieldset>
        <div className="grid gap-4 @2xl:grid-cols-2">
          <Labeled label="Vorrang (Auto und Auto-Free)" hint="Verschiebt die Gewichte jeder Rolle; der Planer bleibt anspruchsvoll, die erste Antwort im Gespräch schnell.">
            <select name="priority" defaultValue={routing.priority} disabled={!canManage} className={selectField}>
              {PRIORITIES.map((priority) => (
                <option key={priority.id} value={priority.id}>
                  {priority.label}
                </option>
              ))}
            </select>
          </Labeled>
          <Labeled label="Höchstens Versuche je Schritt" hint="Jeder Versuch ist eine Anfrage an einen Anbieter. Modelle, die gerade ein Limit abwarten, kommen ans Ende.">
            <Input name="maxAttempts" type="number" min={1} max={12} defaultValue={routing.maxAttempts} disabled={!canManage} className="h-9" />
          </Labeled>
        </div>
        <div className="flex flex-col gap-2 text-sm">
          <label className="flex items-start gap-2">
            <input name="paidFallback" type="checkbox" defaultChecked={routing.paidFallback} disabled={!canManage} className={`${check} mt-0.5`} />
            <span>
              Billig zuerst: Auto-Free darf ein kostenpflichtiges Modell nehmen
              <span className="block text-xs text-muted-foreground">Nachdem drei kostenlose Modelle in einem Schritt ausfielen, innerhalb der Tagesbudgets. Ohne Haken nur kostenlose; findet sich keines, scheitert der Schritt mit einer klaren Meldung.</span>
            </span>
          </label>
          <label className="flex items-start gap-2">
            <input name="explore" type="checkbox" defaultChecked={routing.explore} disabled={!canManage} className={`${check} mt-0.5`} />
            <span>
              Neue Modelle ausprobieren
              <span className="block text-xs text-muted-foreground">Ein wenig Zufall nach der gelernten Unsicherheit: Neue Modelle bekommen eine Chance, und die Plattform bemerkt, wenn ein Anbieter besser oder schlechter wird.</span>
            </span>
          </label>
        </div>
        {canManage ? <Submit className="justify-self-start self-start">Übernehmen</Submit> : null}
      </ActionForm>
    </Box>
  );
}
