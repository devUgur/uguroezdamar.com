# Architektur

## Architekturabsicht

Das Repository ist ein pnpm-/Turborepo-Monorepo. Die gemeinsamen Pakete werden als TypeScript-Quellcode konsumiert und von den Apps kompiliert; sie haben keinen eigenen Build ([ADR 0017](decisions/0017-source-first-workspace-packages.md)). Der derzeitige lokale Quellbaum enthält zwei Next.js-Anwendungen (`apps/site`, `apps/portal`), das Agenten-Backend `apps/api` als Cloudflare Worker für den Portal-Chat ([ADR 0024](decisions/0024-agent-platform-on-cloudflare.md)), drei gemeinsam genutzte Pakete (`packages/core`, `packages/server`, `packages/ui`), Tests, Tooling und GitHub Actions. Die bevorzugte Weiterentwicklung ist ein modularer Monolith mit wenigen klaren Grenzen. Es gibt keinen Grund, allein wegen des Audits neue Services oder Pakete einzuführen.

```text
Besucher ──> apps/site ───────────────> @ugur/server ──> PostgreSQL (Neon)
                 │                           ▲
                 ├──> Git/MDX Blog           │
                 └──> @ugur/ui, @ugur/core   │
Admin ─────> apps/portal ────────────────────┘
                    └──> @ugur/ui, @ugur/core

CI: Guards → Lint → Typecheck → Tests → Build → Deploy (nach Freigabe)
```

Die öffentliche Site und das Admin-Portal benötigen eine serverfähige Next.js-Laufzeit. Projekte, Profil und Werdegang sind Dateien im Repository ([ADR 0019](decisions/0019-content-from-git.md)), Blogartikel versionierte MDX-Dateien; die Inhaltsseiten werden beim Build erzeugt. PostgreSQL auf Neon ([ADR 0016](decisions/0016-postgres-neon-infisical-cli.md)) hält Kontaktanfragen, Rate-Limit, Admin-Konten und Sessions. Infisical-Zugriffe folgen einer getrennten Identität pro Produkt; dieses Repository bindet das lokale Profil `uguroezdamar` ([ADR 0022](decisions/0022-infisical-identity-isolation.md)). Ein vorgeschlagener interner GitHub-Importkatalog ergänzt diese Nutzung, ohne die öffentlichen Inhalte in die Datenbank zu verlagern ([ADR 0021](decisions/0021-github-project-catalog.md)). Hosting ist Vercel ([ADR 0020](decisions/0020-vercel-hosting.md)); bis zur Umstellung liefert Render noch den alten Stand aus.

Das Agentenportal und sein Cloudflare-Backend sind in [ADR 0024](decisions/0024-agent-platform-on-cloudflare.md) festgelegt; der GitHub-Zugang der Agenten (GitHub App statt Token) steht in [ADR 0031](decisions/0031-github-app-access.md), der Weg zu Mandanten und One-Click-Verbindung als Entwurf in [ADR 0032](decisions/0032-multi-tenant-github-connect.md), Modellanbieter, Schlüssel je Mandant und Sprints je Projekt in [ADR 0033](decisions/0033-model-providers-and-tenant-keys.md), isolierte Workstations der Agenten und Previews je Repository in [ADR 0036](decisions/0036-isolated-workstations-and-previews.md), Gedächtnis und Wissensindex der Agenten in [ADR 0037](decisions/0037-agent-memory-and-knowledge.md), das Office als eigene Vollbild-App, der Gesprächsbereich Firma oder Projekt und der kostenlose Prüfweg über die CI in [ADR 0038](decisions/0038-office-app-and-conversation-scope.md), das Office als eigene Next.js-App auf Cloudflare Workers mit Anmeldung über das Portal in [ADR 0039](decisions/0039-office-as-own-app-on-workers.md). Der Weg zur Plattform mit austauschbarer Infrastruktur, Policy-Engine und Selbsthosting steht in [ADR 0040](decisions/0040-platform-core-and-providers.md), angenommen am 06.12.2026 mit den Ergänzungen aus [ADR 0070](decisions/0070-one-platform-three-products.md), dateibezogen in der [Plattform-Migration](platform-migration.md). Die Browser teilen den Agentenstatus und die Bürobewegung über das persistente Office-Durable-Object ([ADR 0025](decisions/0025-synchronisierte-agentenpraesenz.md)); Kameras bleiben lokale Ansichtspräferenzen. Aufgaben und ihre Live-Ereignisse liegen im API-Control-Plane ([ADR 0026](decisions/0026-agent-work-management.md)); Organisationskatalog und Rollen-/Instanzgrenze stehen in [ADR 0027](decisions/0027-agent-organization-catalog.md), die getrennte QA-Ausführung und menschliche Abnahme in [ADR 0028](decisions/0028-independent-agent-qa.md), die Owner-Verwaltung in [ADR 0030](decisions/0030-owner-geschuetzte-organisationsverwaltung.md). Weitere Organisations- und Delivery-Funktionen folgen der [Office-Brain-Roadmap](office-brain/roadmap.md).

