# ADR 0072: Projektfabrik mit einer Freigabe, Inventar und Abbau; der Zustand nach einem Deployment zählt

- **Status:** gebaut am 07.12.2026 (Strukturplan S7, vom Owner gestartet). SD3 und SD8 des Strukturplans sind so umgesetzt, wie dort empfohlen. Der erste echte Lauf gegen GitHub und Cloudflare steht aus; was dafür noch beim Owner liegt, steht unter *Offen*.
- **Datum:** 07.12.2026
- **Bezug:** [ADR 0071](0071-account-project-app-connection.md) (Ebenen, Verbindungen, Betriebsart, Klasse `infra`), [ADR 0063](0063-environments-and-urls-per-project.md) (Umgebungen, `project-deploy.yml`), [ADR 0064](0064-a-project-owns-repositories.md) (Repositories), [ADR 0065](0065-project-variables-vault.md) (Tresor), [ADR 0067](0067-autopilot.md) (Autopilot), [ADR 0046](0046-one-github-app-from-a-manifest.md) (GitHub App)
- **Umsetzung:** [Strukturplan](../../product/structure-plan.md) S7; [Projektfabrik](../../product/projektfabrik-plan.md) B2 bis B7; [Umgebungen](../../product/environments-plan.md) E6

## Anlass

Ein neues Projekt brauchte bisher Handgriffe an vier Stellen: Repository bei GitHub anlegen, im Office verbinden, Manifest und Ablauf von Hand einchecken, Secrets im Repository setzen. Danach wusste die Plattform nicht, was sie angelegt hatte, und konnte nichts davon wieder entfernen. Und ein gescheitertes Dev-Deployment hatte keine Folge: Es wurde gespeichert und gezeigt, das Projekt mergte weiter (Strukturplan 2.6).

## Entscheidung

### 1. Ein Lauf ist ein Plan, eine Freigabe, dann Schritte

Die Fabrik fragt sieben Dinge (Wunsch in einem Satz, Name, Art, Bauplan, privat oder öffentlich, Variablengruppen, Betriebsart) und macht daraus einen **Plan**: was entsteht, bei welchem Anbieter, was es kostet und was noch fehlt. Ein Plan ist eine Frage, keine Handlung; es existiert danach nichts.

Der Owner gibt den Plan **einmal** frei. Die Freigabe gilt für genau diesen Plan: Sie nennt seinen Hash (Antworten, Repository, Ressourcen, Tag des Ablaufs), und die API prüft ihn vor dem ersten Schritt erneut. Ein Plan mit einem Problem, das blockiert, lässt sich nicht freigeben. Probleme und Kosten gehören nicht zum Hash, denn ein gelöstes Problem ändert nichts an dem, was freigegeben wurde.

Danach laufen die Schritte ohne weitere Frage:

| Schritt | Inhalt |
| --- | --- |
| Repository anlegen | im Konto des Owners, mit README |
| Zugang des Teams prüfen | die GitHub App muss das neue Repository sehen, sonst liest kein Agent und kein Webhook kommt an |
| Projekt anlegen | Projekt der gewählten Art mit Kürzel, primäres Repository zugeordnet |
| Variablen anhängen | die gewählten Gruppen des Tresors (entfällt ohne Gruppe) |
| Startdateien committen | App, Manifest, Aufruf des Ablaufs, Lockfile als ein Commit auf `dev`; `main` bekommt keinen Ablauf |
| Ziel beginnen | der Satz des Owners wird der Entwurf des Ziels |
| Betriebsart setzen | Vorgabe „Selbstständig“ (SD3) |
| Auf die Dev-Adresse warten | fertig, sobald das erste Dev-Deployment läuft |

Jeder Schritt ist wiederholbar: Er sieht zuerst nach, was ein früherer Versuch hinterlassen hat, und tut nur, was fehlt. Scheitert ein Schritt, hält der Lauf dort mit dem Grund des Anbieters an; „Fortsetzen“ macht an derselben Stelle weiter und legt nichts doppelt an.

