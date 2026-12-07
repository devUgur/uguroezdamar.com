# Umgebungen für ein Projekt einrichten

Wie ein Projekt Produktion, Dev und eine Vorschau je Pull Request bekommt, mit Links im Office. Grundlage: [ADR 0063](../architecture/decisions/0063-environments-and-urls-per-project.md), [Plan](../product/environments-plan.md), Schritt E4; Variablen aus dem Tresor nach [ADR 0072](../architecture/decisions/0072-project-factory-and-state-after-deployment.md). Ein Projekt aus der Projektfabrik (Office, *Projekte → Neu anlegen*) bekommt alles auf dieser Seite von selbst; sie gilt für Repositories, die man von Hand einrichtet. Gilt heute für Apps mit `target: cloudflare-workers`; Vercel-Apps meldet Vercel selbst.

## Adressen

| Stufe | Wann | Adresse |
| --- | --- | --- |
| Produktion | Push auf `main` (nur per PR nach Freigabe des Owners) | Domain des Produkts aus dem Manifest, sonst `workers.dev` des Produktions-Workers |
| Dev | Push auf `dev` | `<worker>-dev.<konto>.workers.dev` |
| Vorschau | Pull Request geöffnet oder aktualisiert; beim Schließen gelöscht | `pr-<n>-<worker>-dev.<konto>.workers.dev` |

Es wird keine Domain gekauft. `workers.dev` gehört Cloudflare und steht auf der Public Suffix List; keine Umgebung teilt Cookies mit einer anderen.

## Wie lange eine Adresse gilt

| Stufe | Lebensdauer | Was sie zeigt |
| --- | --- | --- |
| Produktion, Dev | dauerhaft, die Adresse ändert sich nie | den zuletzt erfolgreich ausgelieferten Stand von `main` bzw. `dev` |
| Vorschau | solange der Pull Request offen ist; Merge oder Schließen löscht sie (Job `teardown`), danach antwortet die Adresse 404 | immer den neuesten Stand des Pull Requests; ein neuer Push ersetzt ihn unter derselben Adresse |

Cloudflare setzt Vorschauen keine Frist. Es begrenzt sie auf 100 je Worker (500 mit Workers Paid) und löscht bei Erreichen die am längsten nicht ausgelieferte. Das Office markiert eine Vorschau, die 14 Tage keine neue Auslieferung bekam, als „seit n Tagen unverändert“: Der Pull Request hängt wohl, und man schließt ihn oder bringt ihn weiter. Eine Vorschau ohne zugehörigen Pull Request verschwindet nach 14 Tagen aus der Liste.

## Wo man die Umgebungen sieht

| Ort | Was |
| --- | --- |
| Ticket, Abschnitt *Umgebungen* | „Vorschau öffnen“ für den offenen PR des Tickets, mit dem Hinweis, ob sie den neuesten Stand zeigt; Dev und Produktion seit wann, jeweils als Link |
| Abnahme am Ticket (QA) | die Vorschau über „Passt – mergen und weiter“: erst ansehen, dann abnehmen |
| Chat, Meldung „… ist fertig und wartet auf dich“ | die Vorschau als Link |
| Projektseite, Block *Umgebungen* (`#umgebungen`) | je App Produktion, Dev und alle offenen Vorschauen mit PR, Commit, Alter und Tickets |
| Projektkarte im Office, Projektliste | Prod, Dev und „n Vorschauen“ |
| Pull Request auf GitHub | „View deployment“ aus dem GitHub-Deployment `<app>-preview` |

## Was ins Projekt gehört

1. **`.github/platform.json`:**

   ```json
   {
     "$schema": "https://api.uguroezdamar.com/schemas/platform.json",
     "apps": [
       { "id": "web", "path": "apps/web", "kind": "web", "target": "cloudflare-workers", "preview": true, "production": { "domain": "example.com" }, "health": "/api/health" }
     ]
   }
   ```

