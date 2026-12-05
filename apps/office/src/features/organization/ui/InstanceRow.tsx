import Link from "next/link";
import { SlidersHorizontalIcon } from "lucide-react";
import { Button, Input } from "@ugur/ui";
import { ActionForm, Submit } from "@/src/ui/ActionForm";
import { Dot, Labeled, selectField } from "@/src/ui/parts";
import { updateInstance } from "../actions";
import type { Instance } from "../types";

/** One employee: name and whether they work; everything else is set where they sit. */
export function InstanceRow({ instance, role, canManage }: { instance: Instance; role: string | null; canManage: boolean }) {
  const { id, desk, version = 0, active } = instance;
  return (
    <li className="flex flex-col gap-3 rounded-lg border border-border/60 bg-card/60 p-4">
      <div className="flex items-center gap-2">
        <Dot tone={active ? "good" : "quiet"} />
        <div className="min-w-0 flex-1">
          <p className="truncate text-sm font-medium">{instance.name}</p>
          <p className="truncate text-xs text-muted-foreground">
            {role ?? "ohne Rolle"} · <span className="font-mono">{id}</span>
          </p>
        </div>
        <Button asChild variant="outline" size="sm">
          <Link href={`/?select=agent:${id}&tab=settings`}>
            <SlidersHorizontalIcon />
            Modell & Budget
          </Link>
        </Button>
      </div>
      {canManage ? (
        <ActionForm action={updateInstance} values={{ id, version, deskX: desk.x ?? 0, deskY: desk.y ?? 0 }} className="grid items-end gap-3 grid-cols-[1fr_8rem_auto]" aria-label={instance.name}>
          <Labeled label="Anzeigename">
            <Input name="name" required maxLength={120} defaultValue={instance.name} className="h-9" />
          </Labeled>
          <Labeled label="Status">
            <select key={String(active)} name="active" defaultValue={String(active)} className={selectField}>
              <option value="true">aktiv</option>
              <option value="false">deaktiviert</option>
            </select>
          </Labeled>
          <Submit variant="outline" className="h-9">
            Speichern
          </Submit>
        </ActionForm>
      ) : null}
    </li>
  );
}
