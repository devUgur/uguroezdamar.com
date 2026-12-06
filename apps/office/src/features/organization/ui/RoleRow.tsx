import { ChevronRightIcon } from "lucide-react";
import { Input, Textarea } from "@ugur/ui";
import { ActionForm, Submit } from "@/src/ui/ActionForm";
import { Labeled } from "@/src/ui/parts";
import { updateRole } from "../actions";
import type { Role } from "../types";

/** One role profile: folded its purpose, unfolded to read or to change as a new version. */
export function RoleRow({ role, canManage }: { role: Role; canManage: boolean }) {
  return (
    <li>
      <details className="group">
        <summary className="flex cursor-pointer list-none items-center gap-3 px-4 py-3 transition-colors hover:bg-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring [&::-webkit-details-marker]:hidden">
          <span className="min-w-0 flex-1">
            <span className="block text-sm font-medium">{role.name}</span>
            <span className="block truncate text-xs text-muted-foreground">{role.purpose}</span>
          </span>
          <span className="font-mono text-xs text-muted-foreground">v{role.version}</span>
          <ChevronRightIcon aria-hidden className="size-4 shrink-0 text-muted-foreground transition-transform group-open:rotate-90" />
        </summary>
        <div className="border-t border-border/60 bg-background/30 p-4">
          {canManage ? (
            <ActionForm action={updateRole} values={{ id: role.id, version: role.version }} className="grid gap-4 @2xl:grid-cols-2" aria-label={role.name}>
              <Labeled label="Name">
                <Input name="name" required maxLength={120} defaultValue={role.name} />
              </Labeled>
              <Labeled label="Zweck">
                <Input name="purpose" required maxLength={1000} defaultValue={role.purpose} />
              </Labeled>
              <Labeled label="Verantwortung, ein Eintrag je Zeile">
                <Textarea name="responsibilities" rows={4} defaultValue={role.responsibilities.join("\n")} />
              </Labeled>
              <Labeled label="Fähigkeiten, ein Eintrag je Zeile">
                <Textarea name="capabilities" rows={4} defaultValue={role.capabilities.join("\n")} />
              </Labeled>
              <Submit className="justify-self-start">Als neue Version speichern</Submit>
            </ActionForm>
          ) : (
            <ul className="list-inside list-disc text-sm text-muted-foreground">
              {role.responsibilities.map((entry) => (
                <li key={entry}>{entry}</li>
              ))}
            </ul>
          )}
        </div>
      </details>
    </li>
  );
}
