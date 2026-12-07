# ADR 0063: Umgebungen und URLs je Projekt

- **Status:** angenommen mit den Empfehlungen zu UV1 bis UV8 (Owner, 03.12.2026); UV1 am selben Tag geändert: keine eigene Zone, Dev und Vorschau auf `workers.dev` (Abschnitt *Geändert am 03.12.2026*). E1 bis E4 gebaut. Entscheidungen im [Plan](../../product/environments-plan.md), Abschnitt 10
- **Datum:** 03.12.2026
- **Beteiligte:** Projektverantwortlicher
- **Ergänzt:** [ADR 0062](0062-project-keys-and-git-traceability.md) (Deployments im Git-Spiegel, R8), [ADR 0023](0023-cloudflare-dns-and-account-boundaries.md) (Konten und Zonen), [ADR 0024](0024-agent-platform-on-cloudflare.md) (Deploy-Workflow der API)
- **Ersetzt:** [ADR 0036](0036-isolated-workstations-and-previews.md), Abschnitt 4 (Vorschau per `versions upload` aus der Workstation), wirksam mit E8
- **Umsetzung:** [Umgebungen je Projekt](../../product/environments-plan.md), Schritte E1 bis E8

## Kontext

Der Owner am 03.12.2026:
- Jedes Projekt, neu oder bestehend, soll in der Entwicklungsumgebung einen Link haben, den er im Office anklickt und sieht.
- Für jede Umgebung soll es je Projekt eine URL geben.
- Es soll auch für Mobile und andere Arten von Projekten passen.
- Zuerst Backend, Server und Fullstack, nach DevOps- und DevSecOps-Art.

Heute:
- Nur diese Plattform hat Umgebungen: API und Office auf Workers, Site und Portal auf Vercel. Die anderen Projekte haben im Datenmodell keine URL; `projects.domain` ist angelegt, wird aber nie gesetzt.
- Die Vorschau aus ADR 0036 ist gebaut, aber nicht eingeschaltet. Sie verlangt eine Wrangler-Datei im Wurzelverzeichnis und kennt weder Umgebungen noch Abbau. Für Worker mit Durable Objects gab es keine Versions-URL.
- Kein Projekt meldet Deployments an die Plattform. `api-deploy.yml` und `office-deploy.yml` setzen dieselben GitHub-Umgebungen (`api-dev`, `api-production`), API und Office sind darin nicht zu unterscheiden.
- Cloudflare bietet seit September 2026 **Worker Previews**: je Branch oder PR eine eigene Vorschau unter demselben Worker, mit eigener Konfiguration und URL, eigenen Durable-Object-Namensräumen, auf `workers.dev` oder einer eigenen Domain, per Access schützbar. `wrangler preview` läuft in jeder CI. Der Workers-Paid-Plan erlaubt 500 Worker je Konto und 500 Vorschauen je Worker.

## Entscheidung

1. **Drei Begriffe im Modell:**
   - **App:** ein auslieferbarer Teil eines Projekts. Ein Repository kann mehrere haben (hier: `site`, `portal`, `office`, `api`). Jede App hat eine **Art** (`web`, `api`, `static`, `mobile`, `cli`, `library`, `worker`) und ein **Ziel** (`cloudflare-workers`, `vercel`, `expo`, `github-release`, `npm`, `none`).
   - **Umgebung:** App × Stufe. Die Stufen sind `production`, `dev` und `preview` (je PR `pr-<n>`). Jede Umgebung hat genau eine URL, oder für Apps ohne Web-Oberfläche einen Link mit gleicher Rolle (Release-Seite, Expo-Update mit QR-Code).
   - **Deployment:** ein Stand (SHA) in einer Umgebung, mit Zustand, URL, Zeit und Auslöser. Es wird den Tickets zugeordnet (R8 aus ADR 0062).
2. **Die Wahrheit hat drei Orte, je Aufgabe einen:**
   - *Gewollt* steht im Repository: eine Datei `.github/platform.json` nennt Apps, Pfade, Arten, Ziele und Produktionsdomains. Sie wird wie `PRODUCT.md` über `push` gespiegelt.
   - *Geschehen* meldet GitHub: jedes Deployment ist ein GitHub-Deployment mit `environment_url`. Die Plattform liest `deployment` und `deployment_status`.
   - *Angezeigt* wird aus D1: `project_apps`, `environments` und `deployments` sind ein Spiegel. Die Plattform deployt nicht selbst.
3. **Beobachten vor Betreiben.** Drei Stufen, jede für sich nützlich:
   - *Beobachten:* Jedes Repository, dessen CI oder Hoster GitHub-Deployments schreibt (GitHub Actions mit `environment:`, Vercel, Workers Builds), erscheint mit seinen URLs im Office, ohne Einrichtung.
   - *Betreiben:* Ein wiederverwendbarer Workflow aus diesem Repository (`project-deploy.yml`, `workflow_call`, per Tag gepinnt) baut, prüft, deployt, testet und meldet je App und Stufe.
   - *Einrichten:* Der DevOps-Agent schlägt per Pull Request im Projekt die Datei `.github/platform.json`, den Aufruf-Workflow und den `previews`-Block der Wrangler-Datei vor. Er braucht dafür nur die Rechte, die er heute hat.