Die Klassifizierung je Ticket steht in [ADR 0043](decisions/0043-task-intelligence-and-deterministic-model-routing.md): Typ, Komplexität, Risiko und Modellklasse T0 bis T4 entstehen mit dem Ticket, und die Laufzeit wählt danach das Rollen-Alias und den Denkaufwand. Ausführungsort, Review-Stufe und Kostenlimit werden gespeichert, aber noch nicht ausgewertet. Wie Abo und API zusammenarbeiten, mit einem Verteiler für alle Schritte und gemessenem Kontingent der Abos, steht in [ADR 0061](decisions/0061-one-router-for-subscription-and-api.md).

Die Agenten-Runtime wird nach [ADR 0045](decisions/0045-agent-runtime-independent-of-durable-objects.md) von Durable Objects gelöst. Der Zustand der Gespräche zieht in gemeinsame SQL-Tabellen, Fortsetzungen werden Aufträge mit Lease, und ein Node-Host kommt als zweite Runtime dazu. Die Phasen R1 bis R5 stehen in der [Plattform-Migration](platform-migration.md#p4-neu-zweite-runtime).

Projektkürzel, Ticketnummern und die Nachverfolgung von Commits, Pull Requests, CI und Deployments je Ticket stehen in [ADR 0062](decisions/0062-project-keys-and-git-traceability.md), umgesetzt nach dem Plan [Nachverfolgbarkeit](../product/traceability-plan.md). Git-Daten sind ein Spiegel in D1, Statusübergänge laufen durch eine Funktion, und ein Merge mit grüner CI schließt ein Ticket.

Umgebungen und URLs je Projekt (App × Stufe, gespiegelt aus GitHub-Deployments, deployt durch einen wiederverwendbaren Workflow, Dev und Vorschau hinter Access) legt [ADR 0063](decisions/0063-environments-and-urls-per-project.md) fest (angenommen 03.12.2026), umgesetzt nach dem Plan [Umgebungen je Projekt](../product/environments-plan.md).

Wie die Cloud ein Modell wählt (Modi Fest, Auto und Auto-Free, lernende Zuverlässigkeit je Modell, NVIDIA nur mit Schlüssel), legt [ADR 0066](decisions/0066-automatic-and-free-model-routing.md) fest (angenommen 04.12.2026, gebaut).

Dass die Plattform den nächsten Schritt je Projekt selbst geht (Ziel, Entwurf, Plan und Rückblick freigeben, Rückfragen nach einer Frist mit dem Vorschlag beantworten, Sprints starten, nächstes Vorhaben aus `PRODUCT.md`), legt [ADR 0067](decisions/0067-autopilot.md) fest (angenommen und gebaut 04.12.2026). Merge, Release und CI bleiben bei der Autonomie und beim Owner.

Wie Skills per URL installiert werden (skills.sh, GitHub oder `npx skills add`; eingefroren auf einen Commit, ohne Modell geprüft, je Agent und Projekt, nie automatisch aktualisiert), legt [ADR 0068](decisions/0068-installed-skills.md) fest (angenommen 04.12.2026; O7a gebaut, O7b bis O7e offen).

Dass aus Office und Agenten-API eine universelle Agentenplattform mit drei Produkten wird (Agent Infrastructure als späteres Open Source, Agent Office als Steuerung, Anwendungen wie Video Studio), mit fünf Schichten, Fähigkeiten statt Anbietern und der Reihenfolge „erst Laufzeit, die von selbst arbeitet“, legt [ADR 0070](decisions/0070-one-platform-three-products.md) fest (angenommen 06.12.2026), nach dem [Masterplan Agentenplattform](../product/platform-masterplan.md).

Woran die Dinge der Plattform hängen und wo man sie einstellt (vier Ebenen Konto, Projekt, App, Umgebung; Plugin, Verbindung und Bindung statt fünf getrennter Speicher; eine Besetzung je Projekt; eine Betriebsart statt Autopilot und Autonomie; eine Projektakte), schlägt [ADR 0071](decisions/0071-account-project-app-connection.md) vor (06.12.2026, noch nicht angenommen), umgesetzt nach dem [Strukturplan](../product/structure-plan.md).

Wie ein neues Projekt aus dem Office entsteht und wieder verschwindet (Plan, eine Freigabe für genau diesen Plan, wiederholbare Schritte, Inventar vor dem Anlegen, Abbau nur aus dem Inventar), wie der Ablauf eines Projekts seine Variablen per GitHub-OIDC aus dem Tresor holt und was auf ein gescheitertes Dev-Deployment folgt (eine Störung, ein Reparatur-Ticket, kein weiterer Merge), legt [ADR 0072](decisions/0072-project-factory-and-state-after-deployment.md) fest (gebaut 07.12.2026, Strukturplan S7).

Dass der Assistent im Gespräch mit dem Owner unter einer Vollmacht selbst handelt (der Auftrag ist die Freigabe; Projekte und Repositories verwalten, Betriebsart setzen, Freigaben des Teams entscheiden; nie für andere Rollen, Tickets oder den Autopiloten), legt [ADR 0073](decisions/0073-owner-mandate-for-the-assistant.md) fest (gebaut 12.12.2026).

Dass ein Projekt die Einheit ist und seine Repositories es im Manifest nennen (`project`), und wie ein Projekt seine Betriebsart erklärt (Umgebungsprofil `environment`: Tresor, Konten, Auslieferung; `platform` oder `own`), legt [ADR 0074](decisions/0074-environment-profile-per-project.md) fest (gebaut bis U3 am 14.12.2026; geprüft wird mit `pnpm ugur env check`).

Dass der Tresor täglich in den Blob-Speicher gesichert wird, versiegelt für einen Schlüssel, dessen private Hälfte nur der Owner hat, und wie daraus wiederhergestellt wird, legt [ADR 0075](decisions/0075-vault-backups.md) fest (gebaut am 14.12.2026, auf Dev ausgeliefert; bedient wird es mit `pnpm ugur vars backup`).

Dass sich der Schlüssel, mit dem die Plattform alle abgelegten Zugänge versiegelt, wechseln lässt (zwei Schlüssel während des Wechsels, neu versiegeln je Teil, vier Schritte), legt [ADR 0076](decisions/0076-key-store-rotation.md) fest (gebaut am 14.12.2026, auf Dev ausgeliefert; bedient wird es mit `pnpm ugur api keys`).

Dass der Tresor die Variablen einer Stufe an das Vercel-Projekt einer App weitergibt, nur entfernt, was er selbst dort gesetzt hat, und das auf Wunsch von selbst tut, legt [ADR 0077](decisions/0077-variables-to-hosters.md) fest (gebaut am 14.12.2026, auf Dev ausgeliefert und noch nicht gegen das echte Vercel gelaufen; bedient wird es mit `pnpm ugur vars sync`).

Dass ein Repository außerhalb der Plattform seine Variablen mit einer kopierten Datei ohne Abhängigkeiten und einem Lese-Token liest, die Werte nur im gestarteten Prozess existieren und das Token aus der Umgebung oder der eigenen Token-Datei des Benutzers kommt, legt [ADR 0078](decisions/0078-vault-client-for-other-repositories.md) fest (gebaut am 14.12.2026, auf Dev ausgeliefert und noch in keinem anderen Repository im Einsatz).

Dass ein Projekt im Umgebungsprofil erklärt, welche seiner GitHub-Umgebungen zu welcher Stufe des Tresors gehört und welche eigene Workflow-Datei lesen darf, während Produktion immer nur der Standard-Branch liest, legt [ADR 0079](decisions/0079-vault-stage-from-environment-profile.md) fest (gebaut am 15.12.2026, auf Dev ausgeliefert und noch von keinem echten Lauf benutzt).

Dass ein Lese-Token als Maschinen-Zugang seinen Zweck nennt, auf einzelne Namen beschränkt sein kann und mit einem Übergang erneuert wird, legt [ADR 0080](decisions/0080-machine-access-to-the-vault.md) fest (gebaut am 15.12.2026, auf Dev ausgeliefert; im Office noch ohne Bedienung dafür).

Dass ein Ablauf von selbst starten kann (rote CI, Uhr), dann nur liest und mit einem Bericht endet, aus dem die Plattform Tickets anlegt, legt [ADR 0081](decisions/0081-self-starting-flows.md) fest (gebaut am 16.12.2026).

Wie lange Protokolle bleiben und dass kein Zugang in ein Modell, ein Protokoll oder einen Commit der Cloud-Agenten gerät, legt [ADR 0082](decisions/0082-log-retention-and-redaction.md) fest (gebaut am 16.12.2026).

Dass Auto-Free mit bezahltem Ersatz nach drei ausgefallenen kostenlosen Modellen ein bezahltes nimmt („billig zuerst“, innerhalb der Budgets) und neue Projekte in der Betriebsart „Begleitet“ starten, legt [ADR 0083](decisions/0083-cheap-first-and-guided-start.md) fest (gebaut am 16.12.2026).

Wie die Wissenssuche gemessen und auf Stufe 3 gebracht wird (Abrufsammlung mit Recall@8 und MRR ohne Modell, dann Reranker, Kontext je Abschnitt, Code-Graph; kein Vertex, keine Graphdatenbank), legt [ADR 0069](decisions/0069-knowledge-system-stage-3.md) fest (angenommen 04.12.2026; W1 gebaut), nach dem Plan [Wissenssystem](../product/knowledge-plan.md).

Ein Projekt besitzt mehrere Repositories ([ADR 0064](decisions/0064-a-project-owns-repositories.md), ersetzt ADR 0034); seine Umgebungsvariablen liegen verschlüsselt im Tresor der Agenten-API ([ADR 0065](decisions/0065-project-variables-vault.md)). Umgesetzt nach dem Plan [Projekte, Repositories und Variablen](../product/projects-plan.md).

Wie die Agenten heute arbeiten (Rollen, Abläufe, Branches, Rechte, Rechner, Räume), steht zusammengefasst in [So arbeiten die Agenten](agents-operating-model.md).

Dass die Agenten sprechen, steht als Vorschlag in [ADR 0060](decisions/0060-agents-speak.md), mit Entwurf in [Stimme der Agenten](agent-voice.md). Gesprochen wird auf dem Server hinter einem `SpeechPort` mit austauschbaren Anbietern, abgespielt im Office über einen eigenen Sprachkanal, und nur, solange jemand zuhört.

Lokale Ausführungs-Nodes stehen in [ADR 0042](decisions/0042-hybrid-execution-nodes.md): Kopplung mit Einmal-Code, eigener Ed25519-Schlüssel, ausgehende WebSocket-Verbindung mit Challenge, Widerruf. Ausführen dürfen sie erst nach der Sandbox-Abnahme (Schritt L1 im [Plan für den lokalen Entwickler](../product/local-developer-plan.md)). Die Cloud-Workstation aus ADR 0036 bleibt ein eigener Adapter.

Die Welt des Office ist seit [ADR 0047](decisions/0047-office-world-of-hex-rooms-and-browser-simulation.md) eine Wabe aus Räumen mit einer Simulation im Browser. Der Server führt nur noch, wer arbeitet, wartet oder gescheitert ist; Plätze, Wege und Pausen gehören `apps/office`.

Der GitHub-Zugang ist seit [ADR 0046](decisions/0046-one-github-app-from-a-manifest.md) eine einzige GitHub App, die das Portal per Manifest mit einem Klick anlegt. Ihre Zugangsdaten liegen verschlüsselt in der Datenbank; die Installation meldet den Benutzer zugleich für GitHub Projects an. Persönlicher Token und eigene OAuth App entfallen.

Portfolio-Produkte sind seit [ADR 0034](decisions/0034-portfolio-projects-and-repository-access.md) von Repository-Freigaben getrennt. `/portfolio` gruppiert mehrere bereits registrierte Repositories, ohne Agentenrechte zu verändern; `/projects` bleibt die Repository-Verwaltung.

## Verantwortlichkeiten

| Bereich | Verantwortung | Darf nicht übernehmen |
| --- | --- | --- |
| `apps/site` | öffentliche Routen, Präsentation, SEO und Interaktionen | Admin-Berechtigungen oder direkte Datenbankdetails in UI-Komponenten |
| `apps/portal` | geschützte Redaktionsoberfläche und HTTP-Grenzen | Autorisierung nur im Client durchsetzen |
| `packages/server` | server-only Use Cases, Validierung an Servergrenzen und Datenzugriff | Next.js Request-/Response-Typen als Domänenvertrag erzwingen |
| `packages/core` | frameworkunabhängige, tatsächlich geteilte Hilfsfunktionen | App-spezifische Geschäftsregeln sammeln |
| `packages/ui` | wiederverwendbare visuelle Komponenten | Server-/Datenbank-Paket oder Admin-Session importieren |
| `tooling/guards` | mechanisch prüfbare Import- und Architekturgrenzen | Laufzeitverhalten der Apps ersetzen |
| `tests` | Integrations- und Regressionstests für geteilte Abläufe | Produktionsgeheimnisse oder reale personenbezogene Daten verwenden |

`packages/contracts` ist derzeit nicht vorhanden. Ein separates Contracts-Paket wird erst eingeführt, wenn tatsächlich app-übergreifende öffentliche Schemas/Typen dupliziert oder unübersichtlich werden. Zod-Schemas sollen einen klaren Eigentümer haben und nicht parallel kopiert werden.

## Abhängigkeitsregeln

1. Abhängigkeiten zeigen von Apps auf gemeinsame Pakete, nicht von gemeinsamen Paketen auf Apps.
2. Präsentationskomponenten sprechen Anwendungsfunktionen/Queries an; sie greifen nicht direkt auf Datenbankverbindungen zu.
3. `packages/ui` bleibt frei von `@ugur/server`, DB-Zugriff und Admin-Cookies. Serverabhängige Layoutentscheidungen liegen in der jeweiligen App.
4. `packages/server` bleibt server-only und frameworkarm; Next.js-spezifische Cache- oder Revalidierungsmechanik liegt an einem Adapter der App-Grenze.
5. Features besitzen ihre UI, Queries und Use-Case-Anbindung. Gemeinsame Abstraktionen entstehen aus tatsächlicher Wiederverwendung.
6. Gemeinsame Pakete exportieren nur Dateien aus `src`, haben kein `build`-/`dev`-Skript und importieren keinen App-Code. `@/…` ist in jeder App ein Alias auf die eigene Wurzel.
7. Guards codifizieren Regeln, die stabil und automatisiert prüfbar sind. Ausnahmen erhalten Begründung und Ablaufdatum.

## Laufzeit- und Inhaltsentscheidung

Die frühere Static-Export-Konfiguration wurde durch die in ADR 0013 beschlossene serverseitige Auslieferung ersetzt. Die Alternativen bleiben als Entscheidungsverlauf dokumentiert.

| Option | Geeignet, wenn | Konsequenzen |
| --- | --- | --- |
| Git/MDX als Quelle und statischer Export (abgelehnt) | Inhalte werden selten geändert und PR/Build ist der gewünschte Freigabeweg | CMS-Projekt-Publishing aus der Public Site entfernen oder klar auf statische Build-Eingaben abbilden; Kontakt an externen/serverfähigen Dienst anbinden |
| CMS-Datenbank mit serverfähiger Site (gewählt) | Inhalte müssen im Portal direkt bearbeitet und gezielt veröffentlicht werden | Hosting mit Server-Runtime; Cache-/Revalidation-, Backup-, Preview- und Zugriffsmodell festlegen |

ADR 0013 hatte die CMS-Variante gewählt. [ADR 0019](decisions/0019-content-from-git.md) ersetzt das Inhaltsmodell: Git/MDX ist die Quelle für Projekte, Profil und Werdegang, die Site behält ihre Server-Laufzeit für den Kontakt-Endpunkt. Details stehen in [`../product/content-and-portfolio.md`](../product/content-and-portfolio.md).

## Datenfluss und Fehlverhalten

- Eingaben werden am HTTP-/Import-/Datenbankrand validiert; interne Typen bleiben daraus abgeleitet.
- Öffentliche Queries geben ausschließlich veröffentlichte und freigegebene Inhalte zurück.
- Datenbankausfälle dürfen keine privaten, unveröffentlichten oder veralteten Demo-Inhalte als Erfolg tarnen. Fallback-Verhalten ist explizit und beobachtbar.
- Fehler werden mit Korrelationsinformationen protokolliert, ohne Secrets, Passwörter oder unnötige personenbezogene Inhalte.
- Publish und Cache-/Build-Invalidierung bilden einen nachvollziehbaren, wiederholbaren Ablauf mit Fehlerzustand.

## Architekturentscheidungen

Für wesentliche Entscheidungen ADRs im Ordner `docs/architecture/decisions/` anlegen. Minimales Format:

```markdown
# ADR-NNNN: Kurzer Entscheidungstitel

- Status: proposed | accepted | rejected | superseded
- Datum: YYYY-MM-DD
- Beteiligte: Rolle/Team

## Kontext
## Entscheidung
## Alternativen
## Konsequenzen
## Verifikation und Rückprüfung
```

Die Content-/Laufzeitentscheidung liegt in ADR 0013. Weitere ADRs halten neue, langfristig wirksame Entscheidungen fest; sie ersetzen weder Migration noch Release-Verifikation.
