import { Input, Textarea } from "@ugur/ui";
import { ActionForm, Submit } from "@/src/ui/ActionForm";
import { Block, Box, Labeled } from "@/src/ui/parts";
import type { ProjectInventoryData } from "../factory-queries";
import { isLive } from "../factory-types";
import { removeProject, saveProjectAbout } from "../repository-actions";
import type { Project } from "../types";
import { Inventory } from "./factory/Inventory";
import { ModelPolicy } from "./ModelPolicy";
import { Placement } from "./Placement";
import { ProjectKey } from "./ProjectKey";
import { ProjectProfile } from "./ProjectProfile";

/** The platform's own project can't be removed (apps/api/src/projects/repositories.ts). */
const PLATFORM = "uguroezdamar";

function About({ project, canManage }: { project: Project; canManage: boolean }) {
  return (
    <ActionForm key={`${project.name}:${project.summary ?? ""}`} action={saveProjectAbout} values={{ projectId: project.id }} className="flex flex-col gap-3" aria-label="Name und Beschreibung">
      <Box className="grid gap-3">
        <Labeled label="Name">
          <Input name="name" required minLength={2} maxLength={80} defaultValue={project.name} disabled={!canManage} />
        </Labeled>
        <Labeled label="Kurzbeschreibung" hint="Ein, zwei Sätze: was das Projekt ist. Steht oben in der Übersicht und auf der Projektkarte.">
          <Textarea name="summary" rows={3} maxLength={500} defaultValue={project.summary ?? ""} disabled={!canManage} />
        </Labeled>
        {canManage ? (
          <div>
            <Submit>Speichern</Submit>
          </div>
        ) : null}
      </Box>
    </ActionForm>
  );
}

/** Tab Einstellungen: everything about how the project is set up, the way out at the end. */
export function SettingsTab({ project, canManage, inventory = null }: { project: Project; canManage: boolean; inventory?: ProjectInventoryData | null }) {
  // A project of the factory is taken down through its inventory; "entfernen" would leave what was made for it.
  const made = (inventory?.resources ?? []).some(isLive);
  return (
    <>
      <Block title="Name und Beschreibung">
        <About project={project} canManage={canManage} />
      </Block>
      <Block title="Kürzel" hint="Der Name, unter dem die Tickets dieses Projekts erscheinen: auf der Tafel, in GitHub-Issues, Branches und Commits.">
        <ProjectKey project={project} canManage={canManage} />
      </Block>
      <Block title="Projektprofil" hint="Typ, Phase und Versionierung: danach fragt der Eingang, plant der Planer und prüft die QA.">
        <ProjectProfile project={project} canManage={canManage} />
      </Block>
      <Block title="Datenrichtlinie für Modelle" hint="Welche Anbieter Code und Gespräche dieses Projekts sehen dürfen.">
        <ModelPolicy project={project} canManage={canManage} />
      </Block>
      <Block title="Umsetzung" hint="Wo die Tickets dieses Projekts gebaut werden und mit welchem Coding-CLI auf deinen Rechnern.">
        <Placement project={project} canManage={canManage} />
      </Block>
      {inventory ? <Inventory projectId={project.id} data={inventory} /> : null}
      {canManage && project.id !== PLATFORM && !made ? (
        <Block title="Projekt entfernen" hint="Die Agenten arbeiten danach nicht mehr darin; seine Repositories werden frei. Gespräche, Tickets und Verlauf bleiben erhalten, auf GitHub ändert sich nichts.">
          <Box className="flex flex-wrap items-center justify-between gap-3 border-destructive/40">
            <p className="text-sm text-muted-foreground">{project.repositories.length} Repositories werden gelöst.</p>
            <ActionForm action={removeProject} values={{ projectId: project.id }}>
              <Submit variant="destructive" confirm="Wirklich entfernen?">
                Projekt entfernen
              </Submit>
            </ActionForm>
          </Box>
        </Block>
      ) : null}
    </>
  );
}