4. **Ziele sind Adapter hinter einem Vertrag** (`hosting/targets/`): URL-Schema je Stufe, Fähigkeiten (Vorschau, Abbau, Schutz), Schritte im Workflow, Lesen der gemeldeten Deployments. Neue Projektarten bekommen einen Adapter und keinen Umbau. Der Kern bleibt frei von Cloudflare (ADR 0040).
5. **Cloudflare Workers ist das erste betriebene Ziel:**
   - Produktion und `dev` sind getrennte Worker (`<key>-<app>`, `<key>-<app>-dev`, über Wrangler-Umgebungen).
   - Vorschauen sind **Worker Previews** des dev-Workers (`wrangler preview --name pr-<n>`). Sie werden beim Schließen des PR abgebaut, spätestens nach 14 Tagen ohne Deployment.
   - Durable Objects sind je Vorschau automatisch getrennt; KV, D1 und R2 zeigen für Vorschauen auf eigene Vorschau-Ressourcen, nie auf Produktion.
   - Workers for Platforms erst bei fremdem oder generiertem Code in großer Zahl (Projektfabrik) oder ab etwa 300 Workern; der Adapter-Vertrag lässt das zu.
6. **Schutz:**
   - `dev` und alle Vorschauen liegen hinter **Cloudflare Access** (eine Regel für alle Vorschauen des Kontos, eine Hostname-Regel für die dev-Domain). Smoke-Tests und Agenten melden sich mit Service-Tokens an.
   - Produktion ist öffentlich, mit den Sicherheitsköpfen des Projekts.
   - Nicht-produktive Umgebungen liegen nicht unter einer Produktionsdomain, damit keine Cookies geteilt werden (UV1). Sie laufen auf Cloudflares `workers.dev`: Die Domain steht auf der Public Suffix List, jeder Worker-Hostname ist damit eine eigene Site, ohne Kauf und ohne eigene Zone.
7. **DevSecOps ist Teil des Workflows, nicht des Projekts:**
   - Aktionen per SHA gepinnt, `permissions:` minimal, Secrets über OIDC aus Infisical, keine langlebigen Tokens im Repository.
   - Vor jedem Deployment: Secret-Scan, Abhängigkeits-Scan, statische Analyse nach UV5, die Tests des Projekts.
   - Nach jedem Deployment: Smoke-Test gegen die URL.
   - Produktion nur vom Integrationsbranch `main`. Der Merge per PR ist die Freigabe des Owners (AGENTS.md); Agenten lösen nie ein Produktions-Deployment aus.
   - Jedes Deployment ist in GitHub und im Spiegel nachvollziehbar: wer, was, wohin, mit welchem Ergebnis.
8. **Konten nach ADR 0023:** Dev und Vorschau aller Projekte laufen im Plattformkonto (Workers Paid). Produktion bleibt im Konto und in der Zone des jeweiligen Produkts (UV2). Der Token für ein Konto kommt aus dem Infisical-Projekt des Produkts und gilt nur für dieses.
9. **Office:**
   - Am Projekt zeigt der Block *Umgebungen* eine Tafel App × Stufe: Link, Zustand, SHA, Alter, Tickets.
   - Im Projektdialog der Welt zeigt die Karte Chips für Produktion, Dev und die Zahl der offenen Vorschauen.
   - Am Ticket erscheint „dev ✓ seit …, Produktion –“ (R8).
   - Links öffnen in einem neuen Tab, ohne iframe; Access meldet einmal an.

## Begründung

- **GitHub-Deployments als gemeinsames Protokoll:**
  - Vercel, Workers Builds und GitHub Actions schreiben sie schon.
  - Der Git-Spiegel aus ADR 0062 braucht sie ohnehin (N7).
  - Die Plattform muss keinen Hoster abfragen und keine Hoster-Zugänge halten, um URLs anzuzeigen.
- **Wiederverwendbarer Workflow statt Workers Builds:**
  - Ein Ort für alle Ziele: Vercel, Expo und npm gehören nicht zu Cloudflare.
  - Sicherheitsprüfungen und Secrets stehen am selben Ort.
  - Keine Cloudflare-GitHub-App je Konto, und der Begründung aus ADR 0036 („Einrichtung je Projekt im Dashboard“) bleibt sie treu.
  - Workers Builds bleibt als Ziel-Adapter für Projekte möglich, die nur auf Cloudflare laufen.
- **Worker Previews statt `versions upload`:**
  - Vorschauen sind voneinander und von Produktion getrennt, Durable Objects eingeschlossen.
  - Sie haben eine feste URL je PR und eigene Variablen und Secrets.
  - Version URLs benutzen dagegen die Ressourcen der Produktion, und Worker mit Durable Objects bekommen keine.
