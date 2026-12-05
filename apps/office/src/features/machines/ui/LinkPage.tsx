import Link from "next/link";
import { Button, Input } from "@ugur/ui";
import { ActionForm, Submit } from "@/src/ui/ActionForm";
import { Box, Labeled, Notice, Page, selectField } from "@/src/ui/parts";
import { decideLink } from "../actions";
import type { Link as LinkData } from "../types";

const DONE: Record<string, string> = {
  approved: "Freigegeben. Der Rechner verbindet sich selbst.",
  collected: "Freigegeben. Der Rechner verbindet sich selbst.",
  denied: "Abgelehnt. Es wurde nichts verbunden.",
  expired: "Die Anfrage ist nach zehn Minuten abgelaufen. Starte die Verbindung auf dem Rechner noch einmal.",
};

/** /settings/machines/link: a machine asks to be connected; the owner compares the code and decides. */
export function LinkPage({ data }: { data: LinkData }) {
  const { request, projects, error } = data;
  return (
    <Page
      title="Diesen Rechner verbinden?"
      actions={
        <Button asChild variant="outline" size="sm">
          <Link href="/settings/machines">Alle Rechner</Link>
        </Button>
      }
    >
      {error ? <Notice tone="error">{error}</Notice> : null}
      {request ? (
        <Box className="flex max-w-xl flex-col gap-5">
          <div className="flex flex-col gap-1">
            <span className="font-mono text-3xl tracking-widest">{request.userCode}</span>
            <span className="text-sm text-muted-foreground">Im Terminal des Rechners muss derselbe Code stehen. Wenn nicht, oder wenn du das nicht gestartet hast: ablehnen.</span>
          </div>
          <p className="text-sm">
            Der Rechner nennt sich <span className="font-medium">{request.name}</span>
            {request.platform ? ` (${request.platform})` : ""}. Nach der Freigabe bekommt er deine Tickets und den Quellcode der Projekte, die du ihm erlaubst.
          </p>
          {request.status === "pending" ? (
            <ActionForm action={decideLink} values={{ userCode: request.userCode }} className="flex flex-col gap-4">
              <div className="grid gap-4 sm:grid-cols-2">
                <Labeled label="Name">
                  <Input name="name" defaultValue={request.name} required maxLength={60} autoComplete="off" />
                </Labeled>
                <Labeled label="Arbeitet für">
                  <select name="projectId" defaultValue="" className={selectField}>
                    <option value="">Alle Projekte</option>
                    {projects.map((project) => (
                      <option key={project.id} value={project.id}>
                        {project.name}
                      </option>
                    ))}
                  </select>
                </Labeled>
              </div>
              <div className="flex gap-2">
                <Submit name="decision" value="approve">
                  Freigeben
                </Submit>
                <Submit name="decision" value="deny" variant="outline">
                  Ablehnen
                </Submit>
              </div>
            </ActionForm>
          ) : (
            <Notice>{DONE[request.status]}</Notice>
          )}
        </Box>
      ) : null}
    </Page>
  );
}
