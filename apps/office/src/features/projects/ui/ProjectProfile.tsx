import { ActionForm, InstantSelect } from "@/src/ui/ActionForm";
import { Box, selectField } from "@/src/ui/parts";
import { setProfile } from "../actions";
import { PROFILE_LABELS, type Project, STAGE_LABELS } from "../types";

const VERSIONING_LABELS = { semver: "SemVer (Releases mit Version)", continuous: "Fortlaufend (jeder Merge ist ausgeliefert)" } as const;

/**
 * What kind of project it is (ADR 0058, B1): the planner plans with it, intake asks its questions (B2), developer and
 * QA work to its Definition of Done. Each choice is saved at once; "Ableiten" leaves it to the planner.
 */
export function ProjectProfile({ project, canManage }: { project: Project; canManage: boolean }) {
  const fields = [
    { name: "profile", label: "Projekttyp", value: project.profile, options: PROFILE_LABELS },
    { name: "stage", label: "Phase", value: project.stage, options: STAGE_LABELS },
    { name: "versioning", label: "Versionierung", value: project.versioning, options: VERSIONING_LABELS },
  ] as const;
  return (
    <Box className="grid gap-3">
      <p className="text-sm text-muted-foreground">
        {project.profile
          ? `${PROFILE_LABELS[project.profile]}${project.stage ? `, Phase ${STAGE_LABELS[project.stage]}` : ""}. Der Eingang fragt nur, was zu diesem Typ noch fehlt; Planung, Umsetzung und QA arbeiten mit seiner Definition of Ready und Done.`
          : "Noch nicht festgelegt. Der Planer leitet es beim nächsten Vorhaben aus Repository und Wunsch ab; hier legst du es selbst fest."}
      </p>
      <div className="grid gap-3 @2xl:grid-cols-3">
        {fields.map((item) => (
          <ActionForm key={item.name} action={setProfile} values={{ projectId: project.id, field: item.name }}>
            <InstantSelect key={item.value ?? ""} name={item.name} defaultValue={item.value ?? ""} disabled={!canManage} aria-label={item.label} className={selectField}>
              <option value="">{item.label}: ableiten</option>
              {Object.entries(item.options).map(([id, label]) => (
                <option key={id} value={id}>
                  {label}
                </option>
              ))}
            </InstantSelect>
          </ActionForm>
        ))}
      </div>
    </Box>
  );
}
