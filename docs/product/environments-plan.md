# Umgebungen je Projekt: eine URL je App und Stufe, sichtbar im Office

- **Stand:** 03.12.2026, geprüft gegen den Code auf `dev` (`7c872da`) und die Cloudflare-Dokumentation vom selben Tag; E1 bis E4 gebaut am selben Tag (Abschnitte 11 und 12); Stand nach S7 des Strukturplans in Abschnitt 13
- **Zweck:** Jedes Projekt, neu oder bestehend, hat je App und Stufe (Produktion, Dev, Vorschau je PR) eine URL. Die Pipeline baut, prüft, deployt und meldet automatisch, mit Sicherheitsprüfungen. Das Office zeigt die Links mit Zustand und Tickets. Das Modell passt für Backend, Fullstack, statische Seiten, Mobile, CLI und Bibliotheken.
- **Besitzer:** Owner (Ugur)
- **Entscheidung dazu:** [ADR 0063](../architecture/decisions/0063-environments-and-urls-per-project.md) (angenommen 03.12.2026 mit den Empfehlungen zu UV1 bis UV8)
- **Verhältnis zu anderen Plänen:**
  - **Nachverfolgbarkeit:** Die Deployments aus [N7](traceability-plan.md) gehen in E1 bis E3 auf. Die Härtung H2 bis H4 bleibt davor.
  - **Projektfabrik:** Ihre Bausteine B4 bis B6 ([Projektfabrik](projektfabrik-plan.md)) bekommen hier ihr Modell. Die Fabrik ruft später dieselbe Einrichtung (E6) für neue Projekte auf.
  - **Masterplan:** Freigegeben am 03.12.2026. E1 bis E8 folgen im [Masterplan](office-master-plan.md) auf H2 bis H4 der Nachverfolgung.

## 1. Kurz

Heute hat nur diese Plattform Umgebungen. Die anderen fünf Projekte (RC, ALB, MNP, VS, VRL) haben im Datenmodell keine einzige URL. Die Vorschau aus ADR 0036 ist gebaut, aber abgeschaltet, und sie passt nur auf einen Teil der Repositories.

Der Plan baut das von der Wurzel her neu auf, aus fünf Bausteinen:

| Nr. | Baustein | Kern |
| --- | --- | --- |
| A | **Modell** | App, Umgebung, Deployment. Eine App hat Art und Ziel; eine Umgebung ist App × Stufe mit genau einer URL |
| B | **Spiegel** | Gewollt aus `.github/platform.json` im Repository, geschehen aus GitHub-Deployments, angezeigt aus D1 |
| C | **Pipeline** | Ein wiederverwendbarer Workflow baut, prüft, deployt, testet und meldet je App und Stufe; Ziele sind Adapter |
| D | **Schutz** | Access vor Dev und Vorschau, Secrets über OIDC aus Infisical, Prüfungen vor jedem Deployment, Produktion nur aus `main` |
| E | **Office** | Block *Umgebungen* am Projekt, Chips an der Projektkarte, „dev ✓ seit …“ am Ticket |

Leitsatz: **Beobachten vor Betreiben.** Was GitHub schon an Deployments kennt, zeigt das Office sofort. Den eigenen Workflow braucht nur, wer betrieben werden will.

## 2. Was heute da ist

| Glied | Stand | Beleg |
| --- | --- | --- |
| Projektmodell | Kein Feld für Ziel, Umgebung oder URL. `domain` ist angelegt, wird aber nie gesetzt und im Office nicht gezeigt | `migrations/0001_init.sql`, `projects/repositories.ts:167` |
| Vorschau | Tabelle `previews` (Alias, URL, SHA), Werkzeug `preview_deploy` mit Freigabe, nur über die Workstation. Wrangler-Datei muss im Wurzelverzeichnis liegen, Upload per `versions upload --preview-alias` | `migrations/0022_previews.sql`, `workstation/previews.ts`, `tools/sandbox.ts:84-140` |
| Workstation | Code fertig, in `wrangler.jsonc` nicht gebunden; `CF_WORKERS_SUBDOMAIN` fehlt. Das Office zeigt „Previews sind noch nicht eingerichtet“ | `apps/api/wrangler.jsonc`, ADR 0036 |
| Deploy dieser Plattform | `api-deploy.yml` und `office-deploy.yml` mit GitHub-Umgebungen. Beide melden unter `api-dev`/`api-production`; Site und Portal deployt Vercel | `.github/workflows/*.yml` |
| Git-Spiegel | Commits, Refs, PRs, CI in D1; `work_links.kind` erlaubt schon `deployment`, eine Tabelle `deployments` fehlt | `migrations/0063_git_mirror.sql` |
| GitHub App | Kein Recht `deployments`, kein Ereignis `deployment_status` | `github/manifest.ts:8-21` |
| Office | Projektliste und Projektseite ohne URLs; einziger Außenlink der Projektkarte ist GitHub | `features/projects/ui/*`, `features/agents/ui/projects/ProjectCard.tsx:95` |
| Konten | Plattformkonto mit Workers Paid seit 30.11.2026; ViralSync hat Konto und Zone für sich (ADR 0023). Lokales Wrangler zeigt auf das ViralSync-Konto | `docs/operations/cloudflare-usage.md` |