- **Gewollt im Repository:** Was ein Projekt ausliefert, gehört zum Code, wird im PR geprüft und gilt in jedem Branch. Eine Einstellung nur im Office wäre eine zweite Wahrheit.

## Folgen

- Neue Tabellen `project_apps`, `environments`, `deployments` (mandantengebunden, im Datenkatalog). `previews` geht in `environments` auf und wird nach E8 entfernt.
- Die GitHub App bekommt `deployments: read` und die Ereignisse `deployment` und `deployment_status`. Der Owner bestätigt das einmal auf GitHub (ADR 0046).
- `office-deploy.yml` meldet unter `office-dev` und `office-production`, `api-deploy.yml` bleibt bei `api-dev` und `api-production`. Konvention: `<app>-<stufe>`, bei nur einer App die Stufe allein.
- `preview_deploy` aus der Workstation wird nach E8 durch einen Start des Workflows ersetzt (`workflow_dispatch`); die Gateways der Workstation verlieren den Vorschau-Weg.
- Access-Regeln und Service-Tokens richtet der Owner einmal im Plattformkonto ein (E5). Lokal entsteht in Cloudflare nichts.
- Kosten:
  - Workers Paid ist gebucht.
  - Access ist bis 50 Personen frei.
  - `workers.dev` kostet nichts; es wird keine Domain gekauft.

## Entschieden am 03.12.2026

Der Owner hat die Empfehlungen zu UV1 bis UV8 angenommen (Plan, Abschnitt 10):
- **UV1:** ~~Eine eigene Zone nur für Dev und Vorschau.~~ Geändert, siehe unten.
- **UV2:** Dev und Vorschau laufen im Plattformkonto, Produktion im Konto des Produkts.
- **UV3:** Die Pipeline ist der wiederverwendbare GitHub-Workflow.
- **UV4:** Access meldet über GitHub an, mit Einmal-PIN als Rückfall; Maschinen nutzen Service-Tokens.
- **UV5:** Semgrep CE, gitleaks und osv-scanner; CodeQL nur für öffentliche Repositories.
- **UV6:** Die Manifest-Datei ist `.github/platform.json`.
- **UV7:** Vorschauen gibt es je PR.
- **UV8:** Je App gibt es eine gemeinsame Vorschau-Datenbank; Projekte mit Postgres bekommen einen Neon-Branch je PR.

## Geändert am 03.12.2026: UV1 ohne eigene Zone

Der Owner will keine Domain kaufen; die Umgebungen laufen auf den Adressen, die Cloudflare selbst vergibt.

| Stufe | Adresse | Beispiel |
| --- | --- | --- |
| Produktion | Domain des Produkts aus dem Manifest; ohne eine die `workers.dev`-Adresse des Produktions-Workers | `viralsync.io` |
| Dev | `workers.dev`-Adresse des dev-Workers `<key>-<app>-dev` | `vrl-web-dev.<konto>.workers.dev` |
| Vorschau | Worker Preview des dev-Workers | `pr-12-vrl-web-dev.<konto>.workers.dev` |

- Dev und Produktion sind getrennte Worker; eine Verwechslung der Adressen ist ausgeschlossen.
- `workers.dev` steht auf der Public Suffix List: Kein Cookie einer Umgebung erreicht eine andere oder die Produktion.
- Access schützt `workers.dev` und alle Vorschauen des Kontos mit einem Klick je Worker; die Vorschauen teilen eine Regel des Kontos.
- Für diese Plattform bleiben `api-dev.` und `office-dev.uguroezdamar.com`, weil die Zone schon dem Plattformkonto gehört.
- Das Manifest-Feld `dev.host` (Name in der Dev-Zone) entfällt.

## Ergänzt am 07.12.2026: der Zustand zählt, Variablen aus dem Tresor (Strukturplan S7)

Entschieden in [ADR 0072](0072-project-factory-and-state-after-deployment.md):

- **Ein gescheitertes Dev-Deployment hat eine Folge.** Bisher war die Umgebung nur ein Spiegel. Jetzt öffnet der Zustand `failed` auf Dev eine Störung je App mit einem Reparatur-Ticket, und das Projekt mergt nichts anderes, bis Dev wieder läuft (SD8 des Strukturplans). Vorschauen und Produktion lösen nichts aus.
- **`project-deploy.yml` ab `env-v2`** nimmt die Eingabe `vault` und holt die Variablen der Stufe per OIDC aus dem Tresor der Plattform. Aufrufer gewähren dafür `id-token: write`. Ohne `vault` bleibt es bei den Secrets des Repositories; `env-v1` ist unverändert.
- **E6 für neue Projekte** übernimmt die Projektfabrik: Manifest, Aufruf und Wrangler-Datei kommen mit den Startdateien auf `dev`. Für bestehende Repositories bleibt E6 offen, ebenso E5 (Access).
