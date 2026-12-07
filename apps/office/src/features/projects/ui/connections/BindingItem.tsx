import Link from "next/link";
import { Badge } from "@ugur/ui";
import { ActionForm, Submit } from "@/src/ui/ActionForm";
import { projectFile } from "@/src/lib/scope";
import { Labeled, selectField, textLink } from "@/src/ui/parts";
import { bindCapability } from "../../connection-actions";
import { howText, SETTING_TAB, type BindingRow } from "../../connection-types";
import { StateMark, StateReason } from "./ConnectionState";

function Origin({ row, projectId }: { row: BindingRow; projectId: string }) {
  const place = row.use === "derived" ? SETTING_TAB[row.capability] : undefined;
  return (
    <p className="text-xs text-muted-foreground">
      {howText(row)}
      {place ? (
        <>
          {" · ändern unter "}
          <Link href={projectFile(projectId, place.tab)} className={textLink}>
            {place.label}
          </Link>
        </>
      ) : null}
    </p>
  );
}

function Choose({ row, projectId }: { row: BindingRow; projectId: string }) {
  return (
    <ActionForm action={bindCapability} values={{ projectId, capability: row.capability }} className="grid items-end gap-3 @2xl:grid-cols-[minmax(0,22rem)_auto]" aria-label={`${row.label} binden`}>
      <Labeled label="Verbindung für dieses Projekt">
        <select name="connectionId" defaultValue={row.bound ?? ""} className={selectField}>
          <option value="">Nicht festlegen: es gilt, was das Projekt zeigt</option>
          {row.candidates.map((candidate) => (
            <option key={candidate.id} value={candidate.id}>
              {candidate.label}
            </option>
          ))}
        </select>
      </Labeled>
      <Submit variant="outline">Speichern</Submit>
    </ActionForm>
  );
}

interface BindingItemProps {
  row: BindingRow;
  projectId: string;
  canManage: boolean;
}

/** One capability of a project: what it uses for it, how it came to that, what is wrong, and the choice where there is one. */
export function BindingItem({ row, projectId, canManage }: BindingItemProps) {
  return (
    <li className="flex flex-col gap-2 px-4 py-3">
      <div className="flex flex-col gap-0.5">
        <p className="flex flex-wrap items-center gap-2 text-sm font-medium">
          {row.label}
          {row.required ? <Badge variant="outline">nötig</Badge> : null}
          {row.problem ? <Badge variant="destructive">{row.problem.code === "no_binding" ? "fehlt" : "nicht erreichbar"}</Badge> : null}
        </p>
        <p className="text-xs text-muted-foreground">{row.text}</p>
      </div>
      {row.problem ? (
        <p role="alert" className="text-sm text-destructive">
          {row.problem.text} {row.problem.blocksAll ? "Bis dahin arbeitet in diesem Projekt niemand." : "Nur die Schritte, die das brauchen, warten."}
        </p>
      ) : null}
      {row.connections.length ? (
        <ul className="flex flex-col gap-1.5">
          {row.connections.map((connection) => (
            <li key={connection.id} className="flex flex-col gap-0.5">
              <p className="flex flex-wrap items-center gap-x-3 gap-y-1 text-sm">
                <Link href={connection.manage} className="underline-offset-4 hover:underline">
                  {connection.label}
                </Link>
                <StateMark state={connection.state} />
                {connection.detail ? <span className="text-xs text-muted-foreground">{connection.detail}</span> : null}
              </p>
              <StateReason connection={connection} />
            </li>
          ))}
        </ul>
      ) : null}
      <Origin row={row} projectId={projectId} />
      {row.use === "choice" && row.candidates.length && canManage ? <Choose row={row} projectId={projectId} /> : null}
    </li>
  );
}
