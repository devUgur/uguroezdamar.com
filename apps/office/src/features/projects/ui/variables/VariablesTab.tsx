import { projectFile } from "@/src/lib/scope";
import { Block, Notice } from "@/src/ui/parts";
import type { ProjectVariablesData } from "../../variable-queries";
import { nameRows, type VariableOwner } from "../../variable-types";
import type { Project } from "../../types";
import { ProjectGroups } from "./ProjectGroups";
import { ReadTokens } from "./ReadTokens";
import { SetVariable } from "./SetVariable";
import { StageCompare } from "./StageCompare";
import { VariableDetail } from "./VariableDetail";
import { VariableTable } from "./VariableTable";
import { VaultLog } from "./VaultLog";

/**
 * Tab Variablen of a project's file (ADR 0065, structure plan S5): what the project's programs get on each stage.
 * Only the owner sees it, names included; no agent and no model ever reads a value.
 */
export function VariablesTab({ project, data }: { project: Project; data: ProjectVariablesData }) {
  if (!data.canManage) return <Notice>Variablen sieht und ändert nur der Owner.</Notice>;
  if (!data.view) return <Notice tone="error">{data.error ?? "Der Tresor antwortet nicht."}</Notice>;
  const owner: VariableOwner = { kind: "project", id: project.id };
  const { view, selected } = data;
  const used = view.own.length;
  return (
    <>
      <Block
        title={`Variablen (${view.matrix.length})`}
        hint={`Was die Programme dieses Projekts je Stufe bekommen. Eine Stufe ohne eigenen Wert nimmt den für alle Stufen, sonst den einer Gruppe. Kein Agent und kein Modell liest einen Wert. ${used} von ${view.limits.variables} Einträgen belegt.`}
      >
        <VariableTable rows={nameRows(view.own, view.matrix)} hrefOf={(name) => `${projectFile(project.id, "variables")}&name=${name}#variable`} selected={selected?.name} empty="Noch keine Variable. Die erste entsteht unten." />
      </Block>
      {selected ? (
        <Block id="variable" title={selected.name} hint="Die eigenen Werte dieses Projekts unter diesem Namen. Aufdecken zeigt einen Wert für eine halbe Minute und steht im Protokoll.">
          <VariableDetail owner={owner} selected={selected} />
        </Block>
      ) : null}
      <Block title="Variable setzen" hint="Ein neuer Wert ersetzt den alten als neue Fassung; die letzten zehn bleiben erhalten. Höchstens 32 KB je Wert.">
        <SetVariable owner={owner} name={selected?.name} />
      </Block>
      <Block title="Stufen vergleichen" hint="Welche Namen eine Stufe hat und die andere nicht, und wo die Werte abweichen. Der Vergleich geschieht in der API; kein Wert wird gezeigt.">
        <StageCompare projectId={project.id} diff={data.diff} />
      </Block>
      <Block title={`Gruppen (${view.groups.length})`} hint="Geteilte Sammlungen, die mehrere Projekte einbinden. Reihenfolge: Eine spätere Gruppe gewinnt über eine frühere, das Projekt über alle.">
        <ProjectGroups projectId={project.id} attached={view.groups} groups={data.groups} />
      </Block>
      <Block title={`Lese-Tokens (${data.tokens.length})`} hint="Für CI und Skripte: Ein Token liest die Variablen genau einer Stufe dieses Projekts, sonst nichts, und läuft ab.">
        <ReadTokens projectId={project.id} tokens={data.tokens} exportUrl={data.exportUrl} now={data.now} />
      </Block>
      <Block title="Protokoll" hint="Jedes Setzen, Löschen, Aufdecken und Ausliefern mit Akteur, Name und Stufe. Nie ein Wert.">
        <VaultLog entries={data.audit} />
      </Block>
    </>
  );
}