Widersprüche, die der Plan mit auflöst:
- ADR 0040 sagt „Workers Paid nicht gebucht“. Das ist überholt.
- ADR 0024 nennt die API „die einzige App dieses Repositories auf Cloudflare“. Seit ADR 0039 läuft auch das Office dort.
- Der Plan zur Nachverfolgbarkeit legt `environment:` einmal in N6 (Abschnitt 6.2), einmal in N7. Hier gehört es zu E3.

## 3. Was Cloudflare seit 2026 bietet

Geprüft in der Dokumentation am 03.12.2026:

| Fähigkeit | Was sie leistet | Grenze |
| --- | --- | --- |
| **Worker Previews** (`wrangler preview`, ab Wrangler 4.135) | Je Branch oder PR eine Vorschau unter demselben Worker mit eigenem Code, eigener Konfiguration (`previews`-Block), eigenen Secrets und eigener URL. Durable Objects und Container sind je Vorschau automatisch getrennt | 500 Vorschauen je Worker, 100 Deployments je Vorschau. Service-Bindings, Workflows, Routen, Cron und Queue-Consumer zeigen auf Produktion |
| Vorschau-URLs | `<name>-<worker>.<sub>.workers.dev` (mit `noindex`) oder `<name>.<eigene-domain>` mit automatischem Wildcard-Zertifikat | Universal SSL deckt nur eine Ebene; `pr-12.app.zone.tld` braucht den Advanced Certificate Manager |
| Version URLs (heute in ADR 0036) | Eine hochgeladene Version, aber mit den Ressourcen der Produktion | Keine Trennung, für Worker mit Durable Objects nicht verfügbar. Cloudflare rät für PRs davon ab |
| Workers Builds | Git-verbundene CI bei Cloudflare, Vorschau je Branch, Kommentar am PR, per API einrichtbar | Je Konto eine Cloudflare-GitHub-App; nur Cloudflare-Ziele |
| Access für Worker | Regel für alle Vorschauen des Kontos, für einen Worker oder für einen Hostnamen; Service-Tokens für Maschinen | Worker-Regeln tragen keine WebSockets; dafür Hostname-Regeln |
| Workers for Platforms | Beliebig viele Worker in einem Namensraum hinter einem Dispatch-Worker | 25 $ im Monat; gedacht für fremden Code in großer Zahl |
| Limits Workers Paid | 500 Worker je Konto, 100 eigene Domains je Zone, 1.000 Routen je Zone | Reicht für etwa 80 Projekte mit je drei Apps |

Folgerungen:
- Die Lücke aus ADR 0036 (keine Vorschau für Worker mit Durable Objects) ist zu.
- `versions upload` ist für Vorschauen der falsche Weg.
- Workers for Platforms lohnt erst mit der Projektfabrik in großer Zahl.

## 4. Zielbild

### 4.1 Modell

```
Projekt (VRL) ──< App (web, api) ──< Umgebung (production | dev | preview:pr-12) ──< Deployment (SHA, Zustand, URL, Zeit)
                                                                                          └── work_links → Tickets (R8)
```

| Art | Beispiele | Ziele (Adapter) | URL je Stufe | Vorschau |
| --- | --- | --- | --- | --- |
| `web` (Fullstack, SSR) | Next.js per OpenNext, Remix, Astro | `cloudflare-workers`, `vercel` (nur beobachten) | Produktion: eigene Domain; Dev: Hostname in der Dev-Zone; Vorschau: Worker Preview | ja |
| `api` (Backend, Server) | Hono, eigene Worker, später Container | `cloudflare-workers`, später `container` | wie `web`, dazu `/health` für den Smoke-Test | ja, Durable Objects getrennt |
| `static` | Dokumentation, Landingpage | `cloudflare-workers` (Static Assets) | wie `web` | ja |
| `worker` (ohne Oberfläche) | Cron, Queue-Consumer | `cloudflare-workers` | Link zur Übersicht im Dashboard, kein öffentlicher Endpunkt | nein (Cron und Queues zielen auf Produktion) |
| `mobile` | Expo, React Native | `expo` (EAS Update, Kanal je Stufe; Builds zur internen Verteilung) | Link zur Update-Seite mit QR-Code; Produktion: Store-Eintrag | ja, Update-Branch je PR |
| `cli`, `library` | repoan-cli | `github-release`, `npm` | Link zur Release-Seite; Kanäle `next`/`latest` statt Stufen | nein |

Daten sind keine eigene App, aber Teil der Umgebung:
- D1, KV und R2 je Stufe; Vorschauen teilen eine Vorschau-Ressource (UV8).
- Neon-Branch je Stufe, auf Wunsch je PR.
- Das Office zeigt sie als Zustand neben der URL, ohne Zugangsdaten.

### 4.2 Gewollt: `.github/platform.json` im Repository

