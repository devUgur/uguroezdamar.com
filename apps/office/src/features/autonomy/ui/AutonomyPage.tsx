import Link from "next/link";
import { CheckIcon, HandIcon, MinusIcon } from "lucide-react";
import { MODE, modeOf } from "@/src/lib/mode";
import { LEVEL, LEVELS, permissionsIn, writes, type Level, type Policies } from "@/src/lib/permissions";
import { ActionForm, InstantSelect } from "@/src/ui/ActionForm";
import { Block, listBox, Nothing, Notice, Page, selectField, Table, textLink } from "@/src/ui/parts";
import { setAutonomy } from "../actions";
import type { AutopilotProject, FlowStartProject, Mandate } from "../types";
import { AutopilotBlock } from "./AutopilotBlock";
import { FlowStartsBlock } from "./FlowStartsBlock";
import { MandateBlock } from "./MandateBlock";

interface AutonomyPageProps {
  policies: Policies | null;
  /** Project names by id. */
  names: Record<string, string>;
  /** The employees, by the id of their agent. */
  team: { id: string; name: string }[];
  autopilot: AutopilotProject[] | null;
  flowStarts: FlowStartProject[] | null;
  /** The Assistent's mandate; null on the page of one project and with an API that does not know it. */
  mandate: Mandate | null;
  /** The project the page shows; null: every project of the firm. */
  scope: string | null;
  canManage: boolean;
  error: string | null;
}

const rank = (level: Level) => LEVELS.indexOf(level);

/**
 * /settings/autonomy: who may do what without the owner. The level of a project is the frame for the whole team, a
 * limit holds one employee below it, and the table says what each level lets run alone. Changed here: the level while
 * the mode is off, and the grace. The mode is changed in the project's file, a limit at the employee in the office.
 */