2. **`.github/workflows/deploy.yml`:**

   ```yaml
   name: Deploy
   on:
     push: { branches: [main, dev] }
     pull_request: { types: [opened, synchronize, reopened, closed] }
   permissions: { contents: read, deployments: write, pull-requests: read, id-token: write }
   jobs:
     deploy:
       uses: devUgur/uguroezdamar.com/.github/workflows/project-deploy.yml@env-v2
       with:
         vault: https://api.uguroezdamar.com
       secrets: inherit
   ```

   `vault` und `id-token: write` gehören zusammen: Mit beiden holt der Ablauf die Variablen des Projekts aus dem Tresor der Plattform (Abschnitt *Variablen und Secrets*). Wer seine Secrets im Repository behält, lässt `with` weg; `id-token: write` verlangt `env-v2` trotzdem. `env-v1` kennt beides nicht und bleibt für bestehende Aufrufer gültig.

3. **Wrangler-Datei der App:** der Produktions-Worker oben, `env.dev` für Dev mit eigenem Namen und `workers_dev: true`, ein `previews`-Block für die Vorschauen (Bindings auf Test-Ressourcen, nie auf Produktion), `preview_urls: true`. Wrangler ab 4.135.

   ```jsonc
   {
     "name": "vrl-web",
     "env": {
       "dev": { "name": "vrl-web-dev", "workers_dev": true, "preview_urls": true, "previews": {} }
     }
   }
   ```

4. **Skripte, alle freiwillig:** `check` an der Wurzel (sonst `lint`, `typecheck`, `test`); `migrate` und `build` im Verzeichnis der App. `PLATFORM_STAGE` sagt `production`, `dev` oder `preview`.

## Variablen und Secrets

**Aus dem Tresor (ab `env-v2`, mit `vault`).** Jeder Job, der ausliefert, zeigt der Agenten-API das OIDC-Token, das GitHub für ihn signiert, und bekommt die Variablen seiner Stufe als Umgebungsvariablen: Pull Request → Vorschau, Push auf `dev` → Entwicklung, Push auf `main` → Produktion. Das Repository hält dafür kein Secret. Voraussetzungen:

- Das Repository ist im Office genau einem Projekt zugeordnet.
- `CLOUDFLARE_API_TOKEN` und `CLOUDFLARE_ACCOUNT_ID` liegen im Tresor des Projekts oder in einer eingebundenen Gruppe, für die Stufe oder für „Alle“.
- Der Aufruf nennt einen Tag `env-v<n>`. Ein Branch oder ein eigener Ablauf bekommt nichts.

Die Aktion `platform-vault` maskiert jeden geheimen Wert in den Logs und ersetzt keine Namen des Runners (`GITHUB_*`, `RUNNER_*`, `PATH` und ähnliche). Jeder Abruf steht im Protokoll des Tresors mit Repository und Lauf. Fehlt der Zugang zu Cloudflare im Tresor, nimmt der Ablauf die Secrets des Repositories aus der Tabelle unten.

**Als Secrets des Repositories (ohne `vault`, und für `env-v1`).**

| Name | Wo | Wofür |
| --- | --- | --- |
| `CLOUDFLARE_API_TOKEN`, `CLOUDFLARE_ACCOUNT_ID` | Repository | Dev und Vorschauen im Plattformkonto |
| `CLOUDFLARE_API_TOKEN`, `CLOUDFLARE_ACCOUNT_ID` | Umgebung `<app>-production` | Produktion im Konto des Produkts (ADR 0023); überschreibt die Werte des Repositorys |
| `CF_ACCESS_CLIENT_ID`, `CF_ACCESS_CLIENT_SECRET` | Repository | Smoke-Test hinter Cloudflare Access (E5) |