```jsonc
{
  "$schema": "https://api.uguroezdamar.com/schemas/platform.json",
  "apps": [
    { "id": "web", "path": "apps/web", "kind": "web", "target": "cloudflare-workers",
      "production": { "domain": "viralsync.io", "account": "viralsync" },
      "dev": { "host": "vrl" }, "preview": true, "health": "/api/health" },
    { "id": "mobile", "path": "apps/mobile", "kind": "mobile", "target": "expo", "preview": true }
  ]
}
```

Regeln:
- Nur Namen und Bezüge, nie Werte. `account` nennt ein Konto aus dem Katalog der Plattform, kein Token.
- Fehlt die Datei, gilt *Beobachten*: Apps entstehen aus den Namen der gemeldeten GitHub-Umgebungen (`office-dev` → App `office`, Stufe `dev`).
- Die Plattform prüft die Datei beim Spiegeln gegen das Schema. Ein Fehler steht am Projekt und blockiert nichts.

### 4.3 Geschehen: GitHub-Deployments

- Jedes Deployment ist ein GitHub-Deployment mit `environment` (Konvention `<app>-<stufe>`, bei einer App die Stufe allein; Vorschau `<app>-preview` mit `transient_environment`) und `environment_url`.
- GitHub Actions legt beides an, sobald ein Job `environment: { name, url }` trägt. Vercel und Workers Builds melden von sich aus.
- Die Plattform liest `deployment` und `deployment_status` über den Eingang aus H1 (Wiederholung inklusive) und gleicht im Cron ab: die letzten Deployments je Umgebung über die REST-API, begrenzt wie der Git-Spiegel.

### 4.4 Angezeigt: Spiegel in D1

| Tabelle | Schlüssel | Inhalt |
| --- | --- | --- |
| `project_apps` | `(tenant_id, project_id, app)` | Pfad, Art, Ziel, Produktionsdomain, Konto-Bezug, Quelle (`manifest` \| `observed`), Fehler beim Prüfen |
| `environments` | `(tenant_id, project_id, app, name)` | Stufe, URL, Ref oder PR, Zustand (`active` \| `inactive` \| `failed` \| `destroyed`), geschützt ja/nein, letztes Deployment, SHA, Zeit |
| `deployments` | `(tenant_id, project_id, id)` | GitHub-Deployment-ID, App, Umgebung, SHA, Ref, Zustand, URL, Auslöser (Login), Zeiten. Verknüpft über `work_links` (`deployment`) |

- Alle drei Tabellen sind mandantengebunden, stehen im Datenkatalog unter *Projekte* und haben das Postgres-Schema nachgezogen.
- `previews` geht in `environments` auf (Stufe `preview`) und wird nach E8 gelöscht.

### 4.5 Pipeline: `project-deploy.yml`

Der wiederverwendbare Workflow liegt in diesem Repository und wird per Tag gepinnt (`@env-v1`). Das Projekt hat nur einen Aufruf von etwa 15 Zeilen:

```yaml
on:
  push: { branches: [main, dev] }
  pull_request: { types: [opened, synchronize, reopened, closed] }
permissions: { contents: read, deployments: write, id-token: write, pull-requests: write }
jobs:
  deploy:
    uses: devUgur/uguroezdamar.com/.github/workflows/project-deploy.yml@env-v1
    secrets: inherit
```

| Job | Was er tut | Läuft bei |
| --- | --- | --- |
| `plan` | Liest `.github/platform.json`, bestimmt Apps (nur die mit Änderungen unter ihrem Pfad) und Stufe: `main` → `production`, `dev` → `dev`, PR → `preview:pr-<n>`, PR geschlossen → Abbau | immer |
| `secure` | Secret-Scan (gitleaks), Abhängigkeiten (osv-scanner, bei PRs nur neue Funde), statische Analyse (UV5), Lizenzen | vor jedem Deployment, nicht beim Abbau |
| `verify` | Tests, Typecheck und Build des Projekts nach Konvention (`pnpm check` bzw. `test`/`build`, falls vorhanden) | vor jedem Deployment |
| `deploy` | Je App über den Adapter des Ziels. Secrets per OIDC aus Infisical (Projekt und Umgebung aus dem Manifest), nie als Datei im Repository | nach `secure` und `verify` |
| `smoke` | HTTP-Prüfung der URL und des `health`-Pfads, bei geschützten Umgebungen mit Access-Service-Token | nach `deploy` |
| `report` | GitHub-Deployment mit URL und Zustand; Kommentar am PR mit Links (wird aktualisiert, nicht vervielfacht) | immer |
| `teardown` | Vorschau löschen, Deployment auf `inactive` | PR geschlossen; der Cron der Plattform räumt nach 14 Tagen ohne Deployment nach |

Adapter `cloudflare-workers`:
- Produktion: `wrangler deploy`.
- Dev: `wrangler deploy --env dev`.
- Vorschau: `wrangler preview --name pr-<n>` gegen den dev-Worker; `previews`-Block mit Vorschau-Ressourcen.
- Migrationen (D1) laufen vor dem Deploy derselben Stufe. Für Vorschauen einmal gegen die gemeinsame Vorschau-Datenbank, wie Cloudflare es vorsieht.
- Worker-Namen: `<key>-<app>` und `<key>-<app>-dev`, klein geschrieben, Grenze 54 Zeichen wie heute in `previewWorkerName`.

