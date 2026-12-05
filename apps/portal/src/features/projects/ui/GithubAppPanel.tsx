import { connectGithub } from "../actions";
import { getGithubApp } from "../github-app";
import { CreateGithubApp } from "./CreateGithubApp";

const SELECTION = { all: "alle Repositories", selected: "ausgewählte Repositories" } as const;

/**
 * The one GitHub App of the platform (ADR 0046): create it in one click, install it with the user sign-in, and see
 * which installation lacks a right before a sprint hits it.
 */
export async function GithubAppPanel() {
  const { status, canManage, error } = await getGithubApp();
  if (!status) {
    return error ? (
      <p role="status" className="rounded-md border border-border bg-muted p-3 text-sm">
        GitHub App: {error}
      </p>
    ) : null;
  }
  const fromManifest = status.source === "database";
  return (
    <section className="flex flex-col gap-3 rounded-md border border-border p-4" aria-labelledby="github-app-title">
      <h2 id="github-app-title" className="font-serif text-xl">
        {fromManifest ? `GitHub App ${status.app?.slug ?? ""}` : "GitHub App einrichten"}
      </h2>
      {fromManifest ? null : (
        <p className="text-sm text-muted-foreground">
          Ein Klick legt die App mit genau den Rechten an, die die Agenten brauchen. Die Zugangsdaten landen verschlüsselt in der Datenbank, nicht in Secrets.
          {status.source === "secrets" ? " Die bisherige App aus den Secrets gilt bis dahin weiter." : ""}
        </p>
      )}
      {!fromManifest && canManage ? <CreateGithubApp /> : null}

      {status.installations.length ? (
        <ul className="flex flex-col gap-1 text-sm">
          {status.installations.map((installation) => (
            <li key={installation.id} className="flex flex-wrap items-center gap-2">
              <span className="font-mono">{installation.account}</span>
              <span className="text-muted-foreground">{SELECTION[installation.selection as keyof typeof SELECTION] ?? installation.selection}</span>
              {installation.missing.length ? (
                <a href={installation.reviewUrl} className="underline underline-offset-2" rel="noreferrer" target="_blank">
                  Rechte bestätigen: {installation.missing.join(", ")}
                </a>
              ) : (
                <span className="text-muted-foreground">· alle Rechte</span>
              )}
            </li>
          ))}
        </ul>
      ) : fromManifest ? (
        <p className="text-sm text-muted-foreground">Noch nicht installiert. „Mit GitHub verbinden“ installiert die App und meldet dich zugleich an.</p>
      ) : null}

      {fromManifest ? (
        <p className="text-sm text-muted-foreground">
          {status.user ? (
            <>
              Angemeldet als <span className="font-mono">{status.user.login}</span> (für GitHub Projects).
            </>
          ) : (
            "Keine Benutzeranmeldung: GitHub Projects bleibt aus, die Agenten arbeiten trotzdem über die Installation."
          )}
        </p>
      ) : null}

      {fromManifest && canManage ? (
        <form action={connectGithub}>
          <button
            type="submit"
            className="rounded-md border border-border bg-background px-3 py-1.5 text-sm transition-colors hover:bg-muted focus-visible:outline-2 focus-visible:outline-offset-2"
          >
            {status.installations.length ? "Weiteres Konto verbinden" : "Mit GitHub verbinden"}
          </button>
        </form>
      ) : null}
      {status.error ? <p className="text-sm text-muted-foreground">GitHub meldet: {status.error}</p> : null}
      {status.legacyToken ? <p className="text-xs text-muted-foreground">Noch aktiv: der persönliche Token als Rückfall. Er entfällt, sobald die App aus dem Manifest kommt.</p> : null}
    </section>
  );
}