Werte setzt der Owner mit `gh secret set` oder über die CLI; sie stehen nie in Dateien oder Logs. Vor wrangler prüft `platform-cloudflare` den Zugang und bricht mit der Ursache ab: Secret fehlt (Name und Ort), Token ungültig, oder das Token darf im Konto keine Worker verwalten. Das Token braucht *Account → Workers Scripts → Edit* für genau das Konto aus `CLOUDFLARE_ACCOUNT_ID`. Angelegt wird es unter *Manage Account → Account API Tokens* (oder *My Profile → API Tokens*), Vorlage *Edit Cloudflare Workers*, Konto eingeschränkt auf das Plattformkonto. Nicht geeignet ist *API token for external CI/CD* in den Einstellungen eines Workers: Dieses Token gilt nur für diesen einen Worker, und neue Worker wie `<projekt>-<app>-dev` kann es nicht anlegen. Laufzeit-Secrets der App liegen in Cloudflare (`wrangler secret put`, für Vorschauen `wrangler preview base-config secret put`).

## Was ein Lauf tut

| Job | Inhalt |
| --- | --- |
| `plan` | Stufe aus dem Ereignis, Apps aus dem Manifest; nur Apps mit Änderungen unter ihrem Pfad (Dateien außerhalb aller App-Pfade betreffen alle). PRs aus Forks bekommen nichts |
| `secure` | gitleaks über den Stand (ein Fund stoppt den Lauf), osv-scanner über die Abhängigkeiten (meldet in der Zusammenfassung) |
| `verify` | Installation aus dem Lockfile, Prüfskripte des Projekts |
| `deploy` | Produktion oder Dev unter der GitHub-Umgebung `<app>-<stufe>` mit Adresse, danach Smoke-Test |
| `preview` | Worker Preview `pr-<n>`, gemeldet unter `<app>-preview` mit `{ "pr": n }`, danach Smoke-Test |
| `teardown` | Vorschau löschen, ihre Deployments auf `inactive` |

Die Plattform liest die Deployments über ihre GitHub App und zeigt sie im Office: Projektseite *Umgebungen*, Chips an der Projektkarte, am Ticket „dev ✓ seit …“.

## Zugang (E5, einmal im Plattformkonto)

1. Cloudflare-Dashboard, *Workers & Pages*, je dev-Worker *Settings → Domains & Routes*: für `workers.dev` und *Preview URLs* **Enable Cloudflare Access**. Alle Vorschauen des Kontos teilen danach die Regel „Cloudflare Workers Preview URLs“.
2. *Zero Trust → Access*: Anmeldung über GitHub, Einmal-PIN als Rückfall (UV4); nur der Owner ist zugelassen.
3. Ein Service-Token für Smoke-Tests und Agenten anlegen und in die Regeln aufnehmen; ID und Secret als `CF_ACCESS_CLIENT_ID` und `CF_ACCESS_CLIENT_SECRET` ins Projekt.

Ohne Schritt 3 besteht der Smoke-Test hinter Access mit einer Warnung, weil die Umgebung nur auf die Anmeldung umleitet.

## Versionen

Der Workflow und seine Aktionen (`.github/actions/platform-*`) werden zusammen per Tag `env-v<n>` ausgeliefert. Eine Änderung, die Projekte brechen kann, bekommt einen neuen Tag; Fremdaktionen sind per Commit gepinnt, Werkzeuge per Prüfsumme.

| Tag | Inhalt |
| --- | --- |
| `env-v1` (04.12.2026) | Produktion, Dev, Vorschau je Pull Request; Secrets im Repository |
| `env-v2` (noch nicht gesetzt) | dazu die Eingabe `vault` und die Aktion `platform-vault`; Aufrufer gewähren `id-token: write` |

Einen Tag setzt der Owner. Seit `env-v2` entscheidet ein Tag `env-v*` mit, welcher Code die Variablen eines Projekts sieht; die Tags gehören deshalb unter ein Ruleset, das Versetzen und Löschen verbietet. Die Projektfabrik lässt einen Plan mit Umgebung erst freigeben, wenn der Tag veröffentlicht ist, den ihre Startdateien rufen.