Die übrigen Adapter:
- `vercel` nur beobachten: Vercel meldet selbst.
- `expo`: `eas update --branch <stufe>`, URL zur Update-Seite.
- `github-release` und `npm` nur bei Tags: `npm publish --provenance` und die Release-Seite.

### 4.6 URLs

| Stufe | Schema (Vorschlag, UV1) | Beispiel |
| --- | --- | --- |
| Produktion | Domain des Produkts aus dem Manifest | `viralsync.io`, `api.uguroezdamar.com` |
| Dev | `workers.dev`-Adresse des dev-Workers `<key>-<app>-dev` (geändert 03.12.2026: keine eigene Zone) | `vrl-web-dev.<konto>.workers.dev` |
| Vorschau | `pr-<n>-<key>-<app>-dev.<konto>.workers.dev` (Worker Preview des dev-Workers) | `pr-12-vrl-web-dev.<konto>.workers.dev` |

Für diese Plattform bleiben die heutigen Namen (`api-dev.uguroezdamar.com`, `office-dev.uguroezdamar.com`); sie sind bereits angelegt und verlinkt.

### 4.7 Schutz (DevSecOps)

| Schicht | Maßnahme |
| --- | --- |
| Lieferkette | Aktionen per SHA gepinnt, `permissions:` je Job minimal, Workflow-Datei des Projekts unter CODEOWNERS, der wiederverwendbare Workflow nur per Tag. Dependabot für Aktionen |
| Geheimnisse | OIDC von GitHub zu Infisical (Machine Identity je Projekt und Stufe), Cloudflare-Token nur aus dem Konto des Produkts, Werte nie in D1, Logs oder Kommentaren. `wrangler secret bulk` aus der Pipeline, Vorschauen mit eigenen Secrets |
| Vor dem Deployment | gitleaks, osv-scanner, statische Analyse (UV5), Tests. Ein Fund mit hoher Schwere stoppt Dev und Produktion; an Vorschauen wird er gemeldet |
| Freigabe | Produktion nur aus `main`, und `main` ändert sich nur per PR nach Freigabe des Owners. Agenten lösen weder Merge noch Produktions-Deploy aus. Wo GitHub es für das Repository erlaubt, zusätzlich Pflicht-Prüfer an der Umgebung `production` (in E4 zu prüfen: bei privaten Repositories planabhängig) |
| Zugang | Access vor Dev und allen Vorschauen; Anmeldung nach UV4; Service-Token für Smoke-Test und Agenten. Vorschauen auf eigener Domain bekommen zusätzlich `X-Robots-Tag: noindex` |
| Laufzeit | Sicherheitsköpfe aus der Vorlage des Projekts, WAF-Regeln der Produktionszone nach Plan des Kontos, Logs der Worker 7 Tage |
| Nachweis | Jedes Deployment mit Auslöser, SHA, Ergebnis und Tickets im Spiegel; SBOM als Artefakt des Laufs; Attestierung der Herkunft, wo GitHub sie für das Repository anbietet |

### 4.8 Office

- **Projektseite** (`/settings/projects/[id]`): Der Block *Umgebungen* ersetzt *Previews*.
  - Er zeigt eine Tafel mit einer Zeile je App und Spalten Produktion, Dev und Vorschauen.
  - Jede Zelle zeigt einen Link (öffnet im neuen Tab), einen Zustandspunkt, den Kurz-SHA mit Alter und die Tickets seit dem vorigen Stand.
  - Offene Vorschauen stehen als Liste mit PR-Nummer, Titel und Ticket-Schlüssel.
- **Welt:** Die Projektkarte im Projektdialog zeigt Chips `Prod`, `Dev` und `3 Vorschauen`, jeweils anklickbar. Mobile-Apps zeigen den QR-Code im Popover.
- **Ticket:** Im Block *Entwicklung* steht „dev ✓ seit 14:02 (a1b2c3d), Produktion –“ (R8 aus ADR 0062).
- **Projektliste:** eine Spalte mit dem Dev-Link.
- Kein iframe: Access, Cookies und Sicherheitsköpfe der Ziele verhindern es zu Recht. Einmal bei Access anmelden genügt für alle Umgebungen des Plattformkontos.
- API: `GET /api/projects/:id/environments` liefert Apps × Umgebungen samt letztem Deployment. Live über den Hub wie die Git-Ereignisse.

## 5. Ablauf an einem Beispiel

Ziel: ViralSync (VRL) bekommt Umgebungen.

1. Der Owner klickt im Office am Projekt *Umgebungen einrichten*, oder der DevOps-Agent schlägt es vor.
2. Der DevOps-Agent öffnet nach Freigabe einen PR im Repository `viralsync-io`:
   - `.github/platform.json`;
   - den Aufruf-Workflow;
   - den `previews`-Block und `env.dev` in der Wrangler-Datei;
   - CODEOWNERS für `.github/`.
