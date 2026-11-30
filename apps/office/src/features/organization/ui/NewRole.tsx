import { Input, Textarea } from "@ugur/ui";
import { ActionForm, Submit } from "@/src/ui/ActionForm";
import { Box, Labeled, selectField } from "@/src/ui/parts";
import { createRole } from "../actions";
import type { Organization } from "../types";

export function NewRole({ departments }: { departments: Organization["departments"] }) {
  return (
    <Box>
      <ActionForm action={createRole} clear className="grid gap-4 @2xl:grid-cols-2" aria-label="Neues Rollenprofil">
        <Labeled label="Kennung" hint="Bleibt für immer, z. B. data-engineer.">
          <Input name="id" required pattern="[a-z0-9]+(-[a-z0-9]+)*" maxLength={40} />
        </Labeled>
        <Labeled label="Abteilung">
          <select name="departmentId" required className={selectField}>
            {departments.map((department) => (
              <option key={department.id} value={department.id}>
                {department.name}
              </option>
            ))}
          </select>
        </Labeled>
        <Labeled label="Name">
          <Input name="name" required maxLength={120} />
        </Labeled>
        <Labeled label="Zweck">
          <Input name="purpose" required maxLength={1000} />
        </Labeled>
        <Labeled label="Verantwortung, ein Eintrag je Zeile">
          <Textarea name="responsibilities" rows={3} />
        </Labeled>
        <Labeled label="Fähigkeiten, ein Eintrag je Zeile">
          <Textarea name="capabilities" rows={3} />
        </Labeled>
        <Submit className="justify-self-start">Anlegen</Submit>
      </ActionForm>
    </Box>
  );
}
