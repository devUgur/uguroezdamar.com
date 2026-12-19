import Link from "next/link";
import { cn } from "@ugur/core";
import { Input } from "@ugur/ui";
import { ActionForm, Submit } from "@/src/ui/ActionForm";
import { projectFile } from "@/src/lib/scope";
import { Block, Box, Labeled, listBox, Nothing, Notice, Page, textLink } from "@/src/ui/parts";
import { createVariableGroup, deleteVariableGroup } from "../../variable-actions";
import type { VariableGroupsData } from "../../variable-queries";
import { nameRows, type VariableGroup, type VariableOwner } from "../../variable-types";
import { SetVariable } from "./SetVariable";
import { VariableDetail } from "./VariableDetail";
import { VariableTable } from "./VariableTable";
import { VaultLog } from "./VaultLog";

const groupHref = (id: string) => `/settings/variables?group=${id}`;

function Groups({ groups, open }: { groups: VariableGroup[]; open?: string }) {
  if (!groups.length) return <Nothing>Noch keine Gruppe. Eine Gruppe hält Werte, die mehrere Projekte brauchen, etwa die Zugänge zu Sentry oder die Testschlüssel von Stripe.</Nothing>;
  return (
    <ul className={listBox}>
      {groups.map((group) => (
        <li key={group.id} className={cn("flex flex-wrap items-center gap-x-4 gap-y-1 px-4 py-3", group.id === open && "bg-accent/60")}>
          <div className="min-w-0 flex-1 basis-60">
            <p className="text-sm">
              <Link href={`${groupHref(group.id)}#gruppe`} scroll={false} aria-current={group.id === open ? "true" : undefined} className="font-medium underline-offset-4 hover:underline">
                {group.name}
              </Link>
            </p>
            <p className="text-xs text-muted-foreground">
              {group.variables} {group.variables === 1 ? "Eintrag" : "Einträge"}
              {group.note ? ` · ${group.note}` : null}
            </p>
          </div>
          <p className="text-xs text-muted-foreground">
            {group.projects.length
              ? group.projects.map((project, index) => (
                  <span key={project.id}>
                    {index ? ", " : "Eingebunden in "}
                    <Link href={projectFile(project.id, "variables")} className={textLink}>
                      {project.name}
                    </Link>
                  </span>
                ))
              : "In keinem Projekt eingebunden"}
          </p>
        </li>
      ))}
    </ul>
  );
}

function Open({ open }: { open: NonNullable<VariableGroupsData["open"]> }) {
  const owner: VariableOwner = { kind: "group", id: open.group.id };
  return (
    <>
      <Block id="gruppe" title={`${open.group.name} (${open.own.length})`} hint="Was die Gruppe hält. Ein Projekt, das sie einbindet, bekommt diese Werte, solange es keinen eigenen unter demselben Namen hat.">
        <VariableTable rows={nameRows(open.own)} hrefOf={(name) => `${groupHref(open.group.id)}&name=${name}#variable`} selected={open.selected?.name} empty="Die Gruppe ist leer. Der erste Wert entsteht unten." />
      </Block>
      {open.selected ? (
        <Block id="variable" title={open.selected.name} hint="Aufdecken zeigt einen Wert für eine halbe Minute und steht im Protokoll.">
          <VariableDetail owner={owner} selected={open.selected} />
        </Block>
      ) : null}
      <Block title="Variable setzen" hint="Ein neuer Wert ersetzt den alten als neue Fassung; die letzten zehn bleiben erhalten.">
        <SetVariable owner={owner} name={open.selected?.name} />
      </Block>
      <Block title="Protokoll">
        <VaultLog entries={open.audit} />
      </Block>
      <Block title="Gruppe löschen" hint="Mit allen Werten und Fassungen. Geht nur, solange kein Projekt sie einbindet.">
        <Box className="flex flex-wrap items-center justify-between gap-3 border-destructive/40">
          <p className="text-sm text-muted-foreground">{open.group.projects.length ? `${open.group.projects.length} Projekte binden sie noch ein.` : "Kein Projekt bindet sie ein."}</p>
          <ActionForm action={deleteVariableGroup} values={{ groupId: open.group.id }}>
            <Submit variant="destructive" confirm="Wirklich löschen?" disabled={open.group.projects.length > 0}>
              Gruppe löschen
            </Submit>
          </ActionForm>
        </Box>
      </Block>
    </>
  );
}

/** /settings/variables: the shared groups of variables (ADR 0065). A project's own variables are in its file. */
export function VariableGroupsPage({ data }: { data: VariableGroupsData }) {
  return (
    <Page title="Variablen-Gruppen" intro="Werte, die mehrere Projekte brauchen, an einer Stelle. Die Variablen eines einzelnen Projekts stehen in seiner Akte, im Teil Variablen.">
      {!data.canManage ? <Notice>Variablen sieht und ändert nur der Owner.</Notice> : null}
      {data.error ? <Notice tone="error">{data.error}</Notice> : null}
      {data.canManage && !data.error ? (
        <>
          <Block title={`Gruppen (${data.groups.length})`}>
            <Groups groups={data.groups} open={data.open?.group.id} />
          </Block>
          {data.open ? <Open open={data.open} /> : null}
          <Block title="Gruppe anlegen">
            <ActionForm action={createVariableGroup} clear className="grid items-end gap-3 rounded-lg border border-border/60 bg-card/60 p-4 @2xl:grid-cols-[14rem_1fr_auto]" aria-label="Gruppe anlegen">
              <Labeled label="Name">
                <Input name="name" required minLength={2} maxLength={60} placeholder="z. B. Sentry" />
              </Labeled>
              <Labeled label="Notiz">
                <Input name="note" maxLength={300} placeholder="Wofür die Gruppe da ist" />
              </Labeled>
              <Submit>Anlegen</Submit>
            </ActionForm>
          </Block>
        </>
      ) : null}
    </Page>
  );
}
