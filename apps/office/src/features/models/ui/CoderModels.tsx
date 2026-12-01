import { ActionForm, InstantSelect } from "@/src/ui/ActionForm";
import { listBox, selectField } from "@/src/ui/parts";
import { setCoderModel } from "../actions";
import type { CoderEntry, CoderTier } from "../types";

const TIERS: { id: CoderTier; label: string; hint: string }[] = [
  { id: "small", label: "Klein", hint: "Tippfehler, Umbenennen, Doku" },
  { id: "standard", label: "Standard", hint: "gewöhnliche Umsetzung, Fehlersuche, Gespräche" },
  { id: "large", label: "Groß", hint: "Sicherheit, Architektur, Produktion; und nach einer Rückgabe der QA" },
];

/**
 * The model each coding CLI uses per class of ticket. Same shape as the roles' defaults above: a built-in choice, and
 * the owner's instead. The platform classifies the ticket; this says what the class means on a machine.
 */
export function CoderModels({ coders, canManage }: { coders: CoderEntry[]; canManage: boolean }) {
  return (
    <ul className={listBox}>
      {coders.map((coder) => (
        <li key={coder.id} className="flex flex-col gap-3 p-4">
          <p className="text-sm font-medium">{coder.label}</p>
          {coder.tiers ? (
            <div className="grid gap-3 @2xl:grid-cols-3">
              {TIERS.map((tier) => {
                const { builtin, chosen } = coder.tiers![tier.id];
                const name = (id: string) => coder.options.find((option) => option.id === id)?.label ?? id;
                return (
                  <ActionForm key={tier.id} action={setCoderModel} values={{ coder: coder.id, tier: tier.id }}>
                    <label className="flex min-w-0 flex-col gap-1.5 text-sm">
                      <span className="text-xs font-medium text-muted-foreground">{tier.label}</span>
                      <InstantSelect key={chosen ?? ""} name="model" aria-label={`${coder.label}, Klasse ${tier.label}`} defaultValue={chosen ?? ""} disabled={!canManage} className={selectField}>
                        <option value="">Eingebaut: {name(builtin)}</option>
                        {coder.options.map((option) => (
                          <option key={option.id} value={option.id}>
                            {option.label}
                            {option.note ? ` (${option.note})` : ""}
                          </option>
                        ))}
                      </InstantSelect>
                      <span className="text-xs text-muted-foreground">{tier.hint}</span>
                    </label>
                  </ActionForm>
                );
              })}
            </div>
          ) : (
            <p className="text-xs text-muted-foreground">Nutzt das Modell seines Abos; hier gibt es nichts zu wählen.</p>
          )}
        </li>
      ))}
    </ul>
  );
}
