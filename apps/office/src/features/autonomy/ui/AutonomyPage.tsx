import { CheckIcon, HandIcon } from "lucide-react";
import { ActionForm, InstantSelect } from "@/src/ui/ActionForm";
import { Block, listBox, Nothing, Notice, Page, selectField, Table } from "@/src/ui/parts";
import { setAutonomy } from "../actions";
import { LEVEL, type Policies } from "../types";

interface AutonomyPageProps {
  policies: Policies | null;
  names: Record<string, string>;
  canManage: boolean;
  error: string | null;
}

/** /settings/autonomy: the level of every project, and what each level lets run without the owner. */
export function AutonomyPage({ policies, names, canManage, error }: AutonomyPageProps) {
  return (
    <Page title="Autonomie" intro="Wie selbstständig die Agenten in einem Projekt arbeiten. Was eine Stufe nicht allein darf, erscheint als Freigabe.">
      {error ? <Notice tone="error">{error}</Notice> : null}
      {canManage ? null : <Notice>Ändern darf nur der Owner.</Notice>}
      {policies ? (
        <>
          <Block title="Stufe je Projekt">
            {policies.projects.length ? (
              <ul className={listBox}>
                {policies.projects.map(({ projectId, level, version }) => {
                  const name = names[projectId] ?? projectId;
                  return (
                    <li key={projectId} className="grid items-center gap-x-4 gap-y-2 p-4 @2xl:grid-cols-[1fr_14rem]">
                      <div className="min-w-0">
                        <p className="truncate text-sm font-medium">{name}</p>
                        <p className="text-xs text-muted-foreground">{LEVEL[level].hint}</p>
                      </div>
                      <ActionForm action={setAutonomy} values={{ projectId, version }}>
                        <InstantSelect key={level} name="level" defaultValue={level} disabled={!canManage} aria-label={`Autonomie von ${name}`} className={selectField}>
                          {policies.levels.map((option) => (
                            <option key={option} value={option}>
                              {LEVEL[option].label}
                            </option>
                          ))}
                        </InstantSelect>
                      </ActionForm>
                    </li>
                  );
                })}
              </ul>
            ) : (
              <Nothing>Noch kein Projekt.</Nothing>
            )}
          </Block>
          <Block title="Was die Stufen erlauben" hint="Haken: läuft allein. Hand: wartet auf deine Freigabe. Fest heißt: Diese Regel ändert keine Stufe.">
            <Table caption="Regeln je Stufe" columns={[{ label: "Handlung" }, ...policies.levels.map((level) => ({ label: LEVEL[level].label }))]}>
              {policies.classes.map((rule) => (
                <tr key={rule.id}>
                  <td>
                    {rule.label}
                    {rule.hard ? <span className="text-xs text-muted-foreground"> · fest</span> : null}
                  </td>
                  {policies.levels.map((level) => (
                    <td key={level}>
                      {rule.levels[level] === "allow" ? <CheckIcon aria-label="läuft allein" className="size-4" /> : <HandIcon aria-label="mit Freigabe" className="size-4 text-muted-foreground" />}
                    </td>
                  ))}
                </tr>
              ))}
            </Table>
          </Block>
        </>
      ) : null}
    </Page>
  );
}
