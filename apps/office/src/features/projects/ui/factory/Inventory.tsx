import Link from "next/link";
import { ActionForm, Submit } from "@/src/ui/ActionForm";
import { Block, Box, Notice, textLink } from "@/src/ui/parts";
import { planTeardown } from "../../factory-actions";
import type { ProjectInventoryData } from "../../factory-queries";
import { isLive } from "../../factory-types";
import { ResourceList, StatusMark } from "./RunParts";

/**
 * The part of a project's file that says what the factory made for it (structure plan S7): the inventory, the runs,
 * and the way to take it down. A project whose repository was connected has none; nothing is shown then.
 */
export function Inventory({ projectId, data }: { projectId: string; data: ProjectInventoryData }) {
  if (data.error) {
    return (
      <Block title="Angelegt von der Projektfabrik">
        <Notice tone="error">{data.error}</Notice>
      </Block>
    );
  }
  const resources = data.resources ?? [];
  if (!resources.length) return null;
  const live = resources.filter(isLive);
  const open = data.runs.find((run) => run.kind === "teardown" && (run.status === "planned" || run.status === "running" || run.status === "failed"));
  return (
    <Block title="Angelegt von der Projektfabrik" hint="Das Inventar: jede Ressource, die für dieses Projekt angelegt wurde, und was aus ihr wurde. Der Abbau entfernt genau das.">
      <ResourceList resources={resources} />
      {data.runs.length ? (
        <ul className="flex flex-col gap-1 text-xs text-muted-foreground" aria-label="Läufe dieses Projekts">
          {data.runs.map((run) => (
            <li key={run.id} className="flex flex-wrap items-center gap-2">
              <Link href={`/settings/projects/new/${run.id}`} className={textLink}>
                {run.kind === "teardown" ? "Abbau" : "Anlage"}
              </Link>
              <StatusMark status={run.status} />
            </li>
          ))}
        </ul>
      ) : null}
      {data.canManage && live.length ? (
        <Box className="flex flex-wrap items-center justify-between gap-3 border-destructive/40">
          <p className="max-w-xl text-sm text-muted-foreground">
            {open
              ? "Für dieses Projekt gibt es schon einen Abbau. Sieh ihn dir an, bevor du einen neuen planst."
              : "Der Abbau löscht die Dev-Umgebung beim Anbieter, löst die Variablen und archiviert Repository und Projekt. Zuerst siehst du den Plan; es passiert nichts ohne deine Freigabe."}
          </p>
          {open ? (
            <Link href={`/settings/projects/new/${open.id}`} className={`${textLink} text-sm`}>
              Zum Abbau
            </Link>
          ) : (
            <ActionForm action={planTeardown} values={{ projectId }}>
              <Submit variant="outline">Abbau planen</Submit>
            </ActionForm>
          )}
        </Box>
      ) : null}
    </Block>
  );
}