export function AutonomyPage({ policies, names, team, autopilot, flowStarts, mandate, scope, canManage, error }: AutonomyPageProps) {
  // Without the list of what each agent can do, the API is from before the limits: there is nothing to set yet.
  const writers = policies?.agents ? team.filter((member) => writes(policies, member.id)) : [];
  return (
    <Page title="Berechtigungen" intro="Was ohne dich laufen darf. Die Betriebsart eines Projekts wählst du in seiner Akte; hier stehen die Ausnahmen: Fristen und die Stufe bei „Aus“. Grenzen für einzelne Mitarbeiter stellst du beim Mitarbeiter im Büro ein. Was nicht allein läuft, kommt als Freigabe zu dir.">
      {error ? <Notice tone="error">{error}</Notice> : null}
      {canManage ? null : <Notice>Ändern darf nur der Owner.</Notice>}
      {policies ? (
        <>
          {scope ? null : <MandateBlock mandate={mandate} canManage={canManage} />}
          <AutopilotBlock projects={autopilot} canManage={canManage} />
          <FlowStartsBlock projects={flowStarts} canManage={canManage} />

          <Block title={scope ? "Erweitert: Stufe des Projekts" : "Erweitert: Stufe je Projekt"} hint="Die Stufe folgt der Betriebsart. Nur bei „Aus“ stellst du sie hier selbst ein: Sie sagt, was das Team ohne Freigabe tut, wenn du Tickets von Hand startest.">
            {policies.projects.length ? (
              <ul className={listBox}>
                {policies.projects.map(({ projectId, level, version, mode: sent }) => {
                  const name = names[projectId] ?? projectId;
                  const mode = modeOf(sent, autopilot?.find((entry) => entry.projectId === projectId)?.enabled ?? false, level);
                  return (
                    <li key={projectId} className="grid items-center gap-x-4 gap-y-2 p-4 @2xl:grid-cols-[1fr_14rem]">
                      <div className="min-w-0">
                        <p className="truncate text-sm font-medium">{name}</p>
                        <p className="text-xs text-muted-foreground">{LEVEL[level].hint}</p>
                      </div>
                      {mode === "off" ? (
                        <ActionForm action={setAutonomy} values={{ projectId, version }}>
                          <InstantSelect key={level} name="level" defaultValue={level} disabled={!canManage} aria-label={`Stufe von ${name}`} className={selectField}>
                            {policies.levels.map((option) => (
                              <option key={option} value={option}>
                                {LEVEL[option].label}
                              </option>
                            ))}
                          </InstantSelect>
                        </ActionForm>
                      ) : (
                        <p className="text-sm">
                          {LEVEL[level].label} <span className="text-muted-foreground">· folgt „{MODE[mode].label}“</span>
                        </p>
                      )}
                    </li>
                  );
                })}
              </ul>
            ) : (
              <Nothing>Noch kein Projekt.</Nothing>
            )}
          </Block>

          <Block title="Grenze je Mitarbeiter" hint="Hält einen Mitarbeiter unter der Stufe der Projekte, überall oder nur in einem. Eingestellt wird sie beim Mitarbeiter im Büro; hier steht, was gilt. Wer nur liest und prüft, braucht keine.">
            {writers.length ? (
              <ul className={listBox}>
                {writers.map((member) => {
                  const general = policies.limits?.find((limit) => limit.agentId === member.id && limit.projectId === null) ?? null;
                  const works = policies.projects.map(({ projectId }) => ({ name: names[projectId] ?? projectId, here: permissionsIn(policies, member.id, projectId) }));
                  return (
                    <li key={member.id} className="grid items-center gap-x-4 gap-y-2 p-4 @2xl:grid-cols-[1fr_14rem]">
                      <div className="min-w-0">
                        <p className="truncate text-sm font-medium">{member.name}</p>
                        <p className="text-xs text-muted-foreground">
                          {works.map(({ name, here }) => (here ? `${name}: ${LEVEL[here.level].label}${here.limitedBy ? " (begrenzt)" : ""}` : null)).filter(Boolean).join(" · ") || "Noch kein Projekt."}
                        </p>
                      </div>
                      <p className="text-sm">
                        {general ? `Überall höchstens ${LEVEL[general.level].label}` : "Keine Grenze für alle Projekte"}{" "}
                        <Link href={`/?${scope ? `project=${scope}&` : ""}select=agent:${member.id}&tab=permissions`} className={`${textLink} text-xs text-muted-foreground`}>
                          beim Mitarbeiter ändern
                        </Link>
                      </p>
                    </li>
                  );
                })}
              </ul>
            ) : (
              <Nothing>Diese Agenten-API kennt noch keine Grenzen je Mitarbeiter.</Nothing>
            )}
          </Block>

          <Block title="Was die Stufen erlauben" hint="Haken: läuft allein. Hand: wartet auf deine Freigabe. Strich: findet nicht statt. Fest heißt: Diese Regel ändert keine Stufe.">
            <Table caption="Regeln je Stufe" columns={[{ label: "Handlung" }, ...policies.levels.map((level) => ({ label: LEVEL[level].label }))]}>
              {policies.classes.map((rule) => (
                <tr key={rule.id}>
                  <td>
                    {rule.label}
                    {rule.hard ? <span className="text-xs text-muted-foreground"> · fest</span> : null}
                    {/* A frame that is not built yet says what is to come, not what works (structure plan S6, S7). */}
                    {rule.frame ? <span className="block max-w-sm text-xs text-muted-foreground">{rule.framed ? rule.frame : `Geplant: ${rule.frame}`}</span> : null}
                  </td>
                  {policies.levels.map((level) => (
                    <td key={level}>
                      {rule.levels[level] === "allow" ? <CheckIcon aria-label="läuft allein" className="size-4" /> : <HandIcon aria-label="mit Freigabe" className="size-4 text-muted-foreground" />}
                    </td>
                  ))}
                </tr>
              ))}
              {(policies.automations ?? []).map((rule) => (
                <tr key={rule.id}>
                  <td>
                    {rule.label}
                    <span className="block text-xs text-muted-foreground">{[rule.below, rule.never].filter(Boolean).join(" ")}</span>
                  </td>
                  {policies.levels.map((level) => (
                    <td key={level}>
                      {rank(level) >= rank(rule.from) ? <CheckIcon aria-label="läuft allein" className="size-4" /> : <MinusIcon aria-label="findet nicht statt" className="size-4 text-muted-foreground" />}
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