**Wer darf.** Anlegen und Löschen bei einem Anbieter ist die Aktionsklasse `infra` (ADR 0071, S6): hart, keine Stufe der Autonomie tut es, und kein Agent hat ein Werkzeug für die Fabrik. Ihr Rahmen ist die Freigabe eines Plans. Das ältere Werkzeug `repo_create` der Rolle DevOps bleibt, wie es war (Klasse `project`, jedes Mal mit Freigabe); was es anlegt, steht nicht im Inventar. Planen, freigeben, fortsetzen und verwerfen verlangen die Scopes `organization:write` und `github:write`; beide hat nur der Owner.

### 2. Baupläne liegen in diesem Repository

Ein Bauplan ist fester, versionierter Code in `apps/api/src/factory/blueprints.ts`. Gleiche Antworten ergeben gleiche Dateien; kein Modell schreibt eine Zeile davon. Ein Test prüft, dass das Manifest der Startdateien eines ist, das die Plattform annimmt.

- `worker-app`: eine kleine App als Cloudflare Worker mit Dev-Umgebung, für die Arten, zu denen sie passt.
- `repository`: nur das Repository, ohne Umgebung; für jede Art.

Es gibt **kein Vorlagen-Repository**. Ein zweites Repository müsste aktuell gehalten werden und bräuchte ein eigenes Recht bei GitHub. `starter/lock.json` legt jede Paketfassung fest, die das erste Deployment installiert; im neuen Repository wird daraus `package-lock.json`.

### 3. Inventar vor dem Anlegen, Abbau nur aus dem Inventar

Jede Ressource bekommt eine Zeile in `project_resources`, **bevor** der Anbieter gefragt wird (Zustand `planned`). Es gibt also nichts, wovon die Plattform nicht weiß, auch wenn der Lauf mitten im Schritt abbricht. Die Zeile des Dev-Workers entsteht vor dem Push, der seinen ersten Lauf auslöst.

Der Abbau ist ein Lauf derselben Art: Plan, eine Freigabe, Schritte. Er geht das Inventar durch und sonst nichts:

1. Arbeit anhalten (Betriebsart „Aus“, laufende Abläufe beenden).
2. Den Dev-Worker beim Anbieter löschen, solange das Projekt seinen Zugang noch hat.
3. Variablengruppen lösen, Lese-Tokens widerrufen.
4. Das Repository **archivieren**, nicht löschen. Archivieren macht ein Klick bei GitHub rückgängig, Löschen nicht.
5. Das Projekt in der Plattform archivieren; der Verlauf bleibt lesbar.

Was sich nicht entfernen ließ, bleibt im Inventar als „geblieben“ mit dem Grund. Für ein verbundenes, nicht von der Fabrik angelegtes Repository und für das Projekt der Plattform selbst gibt es keinen Abbau. „Projekt entfernen“ in der Akte ist ausgeblendet, solange die Fabrik noch etwas Lebendes im Inventar führt.

### 4. Variablen kommen per OIDC aus dem Tresor in den Ablauf

Ein von der Fabrik angelegtes Repository hält **kein** Secret. `project-deploy.yml` holt die Variablen der Stufe zur Laufzeit: `GET /api/variables/workflow` mit dem OIDC-Token des Laufs von GitHub Actions. Die API prüft die Signatur (RS256 gegen die Schlüssel von GitHub), Aussteller, Empfänger (die eigene Adresse) und Gültigkeit und verlangt außerdem:

- `job_workflow_ref` ist `project-deploy.yml` aus dem Repository der Plattform unter einem Tag `env-v<n>`. Ein Lauf, der einen anderen Ablauf oder einen Branch ruft, bekommt nichts.
- `repository` ist genau einem aktiven Projekt als Repository zugeordnet.
- Die Stufe folgt nur aus den Angaben des Tokens: Pull Request → Vorschau; Push oder Start von Hand auf dem Arbeitszweig `dev` unter einer Umgebung `…-dev` → Entwicklung; auf dem Hauptzweig unter `…-production` → Produktion. Alles andere wird abgelehnt.

