import { ActionForm, Submit } from "@/src/ui/ActionForm";
import { Box, Dot, textLink } from "@/src/ui/parts";
import { connectGithub } from "../actions";
import type { GithubApp } from "../types";
import { CreateGithubApp } from "./CreateGithubApp";

const SELECTION: Record<string, string> = { all: "alle Repositories", selected: "ausgewählte Repositories" };

function summary({ source, app, legacyToken }: GithubApp): string {
  if (source === "database") return `GitHub App ${app?.slug ?? ""}`;
  if (source === "secrets") return "GitHub App aus den Secrets";
  return legacyToken ? "Persönlicher Token" : "Noch keine Verbindung";
}

/** The one GitHub App of the platform (ADR 0046): create it, install it, and see which installation lacks a right. */
export function GithubPanel({ app, canManage, from = "settings" }: { app: GithubApp; canManage: boolean; from?: "settings" | "office" }) {
  const registered = app.source === "database";
  return (
    <Box className="flex flex-col gap-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="flex items-center gap-2 text-sm font-medium">
          <Dot tone={app.error ? "bad" : app.source === "none" && !app.legacyToken ? "quiet" : "good"} />
          {summary(app)}
        </p>
        {canManage ? (
          registered ? (
            <ActionForm action={connectGithub} values={{ from }}>
              <Submit variant="outline">{app.installations.length ? "Weiteres Konto verbinden" : "Mit GitHub verbinden"}</Submit>
            </ActionForm>
          ) : (
            <CreateGithubApp />
          )
        ) : null}
      </div>
      {app.installations.length ? (
        <ul className="flex flex-col gap-1.5 text-sm">
          {app.installations.map((installation) => (
            <li key={installation.id} className="flex flex-wrap items-center gap-x-2">
              <span className="font-mono text-xs">{installation.account}</span>
              <span className="text-muted-foreground">{SELECTION[installation.selection] ?? installation.selection}</span>
              {installation.missing.length ? (
                <a href={installation.reviewUrl} target="_blank" rel="noreferrer" className={textLink}>
                  Rechte bestätigen: {installation.missing.join(", ")}
                </a>
              ) : (
                <span className="text-muted-foreground">· alle Rechte</span>
              )}
            </li>
          ))}
        </ul>
      ) : null}
      <p className="text-xs text-muted-foreground">
        {registered
          ? app.user
            ? `Angemeldet als ${app.user.login} (für GitHub Projects).`
            : "Keine Benutzeranmeldung: GitHub Projects bleibt aus, die Agenten arbeiten trotzdem über die Installation."
          : "Ein Klick legt die App mit genau den Rechten an, die die Agenten brauchen. Die Zugangsdaten liegen danach verschlüsselt in der Datenbank."}
        {app.legacyToken ? " Der persönliche Token ist noch als Rückfall aktiv." : ""}
        {app.error ? ` GitHub meldet: ${app.error}` : ""}
      </p>
    </Box>
  );
}
