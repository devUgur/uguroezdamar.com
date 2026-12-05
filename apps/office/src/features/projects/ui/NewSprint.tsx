import { Input, Textarea } from "@ugur/ui";
import { ActionForm, Submit } from "@/src/ui/ActionForm";
import { Labeled } from "@/src/ui/parts";
import { createSprint } from "../actions";

export function NewSprint({ projectId }: { projectId: string }) {
  return (
    <details className="rounded-lg border border-border/60 bg-card/60">
      <summary className="cursor-pointer px-4 py-3 text-sm font-medium">Neuer Sprint</summary>
      <ActionForm action={createSprint} values={{ projectId }} clear className="grid gap-4 border-t border-border/60 p-4 @2xl:grid-cols-3" aria-label="Neuer Sprint">
        <Labeled label="Name">
          <Input name="name" required maxLength={120} placeholder="z. B. Sprint 1" />
        </Labeled>
        <Labeled label="Start">
          <Input name="startsAt" type="date" />
        </Labeled>
        <Labeled label="Ende">
          <Input name="endsAt" type="date" />
        </Labeled>
        <Labeled label="Ziel" className="@2xl:col-span-3">
          <Textarea name="goal" rows={2} maxLength={2_000} />
        </Labeled>
        <Submit className="justify-self-start">Sprint anlegen</Submit>
      </ActionForm>
    </details>
  );
}