3. Der PR selbst deployt seine erste Vorschau. Am PR steht der Link, im Office die Zeile `web · Vorschau pr-1`.
4. Der Owner führt einmal `pnpm ugur env setup VRL` aus, mit seinem Login. Das Werkzeug:
   - prüft Infisical-Identität und Access-Regeln;
   - legt fehlende Teile an und zeigt, was es tut;
   - setzt nur Namen, nie Werte in Ausgaben.
5. Merge nach `dev`: `vrl-web-dev.<konto>.workers.dev` steht, das Ticket zeigt „dev ✓“.
6. PR `dev` → `main` vom Owner: Produktion auf `viralsync.io`, das Ticket zeigt „Produktion ✓“.

## 6. Schritte

| Schritt | Umfang | Abnahme | Voraussetzung |
| --- | --- | --- | --- |
| **E1 Modell und Spiegel** | Migrationen `project_apps`, `environments`, `deployments`. Handler für `deployment` und `deployment_status` im Eingang. Abgleich im Cron. Lesen von `.github/platform.json` beim Push, mit Schema. `GET /api/projects/:id/environments`. Recht `deployments: read` und beide Ereignisse im Manifest der App. Tests auf SQLite und Postgres | Ein simuliertes Deployment erscheint als Umgebung mit URL; ein Manifest mit Fehler steht am Projekt | H2 (Mengen) |
| **E2 Office** | Block *Umgebungen*, Chips an der Projektkarte, Dev-Link in der Liste, R8 am Ticket | Auf dev zeigt UGR die Apps api, office, site und portal mit Dev- und Produktions-Link | E1 |
| **E3 Diese Plattform meldet sauber** | `office-deploy.yml` meldet unter `office-dev`/`office-production` (Secrets kopiert `pnpm ugur api`), `environment.url` in beiden Workflows; Site und Portal über Vercel beobachtet. Owner bestätigt die neuen Rechte der App | Erster echter Durchlauf: Push auf dev → Office zeigt „office · dev ✓“ mit SHA | E1, E2 |
| **E4 Wiederverwendbarer Workflow** | `project-deploy.yml` mit `plan`, `secure`, `verify`, `deploy`, `smoke`, `report`, `teardown`. Adapter `cloudflare-workers` mit Worker Previews. Tag `env-v1`. Workflow-Tests mit `act` oder einem Testrepository | Ein Testrepository bekommt bei PR, Merge und Schließen die richtigen Umgebungen; ein absichtlich eingecheckter Testschlüssel stoppt den Lauf | E1 |
| **E5 Zugang** | Access im Plattformkonto: eine Regel für alle Vorschauen, je dev-Worker `workers.dev` geschützt, Anmeldung nach UV4, ein Service-Token für Smoke-Test und Agenten (`CF_ACCESS_CLIENT_ID`, `CF_ACCESS_CLIENT_SECRET` als Secrets des Projekts). Keine eigene Zone, kein Kauf (UV1, geändert) | Ohne Anmeldung zeigt eine Dev-URL die Access-Seite; aus dem Office geöffnet nach einmaliger Anmeldung die App | E4, UV4 |
| **E6 Einrichten per Agent** | Werkzeug `environments_setup` für DevOps (mit Freigabe): PR mit Manifest, Aufruf, `previews`-Block und CODEOWNERS. Infisical-Identität je Projekt und Stufe über `pnpm ugur env setup`. Erster Pilot: ein kleines Projekt (MNP oder ALB), dann VRL | Pilotprojekt hat Produktion, Dev und Vorschau mit Links im Office, ohne Handarbeit im Dashboard | E4, E5 |
| **E7 Weitere Ziele** | Adapter `vercel` (beobachten, Projekt-Zuordnung), `expo` (mobile), `github-release` und `npm`, Neon-Branch je Stufe oder PR | Je Ziel ein Testrepository mit grünem Lauf und Link im Office | E4 |
| **E8 Aufräumen und Kennzahlen** | `previews` in `environments` überführen und löschen. `preview_deploy` startet den Workflow (`workflow_dispatch`), statt selbst hochzuladen. ADR 0036 Abschnitt 4 als ersetzt markieren, ADR 0024 und 0040 korrigieren. DORA-Werte aus `deployments` (zusammen mit N8) | Keine Vorschau mehr über die Workstation; *Qualität* zeigt Deploy-Häufigkeit und Durchlaufzeit je Projekt | E6 |

Nebeneinander möglich: E2 und E4 nach E1; E5 parallel zu E4. E7 einzeln je Ziel.

## 7. Einordnung in die übrigen Pläne

- **H2 bis H4** (Härtung der Nachverfolgung) bleiben vor E1:
  - E1 nutzt den Eingang aus H1 und die Mengengrenzen aus H2.
  - Der CI-Stand aus H3 färbt die Zellen der Tafel.
  - Die Gesundheit aus H4 zeigt, ob Deployments ankommen.
- **N7** wird aufgeteilt:
  - Daten und Webhooks gehen in E1, R8 und der Block am Ticket in E2, `environment:` in den Workflows in E3.
  - Was übrig bleibt (Symbole auf der Tafel, `requireRef`), bleibt N7.