Die Aktion `platform-vault` maskiert jeden Wert, bevor sie ihn weitergibt, und ersetzt keine Namen des Runners (`GITHUB_*`, `RUNNER_*`, `PATH` und ähnliche). Jeder Abruf steht im Protokoll des Tresors mit `workflow:<repo>#<lauf>`. Lese-Tokens (ADR 0065) bleiben für Repositories, die nicht über den Ablauf der Plattform ausliefern.

Die Änderung ist für Aufrufer nicht abwärtskompatibel (sie müssen `id-token: write` gewähren) und bekommt deshalb den Tag `env-v2`. `env-v1` bleibt, wie es ist. Der Plan eines neuen Projekts prüft, ob der Tag veröffentlicht ist, und lässt sich sonst nicht freigeben.

### 5. Die Fabrik erreicht den Tresor durch genau eine Tür

ADR 0065 hält fest, dass kein Werkzeug und kein Lauf einen Wert liest. Die Fabrik braucht zwei Dinge aus dem Tresor: Namen (fehlt der Zugang zum Hosting?) und beim Abbau einmal den Zugang zum Hosting, um den Worker zu löschen. Beides geht durch `factory/vault.ts`:

- Nur `index.ts` und `factory/vault.ts` importieren `variables/`.
- Nur `factory/teardown.ts` ruft den einen Aufruf, der einen Wert liest; er steht im Protokoll und erreicht kein Modell, kein Ereignis und kein Log.
- Die Fabrik selbst ist nur aus `index.ts` und `work/dev-health.ts` erreichbar.

`tests/api-variables-guard.test.ts` prüft alle drei Sätze.

### 6. Der Zustand nach einem Deployment zählt (SD8)

Scheitert ein Dev-Deployment, öffnet die Plattform **eine Störung** je App (`deployment_incidents`) mit dem gescheiterten Lauf als Beleg und legt **ein Reparatur-Ticket** an. Solange die Störung offen ist, mergt das Projekt nichts außer diesem Ticket: Eine Änderung, die auf ein Dev landet, das nicht läuft, lässt sich nicht arbeiten sehen, und jeder weitere Merge macht die Ursache schwerer zu finden. Wartende Tickets nennen den Grund („Dev läuft nicht“, Wartegrund `dev_broken`); das Lagebild und die Projektakte zeigen die Störung mit Ticket und Lauf.

Läuft Dev wieder, schließt die Störung, und die angehaltenen Merges gehen von selbst weiter. `work/dev-health.ts` vergleicht Ist und Soll, statt auf ein Ereignis zu reagieren: Es läuft nach jedem Deployment-Ereignis und im Takt, ein zweiter Aufruf ändert nichts, ein verlorenes Ereignis holt der nächste nach. Zurückrollen von Produktion bleibt beim Owner.

## Wo es steht

| Teil | Ort |
| --- | --- |
| Tabellen | `apps/api/migrations/0082_factory.sql` (`factory_runs`, `project_resources`, `deployment_incidents`), Postgres-Schema nachgezogen (ADR 0045) |
| Fabrik | `apps/api/src/factory/` (`blueprints.ts`, `plan.ts`, `provision.ts`, `teardown.ts`, `runs.ts`, `store.ts`, `providers.ts`, `vault.ts`, `routes.ts`) |
| Störungen | `apps/api/src/environments/incidents.ts`, `apps/api/src/work/dev-health.ts`, Merge-Prüfung in `workflow/complete.ts` |
| OIDC | `apps/api/src/variables/workflow.ts`, `.github/actions/platform-vault/`, `.github/workflows/project-deploy.yml` |
| Office | `/settings/projects/new` (Fragen, Läufe), `/settings/projects/new/<lauf>` (Plan, Freigabe, Schritte, Inventar), Projektakte · Einstellungen (Inventar, „Abbau planen“), Projektakte · Übersicht (Störung) |
| Tests | `tests/api-factory.test.ts`, `scenario-dev-broken.test.ts`, `api-variables-workflow.test.ts`, `api-variables-guard.test.ts`, `platform-vault.test.ts`, `platform-deploy.test.ts`, `office-factory.test.tsx`, `office-scope.test.tsx` |

