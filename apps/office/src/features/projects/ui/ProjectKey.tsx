import { Input } from "@ugur/ui";
import { ActionForm, Submit } from "@/src/ui/ActionForm";
import { Box, Labeled } from "@/src/ui/parts";
import { setProjectKey } from "../actions";
import type { Project } from "../types";

/**
 * The project's key (ADR 0062): its tickets read KEY-42, in the office, in GitHub issues and later in branches and
 * commits. A changed key keeps the old one as an alias, so references written before still find their ticket.
 */
export function ProjectKey({ project, canManage }: { project: Project; canManage: boolean }) {
  const example = project.key ? `${project.key}-1` : "KEY-1";
  return (
    <Box className="grid gap-3">
      <p className="text-sm text-muted-foreground">
        {project.key
          ? `Tickets heißen ${example}, ${project.key}-2 und so weiter. Nach einer Änderung bleibt das alte Kürzel gültig, damit alte Verweise stimmen.`
          : "Noch kein Kürzel. Es entsteht aus dem Projektnamen, sobald die Projektliste geladen wird."}
      </p>
      {canManage ? (
        <ActionForm key={project.key ?? ""} action={setProjectKey} values={{ projectId: project.id }} className="flex flex-wrap items-end gap-3" aria-label="Projektkürzel ändern">
          <Labeled label="Kürzel">
            <Input
              name="key"
              required
              defaultValue={project.key ?? ""}
              minLength={2}
              maxLength={6}
              pattern="[A-Za-z][A-Za-z0-9]{1,5}"
              autoCapitalize="characters"
              spellCheck={false}
              className="w-32 font-mono uppercase"
            />
          </Labeled>
          <Submit>Speichern</Submit>
        </ActionForm>
      ) : null}
    </Box>
  );
}