- **N8:** Die DORA-Werte brauchen `deployments` aus E1 und laufen mit E8 zusammen.
- **Projektfabrik:**
  - Der Fragebaum bekommt die Frage nach Art und Ziel je App und schreibt daraus `.github/platform.json`.
  - F-3 (Umgebungen und Secrets) und F-6 (Deploy) rufen E6 auf.
  - Die Vorschau „Stufe C“ ist der Vorschau-Job aus E4.

## 8. Was bewusst nicht kommt

- **Kein eigener Deploy-Dienst in der Plattform.** Die API hält keine Hoster-Tokens und lädt nichts hoch. Deployt wird in der CI des Projekts, die Plattform spiegelt und zeigt.
- **Keine Umgebungen nur im Office.** Was ausgeliefert wird, steht im Repository. Das Office ändert es per PR.
- **Kein Workers for Platforms jetzt.** Erst bei fremdem oder generiertem Code in großer Zahl. Der Adapter-Vertrag lässt den Wechsel ohne Umbau zu.
- **Keine iframes und keine Proxys.** Die Plattform reicht keine fremden Seiten durch.
- **Keine Kopie produktiver Daten** in Dev oder Vorschau.

## 9. Risiken

| Risiko | Gegenmaßnahme |
| --- | --- |
| Worker Previews sind neu (September 2026) und haben Lücken (Service-Bindings, Workflows, Queues zielen auf Produktion) | Adapter prüft die Bindings und warnt im Plan-Job; betroffene Apps deployen Vorschauen ohne diese Teile oder nur Dev |
| Kosten und Limits wachsen mit Projekten | Abbau beim Schließen, Aufräumen nach 14 Tagen, Zähler je Konto in der Nutzungsübersicht (ADR 0053); Schwelle für Workers for Platforms bei etwa 300 Workern |
| Ein Projekt-Workflow wird verändert, um Secrets abzugreifen | OIDC-Bindung an Repository, Branch und Umgebung; Produktions-Identität nur für `refs/heads/main`; CODEOWNERS auf `.github/` |
| Konten vermischen sich | Konto-Bezug im Manifest gegen einen Katalog der Plattform; Token nur aus dem Infisical-Projekt des Produkts; CLI prüft das Konto vor jedem Schritt wie `pnpm ugur cf whoami` |
| Statische Analyse auf privaten Repositories kostet bei GitHub | UV5: freie Werkzeuge im Workflow statt GitHub Code Security |

## 10. Entscheidungen

Am 03.12.2026 vom Owner angenommen, jeweils wie empfohlen. UV1 am selben Tag geändert: keine eigene Zone und kein Kauf, Dev und Vorschau laufen auf `workers.dev` (ADR 0063, *Geändert am 03.12.2026*).

| Nr. | Frage | Entschieden (wie empfohlen) |
| --- | --- | --- |
| UV1 | Unter welcher Domain laufen Dev und Vorschau? | Geändert: auf Cloudflares `workers.dev` (dev-Worker und seine Worker Previews). Die Domain steht auf der Public Suffix List, also teilt keine Umgebung Cookies mit einer anderen oder mit Produktion. Keine eigene Zone, kein Kauf |
| UV2 | In welchem Cloudflare-Konto laufen sie? | Dev und Vorschau aller Projekte im Plattformkonto (Workers Paid, Access an einem Ort); Produktion im Konto und in der Zone des Produkts (ADR 0023) |
| UV3 | Wo läuft die Pipeline? | Wiederverwendbarer GitHub-Workflow aus diesem Repository; Workers Builds nur als Adapter für reine Cloudflare-Projekte |
| UV4 | Womit meldet sich der Owner bei Access an? | GitHub als Anbieter, Einmal-PIN per E-Mail als Rückfall; Agenten und Smoke-Tests per Service-Token |
| UV5 | Welche statische Analyse für private Repositories? | Semgrep Community Edition, gitleaks und osv-scanner im Workflow (frei); CodeQL nur für öffentliche Repositories |
| UV6 | Wo liegt die Manifest-Datei? | `.github/platform.json`: gehört zur Pipeline, liegt unter CODEOWNERS und hält das Wurzelverzeichnis frei |
| UV7 | Vorschau je PR oder je Branch? | Je PR (`pr-<n>`). Agenten öffnen immer PRs; Branches ohne PR brauchen keine URL |
| UV8 | Welche Daten sehen Vorschauen? | Eine gemeinsame Vorschau-Datenbank je App mit Testdaten. Ein eigener Neon-Branch je PR, wo das Projekt Postgres nutzt. Nie Produktionsdaten |

## 11. Stand E1 bis E3 (03.12.2026)