**Routen:** `GET /api/factory/options`, `GET /api/factory/runs`, `POST /api/factory/plans`, `GET /api/factory/runs/:id`, `POST /api/factory/runs/:id/approve|resume|cancel`, `GET /api/projects/:id/resources`, `POST /api/projects/:id/teardown`, `GET /api/variables/workflow`. Keine Antwort trägt einen Wert des Tresors; ein Plan nennt Namen.

## Was enger wurde als geplant

- **Kein Sandkasten, keine eigene Organisation** (Projektfabrik P2): Repositories entstehen im Konto des Owners, über seinen eigenen Zugang. Eine GitHub App darf in einem persönlichen Konto keine Repositories anlegen.
- **Kein Infisical je Projekt** (Projektfabrik P3, F5): Der Tresor der Plattform (ADR 0065) ist die Quelle, OIDC geht an die Agenten-API statt an Infisical.
- **Kein Einrichten für bestehende Repositories** (Umgebungen E6): Die Fabrik legt nur Neues an. Ein vorhandenes Repository wird wie bisher verbunden und bekommt Manifest und Ablauf über ein Ticket.
- **Kein Cloudflare Access** (Umgebungen E5): Die Dev-Adresse eines neuen Projekts ist öffentlich erreichbar, bis der Owner Access im Plattformkonto einschaltet.
- **Laufzeit-Secrets des Workers setzt die Fabrik nicht.** Die Variablen stehen dem Ablauf zur Bauzeit zur Verfügung; was die App zur Laufzeit braucht, ist ein Ticket des Projekts.
- **Dev-Variablen gibt es nur vom Zweig `dev`**, Produktions-Variablen nur vom Hauptzweig; eine andere Zuordnung lehnt die Route ab.
- **Ein Starter, eine App.** Eine zweite App ist ein Ticket des Projekts, keine Frage der Fabrik.

## Folgen

- Ein neues Projekt braucht keinen Handgriff im Dashboard eines Anbieters, sobald der Zugang zum Hosting einmal in einer Variablengruppe liegt.
- Der persönliche Zugang des Owners bei GitHub braucht das Recht, Repositories anzulegen und zu archivieren, und das Recht `workflow`, weil die Startdateien einen Ablauf enthalten. Fehlt eines, hält der Lauf am Schritt mit den Worten von GitHub an.
- Wer `project-deploy.yml@env-v2` ruft, vertraut der Agenten-API als Quelle seiner Variablen. Ein Tag `env-v*` ist damit sicherheitsrelevant: Wer ihn versetzen kann, bestimmt, welcher Code die Variablen sieht.

## Offen

- ~~Tag `env-v2` veröffentlichen~~: gesetzt am 07.12.2026 auf `811a04d` (Freigabe des Owners). Ein Plan mit Umgebung prüft weiterhin, ob der Tag da ist, den seine Startdateien rufen.
- **Der erste echte Lauf** auf `api-dev`: Repository, Dev-Adresse, Abbau. Getestet ist die Kette gegen nachgebildete Anbieter und im Office gegen eine eigene API mit Testdaten; der geänderte Ablauf selbst ist erst mit einem echten Lauf bewiesen. Der OIDC-Teil lief am 15.12.2026 zum ersten Mal echt: `la-barberia` und `spotlees.de` bekamen ihre Variablen der Stufe Entwicklung aus dem Tresor von `api-dev`.
- **Zugang zum Hosting im Tresor:** `CLOUDFLARE_API_TOKEN` und `CLOUDFLARE_ACCOUNT_ID` in einer Variablengruppe für die Stufe „Entwicklung“.
- **Schutz der Tags `env-v*`** im Repository der Plattform (Ruleset), damit kein Push einen Tag versetzt.
- Cloudflare Access (E5), Einrichten bestehender Repositories (E6), Laufzeit-Secrets des Workers.
- Das Werkzeug `repo_create` auf die Fabrik umstellen oder entfernen (Strukturplan S10), damit es nur einen Weg zu einem neuen Repository gibt.
