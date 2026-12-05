"use client";

import { useEffect, useState, useTransition } from "react";
import { Button, Field, FieldDescription, FieldGroup, FieldLabel, Input, Select, SelectContent, SelectGroup, SelectItem, SelectLabel, SelectTrigger, SelectValue, Skeleton, Spinner, ToggleGroup, ToggleGroupItem, toast } from "@ugur/ui";
import { loadAgentSettings, saveAgentSettings } from "../../actions";
import type { AgentSettingsForm } from "../../types";

const SEPARATOR = "::";
/** The selects need a value for "nothing of its own". */
const STANDARD = "standard";
const EFFORTS = [
  { value: STANDARD, label: "Standard", hint: "So, wie der Anbieter es vorgibt." },
  { value: "low", label: "Niedrig", hint: "Schnell und günstig." },
  { value: "medium", label: "Mittel", hint: "Ausgewogen." },
  { value: "high", label: "Hoch", hint: "Gründlich, dafür langsamer und teurer." },
] as const;

interface AgentSettingsPanelProps {
  agentId: string;
  /** Called after a save, so the configuration shows the new chain and limits. */
  onSaved: () => void;
}

/**
 * The owner's levers for one employee: which model it tries first, how hard it thinks, how many steps a run may take
 * and its daily budget. Everyone else sees the values read-only.
 */
export function AgentSettingsPanel({ agentId, onSaved }: AgentSettingsPanelProps) {
  const [form, setForm] = useState<AgentSettingsForm | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    setForm(null);
    loadAgentSettings(agentId)
      .then((loaded) => !cancelled && setForm(loaded))
      .catch((failure: unknown) => !cancelled && setError(failure instanceof Error ? failure.message : "Einstellungen konnten nicht geladen werden."));
    return () => {
      cancelled = true;
    };
  }, [agentId]);

  if (error) return <p className="text-sm text-destructive">{error}</p>;
  if (!form) {
    return (
      <div role="status" aria-label="Einstellungen werden geladen" className="flex flex-col gap-5">
        <Skeleton className="h-14" />
        <Skeleton className="h-14" />
        <Skeleton className="h-14" />
      </div>
    );
  }
  return (
    <SettingsForm
      // A saved version starts the fields anew.
      key={form.settings.version}
      agentId={agentId}
      form={form}
      onSaved={(settings) => {
        setForm({ ...form, settings });
        onSaved();
      }}
    />
  );
}

interface SettingsFormProps {
  agentId: string;
  form: AgentSettingsForm;
  onSaved: (settings: AgentSettingsForm["settings"]) => void;
}

function SettingsForm({ agentId, form, onSaved }: SettingsFormProps) {
  const { settings, catalog, canManage } = form;
  const [pending, startTransition] = useTransition();
  const [model, setModel] = useState(settings.model ? `${settings.model.provider}${SEPARATOR}${settings.model.model}` : STANDARD);
  const [effort, setEffort] = useState<(typeof EFFORTS)[number]["value"]>(settings.effort ?? STANDARD);
  const providers = catalog.providers.filter((provider) => provider.available && provider.models.length);

  function submit(data: FormData) {
    const [provider, ...name] = model.split(SEPARATOR);
    const number = (key: string) => {
      const value = String(data.get(key) ?? "").trim().replace(",", ".");
      return value ? Number(value) : null;
    };
    startTransition(async () => {
      const result = await saveAgentSettings(agentId, {
        model: model !== STANDARD && provider ? { provider, model: name.join(SEPARATOR) } : null,
        effort: effort === STANDARD ? null : effort,
        maxSteps: number("maxSteps"),
        dailyBudgetUsd: number("dailyBudgetUsd"),
        version: settings.version,
      });
      if (!result.ok || !result.settings) {
        toast.error(result.error ?? "Speichern fehlgeschlagen.");
        return;
      }
      toast.success("Einstellungen gespeichert. Sie gelten ab dem nächsten Lauf.");
      onSaved(result.settings);
    });
  }

  return (
    <form action={submit}>
      <FieldGroup className="gap-6">
        <Field data-disabled={!canManage}>
          <FieldLabel htmlFor="agent-model">Modell</FieldLabel>
          <Select value={model} onValueChange={setModel} disabled={!canManage}>
            <SelectTrigger id="agent-model" className="h-9 w-full rounded-md px-3">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectGroup>
                <SelectItem value={STANDARD}>Rolle entscheidet (Standard)</SelectItem>
              </SelectGroup>
              {providers.map((provider) => (
                <SelectGroup key={provider.id}>
                  <SelectLabel>
                    {provider.label}
                    {provider.trainsOnData ? " · wertet Daten aus" : ""}
                  </SelectLabel>
                  {provider.models.map((entry) => (
                    <SelectItem key={entry.id} value={`${provider.id}${SEPARATOR}${entry.id}`}>
                      {entry.label}
                    </SelectItem>
                  ))}
                </SelectGroup>
              ))}
            </SelectContent>
          </Select>
          <FieldDescription>Womit der Agent es zuerst versucht. In Projekten mit strenger Datenrichtlinie wird ein auswertendes Modell übersprungen.</FieldDescription>
        </Field>

        <Field data-disabled={!canManage}>
          <FieldLabel id="agent-effort">Denkaufwand</FieldLabel>
          <ToggleGroup type="single" variant="outline" size="sm" value={effort} onValueChange={(value) => setEffort((current) => EFFORTS.find((entry) => entry.value === value)?.value ?? current)} disabled={!canManage} aria-labelledby="agent-effort" className="w-full">
            {EFFORTS.map((entry) => (
              <ToggleGroupItem key={entry.value} value={entry.value} className="flex-1 px-1.5">
                {entry.label}
              </ToggleGroupItem>
            ))}
          </ToggleGroup>
          <FieldDescription>{EFFORTS.find((entry) => entry.value === effort)?.hint} Wirkt bei Claude, OpenAI, Gemini und xAI.</FieldDescription>
        </Field>

        <div className="grid grid-cols-2 gap-4">
          <Field data-disabled={!canManage}>
            <FieldLabel htmlFor="agent-steps">Schritte je Lauf</FieldLabel>
            <Input id="agent-steps" name="maxSteps" type="number" inputMode="numeric" min={4} max={60} step={1} defaultValue={settings.maxSteps ?? ""} placeholder="24" disabled={!canManage} />
            <FieldDescription>4 bis 60</FieldDescription>
          </Field>
          <Field data-disabled={!canManage}>
            <FieldLabel htmlFor="agent-budget">Tagesbudget</FieldLabel>
            <Input id="agent-budget" name="dailyBudgetUsd" type="number" inputMode="decimal" min={0} max={100} step={0.5} defaultValue={settings.dailyBudgetUsd ?? ""} placeholder="Standard" disabled={!canManage} />
            <FieldDescription>in US-Dollar</FieldDescription>
          </Field>
        </div>

        {canManage ? (
          <Button type="submit" disabled={pending} className="self-start">
            {pending ? <Spinner data-icon="inline-start" /> : null}
            Speichern
          </Button>
        ) : (
          <p className="text-xs text-muted-foreground">Ändern darf nur der Owner.</p>
        )}
        {settings.updatedBy ? <p className="text-xs text-muted-foreground">Zuletzt geändert von {settings.updatedBy}.</p> : null}
      </FieldGroup>
    </form>
  );
}
