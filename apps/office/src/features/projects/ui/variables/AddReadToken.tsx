"use client";

import { startTransition, useActionState } from "react";
import { Button, Input, Spinner } from "@ugur/ui";
import { CopyBlock } from "@/src/ui/CopyBlock";
import { Labeled, Notice, selectField } from "@/src/ui/parts";
import { createReadToken } from "../../variable-actions";
import { STAGE_LABELS, TARGETS } from "../../variable-types";

interface AddReadTokenProps {
  projectId: string;
  /** Where a CI job reads the variables; null when the office does not know the API's public address. */
  exportUrl: string | null;
}

/** Creates a read token and shows it once; neither the office nor the API can show it again. */
export function AddReadToken({ projectId, exportUrl }: AddReadTokenProps) {
  const [state, submit, pending] = useActionState(createReadToken, null);
  return (
    <div className="flex flex-col gap-3">
      <form
        className="grid items-end gap-3 rounded-lg border border-border/60 bg-card/60 p-4 @2xl:grid-cols-[1fr_11rem_8rem_auto]"
        aria-label="Lese-Token anlegen"
        onSubmit={(event) => {
          event.preventDefault();
          const data = new FormData(event.currentTarget);
          startTransition(() => submit(data));
        }}
      >
        <input type="hidden" name="projectId" value={projectId} readOnly />
        <Labeled label="Name">
          <Input name="name" required maxLength={60} placeholder="z. B. GitHub Actions · Deploy" />
        </Labeled>
        <Labeled label="Stufe">
          <select name="stage" defaultValue="production" className={selectField}>
            {TARGETS.map((target) => (
              <option key={target} value={target}>
                {STAGE_LABELS[target]}
              </option>
            ))}
          </select>
        </Labeled>
        <Labeled label="Gültig (Tage)">
          <Input name="days" type="number" min={1} max={365} defaultValue={90} required />
        </Labeled>
        <Button type="submit" size="sm" disabled={pending}>
          {pending ? <Spinner /> : null}
          Token anlegen
        </Button>
      </form>
      {state && !state.ok ? <Notice tone="error">{state.message}</Notice> : null}
      {state?.token ? (
        <div className="flex flex-col gap-2">
          <p className="text-sm text-muted-foreground">
            Das Token steht nur hier und nur jetzt. Lege es als Secret im Repository ab; geht es verloren, widerrufe es und lege ein neues an.
            {exportUrl ? " Der Workflow liest damit die Variablen dieser einen Stufe:" : null}
          </p>
          <CopyBlock command={state.token} label="Lese-Token" />
          {exportUrl ? <CopyBlock command={`curl -fsS -H "Authorization: Bearer $UGUR_VARS_TOKEN" ${exportUrl}`} label="Abruf der Variablen" /> : null}
        </div>
      ) : null}
    </div>
  );
}
