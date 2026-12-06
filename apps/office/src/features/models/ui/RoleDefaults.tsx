import { ActionForm, InstantSelect } from "@/src/ui/ActionForm";
import { listBox, selectField } from "@/src/ui/parts";
import { setRoleModel } from "../actions";
import type { Catalog } from "../types";

export const ROLES: Record<string, string> = { "planner-strong": "Planer (stärkstes Modell)", "chef-smart": "Assistent und QA-Reviewer", coder: "Entwickler", talk: "Gespräche, erste Antwort (günstig)", "worker-cheap": "Hilfsaufgaben (günstig)" };

/** The model each role tries first; chosen is saved. Without a choice the built-in order applies. */
export function RoleDefaults({ catalog, canManage }: { catalog: Catalog; canManage: boolean }) {
  const offered = catalog.providers.filter((provider) => provider.available && provider.models.length);
  const short = (id: string) => catalog.providers.find((provider) => provider.id === id)?.shortLabel ?? id;
  return (
    <ul className={listBox}>
      {Object.entries(catalog.aliases).map(([alias, chain]) => {
        const chosen = catalog.defaults.find((entry) => entry.alias === alias);
        const value = chosen ? `${chosen.provider}::${chosen.model}` : "";
        return (
          <li key={alias} className="grid items-center gap-x-4 gap-y-2 p-4 @2xl:grid-cols-[1fr_18rem]">
            <div className="min-w-0">
              <p className="text-sm font-medium">{ROLES[alias] ?? alias}</p>
              <p className="text-xs text-muted-foreground">Eingebaut: {chain.map((target) => `${short(target.provider)} ${target.model}`).join(" → ")}</p>
            </div>
            <ActionForm action={setRoleModel} values={{ alias }}>
              <InstantSelect key={value} name="choice" aria-label={`Standardmodell: ${ROLES[alias] ?? alias}`} defaultValue={value} disabled={!canManage} className={selectField}>
                <option value="">Eingebaute Reihenfolge</option>
                {offered.map((provider) => (
                  <optgroup key={provider.id} label={`${provider.label}${provider.trainsOnData ? " (wertet Daten aus)" : ""}`}>
                    {provider.models.map((model) => (
                      <option key={model.id} value={`${provider.id}::${model.id}`}>
                        {model.label}
                      </option>
                    ))}
                  </optgroup>
                ))}
              </InstantSelect>
            </ActionForm>
          </li>
        );
      })}
    </ul>
  );
}