| Teil | Stand |
| --- | --- |
| Daten | gebaut: Migration `0071_environments.sql` mit `project_apps`, `project_manifests`, `environments` (Schlüssel App × Slot: `production`, `dev`, `pr-<n>`) und `deployments` (letzter Status, Fakten zur Einordnung, `linked_at`). Mandantengebunden, im Datenkatalog unter *Projekte*, Postgres-Schema nachgezogen |
| Manifest | gebaut: `environments/manifest.ts` prüft `.github/platform.json` (Felder `id`, `path`, `kind`, `target`, `production.url` oder `.domain`, `production.account`, `dev.url`, `preview`, `health`, `vercel`); dieselben Regeln als JSON Schema unter `/schemas/platform.json`, ein Test hält beide gleich. Gelesen beim Push auf den Integrationsbranch, wenn ein Commit die Datei berührt, sonst im Cron, sobald der Branch weitergezogen ist. Eine fehlerhafte Datei steht am Projekt und in `trace status`; es gelten die Apps der letzten gültigen Fassung |
| Einordnung | gebaut: `environments/placement.ts`. `<app>-<stufe>` (auch `-prod`, `-preview`, `-pr-<n>`), die Stufe allein bei einer App, `Production – <vercel-projekt>` und `Preview – <vercel-projekt>`. Eine Vercel-Vorschau des Kopfs des Integrationsbranchs ist die Stufe `dev`, die eines PR-Kopfs `pr-<n>`, andere Branches bekommen keinen Platz (UV7). Mit Manifest zählen nur seine Apps; ohne entstehen Apps aus den Namen (`source = observed`) |
| Spiegel | gebaut: Ereignisse `deployment` und `deployment_status` über den Eingang aus H1 (nur gelesene Felder, aus `payload` nur `pr`). Der Cron liest je Projekt die 30 neuesten Deployments und holt den Status der zwei neuesten je Umgebung, solange er nicht endgültig ist; das Budget je Projekt stieg von 6 auf 8 Anfragen, gesamt von 40 auf 48 |
| R8 | gebaut: Ein erfolgreiches Deployment auf dev oder Produktion verknüpft die Tickets seiner Commits (`work_links`, `kind = deployment`): GitHubs Vergleich mit dem vorigen erfolgreichen Deployment desselben Slots, bis 300 Commits, dazu die PRs, deren Merge-Commit darunter ist. Das erste Deployment, das die Plattform sieht, nimmt die letzten 100 Commits. Ein Rücksprung (`behind`) bringt nichts Neues |
| API | gebaut: `GET /api/projects/:id/environments`, `GET /api/environments` (je Projekt erste App, Dev, Produktion, offene Vorschauen), `GET /api/tasks/:id/environments`. Vorschauen geschlossener PRs und solche ohne PR nach 14 Tagen ohne Deployment fallen aus der Ansicht. Die Adresse einer Stufe kommt aus dem Manifest, sonst vom Deployment |
| Office | gebaut: Projektseite, Block *Umgebungen* statt *Previews* (Tafel App × Produktion, Dev, Vorschauen mit Link, Zustand, Kurz-SHA, Alter, Tickets; Log bei Fehlschlag); Chips `Prod`, `Dev`, `n Vorschauen` an der Projektkarte im Projektfenster; Dev- und Prod-Link in der Projektliste; am Ticket *Ausgeliefert* mit „dev ✓ seit 14:02 (a1b2c3d), Produktion –“ je App, sobald etwas davon ausgeliefert ist |
| Diese Plattform | gebaut: `.github/platform.json` mit `site`, `portal` (Vercel), `office`, `api` (Cloudflare Workers). `office-deploy.yml` meldet unter `office-dev`/`office-production`, beide Workflows mit `environment.url`. `pnpm ugur api secrets --apply` kopiert den Service-Token der Stufe aus Infisical in die Umgebungen des Office; für beide Stufen ausgeführt |
| GitHub App | `deployments: read` und die Ereignisse `deployment`, `deployment_status` stehen im Manifest. Für die bestehende App bestätigt der Owner beides einmal in den Einstellungen der App; bis dahin zeigt das Office die Installation mit „Rechte bestätigen: deployments:read“, und die Umgebungen bleiben leer |
| Abweichungen | Das Feld `vercel` im Manifest ordnet Vercels Umgebungsnamen zu; der Plan kannte es nicht. `dev.host` ist mit der Änderung von UV1 entfallen. Die Umgebung hat zusätzlich den Zustand `pending` (ein Deployment läuft), die Adresse der vorigen bleibt solange stehen. `previews` bleibt bis E8; der Block zeigt fertige Workstation-Vorschauen unter der Tafel |
| Offen | Owner: Rechte der App bestätigen. Danach auf dev: ein Push zeigt „api · dev“ und „office · dev“ mit SHA, ein Ticket mit `Refs: UGR-…` zeigt „dev ✓ seit …“. Live-Aktualisierung des Blocks über den Hub folgt mit dem Live-Teil von N6 |

## 12. Stand E4 (03.12.2026)

