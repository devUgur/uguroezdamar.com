"use client";

import { memo, useMemo, useState, useTransition } from "react";
import { Select, SelectContent, SelectGroup, SelectItem, SelectLabel, SelectTrigger, SelectValue, toast } from "@ugur/ui";
import { chooseModel } from "../../actions";
import type { ModelCatalog, ModelChoice } from "../../types";

interface ModelPickerProps {
  threadId: string;
  value: ModelChoice | null;
  catalog: ModelCatalog;
  /** The agent's alias, shown for the default choice. */
  defaultAlias: string;
  /** Strict data policy in play: providers that may evaluate prompts are shown but cannot be chosen. */
  privateContent: boolean;
  onChanged: () => void;
}

const DEFAULT = "default";
const SEPARATOR = "::";

/** What the trigger says: the select itself would need every option rendered to know it. */
function labelOf(catalog: ModelCatalog, value: ModelChoice | null, defaultAlias: string): string {
  if (!value) return `Automatisch (${defaultAlias})`;
  const provider = catalog.providers.find((entry) => entry.id === value.provider);
  const model = provider?.models.find((entry) => entry.id === value.model);
  return `${provider?.shortLabel ?? value.provider} · ${model?.label ?? value.model}`;
}

/**
 * Provider and model for this thread. Only providers with a key list their models; keys are set under /models.
 * Radix renders every option even while the select is closed, to know their labels, and renders them anew whenever it
 * renders: with many models that cost a frame of every drawer it lies in. So the options exist only while it is open,
 * and the trigger says the label itself. The picker renders only when what it shows changes.
 */
export const ModelPicker = memo(function ModelPicker({ threadId, value, catalog, defaultAlias, privateContent, onChanged }: ModelPickerProps) {
  const [pending, startTransition] = useTransition();
  const [open, setOpen] = useState(false);
  const current = value ? `${value.provider}${SEPARATOR}${value.model}` : DEFAULT;
  const options = useMemo(
    () => (
      <>
        <SelectGroup>
          <SelectItem value={DEFAULT}>Automatisch ({defaultAlias})</SelectItem>
        </SelectGroup>
        {catalog.providers
          .filter((provider) => provider.available && provider.models.length)
          .map((provider) => (
            <SelectGroup key={provider.id}>
              <SelectLabel>{provider.label}</SelectLabel>
              {provider.models.map((model) => (
                <SelectItem key={model.id} value={`${provider.id}${SEPARATOR}${model.id}`} disabled={privateContent && provider.trainsOnData}>
                  {provider.shortLabel} · {model.label}
                  {provider.trainsOnData ? (
                    <span className="ml-2 text-xs text-muted-foreground">{privateContent ? "gesperrt: strenge Datenrichtlinie" : "wertet Daten aus"}</span>
                  ) : null}
                  {model.note ? <span className="ml-2 text-xs text-muted-foreground">{model.note}</span> : null}
                </SelectItem>
              ))}
            </SelectGroup>
          ))}
        {catalog.providers.some((provider) => !provider.available) ? (
          <SelectGroup>
            <SelectLabel className="font-normal text-muted-foreground">Weitere Anbieter: Schlüssel unter „Modelle &amp; Schlüssel“ hinterlegen</SelectLabel>
          </SelectGroup>
        ) : null}
      </>
    ),
    [catalog, defaultAlias, privateContent],
  );

  function change(next: string) {
    const [provider, model] = next === DEFAULT ? [] : next.split(SEPARATOR);
    startTransition(async () => {
      const result = await chooseModel(threadId, provider && model ? { provider, model } : null);
      if (!result.ok) toast.error(result.error ?? "Modell konnte nicht gesetzt werden.");
      else onChanged();
    });
  }

  return (
    <Select value={current} onValueChange={change} disabled={pending} open={open} onOpenChange={setOpen}>
      <SelectTrigger className="h-8 w-auto max-w-40 min-w-0 justify-start gap-1 rounded-md border-0 bg-transparent px-2 text-xs text-muted-foreground shadow-none hover:bg-accent hover:text-foreground" aria-label="Modell">
        <SelectValue>{labelOf(catalog, value, defaultAlias)}</SelectValue>
      </SelectTrigger>
      <SelectContent>{open ? options : null}</SelectContent>
    </Select>
  );
});
