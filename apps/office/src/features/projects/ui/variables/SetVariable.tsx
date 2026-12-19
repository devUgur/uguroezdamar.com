import { Input, Textarea } from "@ugur/ui";
import { ActionForm, Submit } from "@/src/ui/ActionForm";
import { Labeled, selectField } from "@/src/ui/parts";
import { setVariable } from "../../variable-actions";
import { STAGE_LABELS, VAULT_STAGES, type VariableOwner } from "../../variable-types";

interface SetVariableProps {
  owner: VariableOwner;
  /** The name that is open in the page: a new value for it is the usual next step. */
  name?: string;
}

/** Sets a value for one stage or for all. The field is never filled with a stored value. */
export function SetVariable({ owner, name }: SetVariableProps) {
  return (
    <ActionForm
      key={name ?? ""}
      action={setVariable}
      values={{ ownerKind: owner.kind, ownerId: owner.id }}
      clear
      className="grid items-end gap-3 rounded-lg border border-border/60 bg-card/60 p-4 @2xl:grid-cols-[1fr_11rem_11rem]"
      aria-label="Variable setzen"
    >
      <Labeled label="Name">
        <Input name="name" required pattern="[A-Za-z_][A-Za-z0-9_]*" maxLength={128} defaultValue={name} placeholder="STRIPE_SECRET_KEY" autoComplete="off" spellCheck={false} className="font-mono uppercase placeholder:normal-case" />
      </Labeled>
      <Labeled label="Stufe">
        <select name="stage" defaultValue="all" className={selectField}>
          {VAULT_STAGES.map((stage) => (
            <option key={stage} value={stage}>
              {STAGE_LABELS[stage]}
            </option>
          ))}
        </select>
      </Labeled>
      <Labeled label="Art">
        <select name="kind" defaultValue="secret" className={selectField}>
          <option value="secret">Geheim (verdeckt)</option>
          <option value="plain">Offen lesbar</option>
        </select>
      </Labeled>
      <Labeled label="Wert" className="@2xl:col-span-3">
        <Textarea name="value" required rows={3} autoComplete="off" spellCheck={false} className="font-mono text-xs" />
      </Labeled>
      <Labeled label="Notiz" className="@2xl:col-span-2">
        <Input name="note" maxLength={300} placeholder="Wofür, und woher der Wert kommt" />
      </Labeled>
      <label className="flex h-9 items-center gap-2 text-sm">
        <input type="checkbox" name="test" className="size-4 accent-primary" />
        Nur ein Testwert
      </label>
      <div className="@2xl:col-span-3">
        <Submit>Speichern</Submit>
      </div>
    </ActionForm>
  );
}