| Teil | Stand |
| --- | --- |
| Workflow | gebaut: `.github/workflows/project-deploy.yml` (`workflow_call`) mit `plan`, `secure`, `verify`, `deploy`, `preview`, `teardown`. Smoke-Test und Meldung stecken in `deploy` und `preview`, damit der Zustand des Deployments den Smoke-Test einschließt. Anleitung für Projekte: [Umgebungen für ein Projekt](../operations/project-deploy.md) |
| Aktionen | gebaut: `.github/actions/platform-plan` (Node, ohne Abhängigkeiten; Stufe und Apps, Regeln in `plan.mjs` mit Tests), `platform-setup` (Node und Installation aus dem Lockfile), `platform-smoke` (HTTP-Prüfung, mit Access-Service-Token), `platform-cloudflare` (prüft Secrets, Token und Worker-Berechtigung im Konto vor wrangler) |
| Meldung | Dev und Produktion über `environment:` des Jobs (`<app>-<stufe>`, mit Adresse); Pflicht-Prüfer an `<app>-production` greifen dadurch. Vorschauen über die API unter `<app>-preview` mit `{ "pr": n }` und `auto_inactive: false`, damit mehrere PRs nebeneinander aktiv bleiben; beim Schließen auf `inactive` |
| Schutz | Fremdaktionen per Commit gepinnt, eigene per Tag; gitleaks und osv-scanner per Prüfsumme; `permissions: {}` oben, je Job das Nötige; PRs aus Forks deployen nicht; Checkout ohne gespeicherte Zugangsdaten |
| Abweichungen | osv-scanner meldet nur (Zusammenfassung, Warnung) statt bei hoher Schwere zu stoppen; Schweregrade folgen, wenn ein Projekt Funde hat. Semgrep (UV5), SBOM und Herkunfts-Attestierung folgen mit dem ersten Pilotprojekt. Secrets kommen als GitHub-Secrets (Repository für Dev und Vorschau, Umgebung `<app>-production` für Produktion); OIDC zu Infisical folgt mit E6. Kein PR-Kommentar: GitHub zeigt die Deployments am PR selbst |
| Tag | `env-v1` (04.12.2026) |
| Pilot MNP | `mein-neues-projekt` hat Manifest, Aufruf (mit `workflow_dispatch`) und Wrangler-Datei (`mnp-web`, `env.dev` = `mnp-web-dev` mit Preview URLs, statische Seite aus `public/`) und einen Branch `dev`. Bestanden am 04.12.2026: Dev unter `https://mnp-web-dev.uguroezdamar.workers.dev` (Deployment `web-dev`, Smoke 200), Vorschau aus Test-PR #26 unter `pr-26-mnp-web-dev.uguroezdamar.workers.dev` mit eigenem Stand (Deployment `web-preview`, `{ "pr": 26 }`), beim Schließen gelöscht (404) und auf `inactive` gesetzt. Gefunden und behoben: osv-scanner brach unter `bash -e` ab; Vorschau-Adresse aus der Ausgabedatei statt aus stdout; wrangler meldet ein zu eng gefasstes Token nur als „No access“, daher prüft `platform-cloudflare` den Zugang vorher. Das Token „API token for external CI/CD“ am Worker gilt nur für diesen Worker und taugt nicht |
| Vorschau am Ergebnis | 04.12.2026: Das Ticket zeigt unter *Umgebungen* die Vorschau seines offenen PRs als „Vorschau öffnen“ (mit „neuester Stand“, „zeigt noch <sha>“ oder „seit n Tagen unverändert“) und Dev und Produktion als Links dorthin, wo sie jetzt laufen. Die Abnahme zeigt die Vorschau über „Passt“, und die Chat-Meldung „… ist fertig und wartet auf dich“ bringt sie als Link mit. Projektseite: Vorschau-Zellen mit PR-Link und Lebensdauer; Projektkarte und Projektliste führen mit „n Vorschauen“ zu `#umgebungen` |
| Offen | Anzeige im Office prüfen (braucht `deployments: read` an der GitHub App); Produktion von MNP erst mit dem ersten PR `dev` → `main` und Freigabe des Owners; Zugang per Access (E5); dann E6 |

## 13. Stand nach S7 des Strukturplans (07.12.2026)

| Teil | Stand |
| --- | --- |
| E5 Zugang | nicht gebaut. Die Dev-Adresse eines neuen Projekts ist öffentlich erreichbar, bis der Owner Access im Plattformkonto einschaltet ([Anleitung](../operations/project-deploy.md#zugang-e5-einmal-im-plattformkonto)) |
| E6 Einrichten | für **neue** Projekte gebaut, als Schritt der Projektfabrik statt als Werkzeug `environments_setup`: Manifest, Aufruf des Ablaufs und Wrangler-Datei kommen mit den Startdateien auf `dev` ([ADR 0072](../architecture/decisions/0072-project-factory-and-state-after-deployment.md)). Für bestehende Repositories offen. Keine Infisical-Identität je Projekt: Die Variablen kommen aus dem Tresor der Plattform |
| Ablauf | `project-deploy.yml` mit der Eingabe `vault` und der Aktion `platform-vault` (OIDC statt Secrets im Repository); die Version heißt `env-v2`, weil Aufrufer `id-token: write` gewähren müssen. Der Tag ist seit dem 07.12.2026 gesetzt (`811a04d`, Freigabe des Owners) |
| Nach dem Deployment | Ein gescheitertes Dev-Deployment öffnet eine Störung mit einem Reparatur-Ticket und hält die Merges des Projekts an, bis Dev wieder läuft |
| Offen | Schutz der Tags `env-v*` (Ruleset), der erste echte Lauf, E5, E6 für bestehende Repositories, E7, E8 |
