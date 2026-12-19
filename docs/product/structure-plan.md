# Strukturplan: Konto, Projekt, App, Umgebung und Verbindungen

- **Stand:** 06.12.2026, geprüft gegen den Code auf `dev` (`2e14354`, nach dem Zusammenführen der Zweige `fd2518e`); Nachprüfung gegen die Ausgangstexte am selben Tag nach S3 (`6fa6810`), Abschnitt 2.6; S5 am selben Tag gebaut, S6 am 07.12.2026, S7 am 07.12.2026 gebaut (der erste echte Lauf steht aus)
- **Zweck:** Die Plattform so ordnen, dass ein neues Projekt mit eigener App, eigenen Umgebungen, eigenen Variablen und eigenem Team aus dem Office entsteht und von selbst arbeitet. Dieser Plan sagt, was dafür fehlt, in welcher Reihenfolge es gebaut wird und woran jeder Schritt gemessen wird.
- **Besitzer:** Owner (Ugur). Gepflegt bei jedem abgeschlossenen Schritt.
- **Entscheidung:** [ADR 0071](../architecture/decisions/0071-account-project-app-connection.md)
- **Vorrang:** Teilplan des [Masterplans Agentenplattform](platform-masterplan.md), dort **Phase S**. Bei Widerspruch gilt der Masterplan. Dieser Plan ersetzt keinen Teilplan; Abschnitt 6 sagt, welche ihrer Schritte er vorzieht.
- **Namen:** Die Schritte S0 bis S10 gehören zu diesem Plan. Die Schritte S1 bis S5 des [Masterplans Office](office-master-plan.md) sind andere; wo sie gemeint sind, steht der Plan dabei.
- **Anlass:** Auftrag des Owners vom 06.12.2026 und drei Texte aus einem externen Gespräch (`docs/recommendation.md`, `recommendation2.md`, `recommendation3.md`, `docs/prompt.md`; Rohtexte, nicht eingecheckt). Zwei davon hat die [Gegenprüfung vom selben Tag](../architecture/external-audit-check-2026-12-06.md) schon bewertet; Abschnitt 7 ordnet den dritten ein, `docs/recommendation.md`.

## 1. Kurz

Die Bausteine sind da, aber sie hängen an fünf verschiedenen Stellen und haben keinen gemeinsamen Ort in der Oberfläche. Der Plan führt **vier Ebenen** ein (Konto, Projekt, App, Umgebung), **einen Begriff für alles Angeschlossene** (Verbindung), **eine Seite je Projekt** (Projektakte) und **einen Schalter je Projekt** (Betriebsart). Danach kann die Projektfabrik eine neue App ohne Handarbeit anlegen, und zwei Apps wie Video Studio und ViralSync arbeiten über eine Verbindung zusammen statt über Sonderwege.

Reihenfolge: zuerst die zwei Stellen, an denen die Pipeline heute bei jedem Ticket anhält (S1, S2), dann die Projektakte (S3), dann Tresor und Verbindungen (S5, S6), dann die Projektfabrik (S7).

## 2. Befunde

Alle Befunde sind am 06.12.2026 im Code gelesen. Zahlen von `api-dev` stehen im Masterplan, Abschnitt 3.

### 2.1 Daten: was wohin gehört

| Thema | Heute | Beleg | Folge |
| --- | --- | --- | --- |
| Projekt → App → Umgebung → Deployment | gebaut, aber nur als Spiegel aus GitHub; nichts davon ist einstellbar | `migrations/0071` (`project_apps`, `environments`, `deployments`), `environments/manifest.ts` | Adressen sieht man, anlegen kann man sie nicht |
| Variablen und Secrets je Projekt | nicht gebaut, nur entschieden. **Seit S5:** Tresor gebaut, mit Office, CLI und Lese-Tokens | ADR 0065: „nichts gebaut“; keine Tabelle, keine Route | Eine neue App bekommt ihre Werte heute nur von Hand in GitHub |
| Mitarbeiter | `agents` ist eine globale Liste ohne Projektbezug; projektbezogen sind nur `agent_policies`, `skill_installs` und `projects.coder` | `migrations/0001`, `0042`, `0076` | Ein Projekt hat kein eigenes Team; jede Rolle ist genau einmal besetzt |
| Angeschlossene Anbieter | fünf getrennte Speicher ohne gemeinsamen Begriff: Modell-Schlüssel (`provider_credentials`), MCP-Server (`tool_servers`), GitHub (`github_app`, `tenant_installations`), Abos der Coding-CLIs (nur als Name im Heartbeat des Rechners, `capabilities.accounts`), Cloudflare-Plan (per CLI abgeglichen). **Seit S6:** Die Speicher bleiben, je einer hat ein Plugin, und eine Seite zeigt alle Verbindungen mit Zustand und den Projekten, die sie benutzen | `models/credentials.ts`, `mcp/servers.ts`, `github/app-store.ts`, `nodes/port.ts`, `pnpm ugur cf sync` | Keine Seite beantwortet „was ist angeschlossen, wem gehört es, welches Projekt benutzt es“ |
| Installierte Skills | Import, Prüfung und Bündel gebaut; zur Laufzeit liest sie niemand | `skills/catalog.ts` liest nur `SKILL_FILES`; `readBundle` nur in `skills/routes.ts` | Ein Skill kann im Office installiert sein, ohne dass ein Agent ihn je sieht |
| Doppelte Wahrheiten | `projects.repo` neben `project_repositories`; `previews` neben `environments`; `portfolio_projects` (ersetzt, nicht entfernt); Tagesbudget in `projects`, `agents`, `agent_settings` und `work_limits` | `migrations/0072:1-3`, `0022`, `0020`, `0035` | Wer etwas ändert, muss wissen, welche Stelle gilt |

### 2.2 Oberfläche: was ein gewähltes Projekt zeigt

| Befund | Beleg |
| --- | --- |
| Der Bereich (`?project=`) gilt für Büro, Tafel und Chats. Alle Seiten unter `/settings` lesen ihn nicht, außer dem Verbrauch. Wer ein Projekt wählt und dann Skills, Modelle, Werkzeuge oder Berechtigungen öffnet, sieht wieder die ganze Firma, ohne dass es dort steht. **Seit S3 (06.12.2026):** Der Bereich gilt auch unter `/settings`, und jede Seite sagt im Kopf, was sie zeigt | `apps/office/README.md` („gilt für Büro, Tafel und Chats“), `usage/search.ts`; seit S3 `src/lib/scope.ts`, `settings/ui/ScopeBar.tsx` |
| Die Projektseite (`/settings/projects/[id]`) hat Ziel, Repositories, Umgebungen, Planung, Wissen und Einstellungen. Es fehlen Betrieb (Autopilot, Autonomie, Lagebild), Team, Skills, Variablen und Verbindungen. **Seit S3:** Betriebsart und Lagebild stehen in der Übersicht. **Seit S5:** Teil *Variablen*. **Seit S6:** Teil *Verbindungen*. Team folgt mit S4 | `projects/ui/ProjectPage.tsx`, `OverviewTab.tsx`, `SettingsTab.tsx` |
| Acht Einstiege in Einstellungen: Seitenleiste, Fuß, Menü des Einstellungsfensters, Räume-Menü, Projektkarte, drei Reiter am Mitarbeiter, Inspector, Reiter der Projektseite | `OfficeSidebar.tsx`, `settingsMenu.ts`, `PlacesMenu.tsx`, `selection.ts` |
| Autonomie ist an vier Stellen änderbar: `/settings/autonomy`, Inspector, Reiter „Berechtigungen“ am Mitarbeiter, Aktion an der Projektkarte. **Seit S1 und S3:** Die Betriebsart wird in der Projektakte gewählt (Kurzwahl an der Projektkarte), die Stufe nur unter *Berechtigungen* und nur bei „Aus“; Inspector und Mitarbeiter zeigen sie und verlinken | `AutonomyPage.tsx`, `AutonomyView.tsx`, `PermissionsPanel` |
| Das Portal zeigt Projekte, Rechner, Modelle, Organisation, Verbrauch und Aufgaben ein zweites Mal. ADR 0050 hat das Entfernen dem Owner überlassen, „wenn er das Office abgenommen hat“ | `apps/portal/app/(app)/`, ADR 0050, Folgen |
| Nicht in der Oberfläche: Domain, Plugin, Variablen. **Seit S5 und S6:** Variablen und Plugins (als Verbindungen) stehen dort; die Domain weiter nicht. „Fähigkeit“ heißt dort zweierlei (Freitext an Rollen, Ausstattung eines Rechners) | `organization/ui/RoleRow.tsx`, `lib/seat.ts` |

### 2.3 Pipeline: wo sie bei jedem Ticket anhält

Der Masterplan nennt U1 bis U7. Diese drei kommen dazu:

| # | Ursache | Beleg | Wirkung |
| --- | --- | --- | --- |
| U8 | **Bei „Hoch“ endet jedes Ticket bei Ugur.** Gemergt wird von selbst erst bei „Maximal“. Der Autopilot nimmt kein Ticket ab, und ein Ticket, das auf die Abnahme wartet, zählt nicht zu denen, die nach zwei Stunden weitergehen. Abhängige Tickets starten erst nach dem Merge, und ein Sprint endet erst, wenn alle Tickets gemergt sind. Das Einschalten des Autopiloten hebt aber nur auf „Hoch“ | `workflow/complete.ts` (`AUTOMATIONS.merge.from = "max"`), `work/autopilot-plan.ts` (`accept` → `hold`), `work/autopilot.ts` (`stuckTickets`), `workflow/engine.ts` (`continueSprint`, `finishSprint`), `work/autopilot-routes.ts` | Ein Projekt mit Autopilot liefert über Nacht Pull Requests, aber keinen Fortschritt über das erste abhängige Ticket hinaus. Das ist seit dem 01.12.2026 so entschieden (E13); G2 des Masterplans zählt den Merge nach `dev` aber nicht zu dem, was bei Ugur bleibt |
| U9 | **Ein Ticket je Projekt zur selben Zeit**, drei nur, wenn die Tickets ihre Pfade nennen. Das Lagebild schlägt kein weiteres Ticket vor, solange eines auf `in_progress`, `review` oder `qa` steht | `work/limits.ts` (`maxParallel: 1`), `work/situation.ts` (`busy`) | Drei freie Plätze, ein laufendes Ticket |
| U10 | **Der Backlog ist eine Sackgasse.** Was nach der letzten Runde dorthin zurückgeht, startet erst wieder, wenn ein Rückblick es neu einplant, und der braucht selbst eine Abnahme | `work/autopilot-moves.ts` (`settle`), `workflow/engine.ts` | Ein beiseitegelegtes Ticket bleibt liegen. **Behoben 06.12.2026 (S2):** Der Planer plant es sofort neu ein |

### 2.4 Code: was Ordnung braucht, aber nichts aufhält

- `apps/api/src/node/` (Adapter des Node-Hosts) und `apps/api/src/nodes/` (Rechner des Owners) heißen fast gleich. In Oberfläche und Doku heißen die zweiten „Rechner“.
- Anwesenheit steht an drei Stellen (`office/presence.ts`, `live/presence.ts`, `cloudflare/presence-object.ts`), „Policy“ an vier mit vier Bedeutungen (`policy/`, `projects/policy.ts`, `models/policy.ts`, `trace/policy.ts`).
- `workflow/engine.ts` hat 1126 Zeilen, `runtime/thread-runtime.ts` 888.
- Zwei Migrationen tragen die Nummer 0053.

### 2.5 Zweige (erledigt am 06.12.2026)

Am Morgen gab es 21 Zweige neben `main` und `dev` und 14 Arbeitskopien. 18 Zweige enthielten nichts, was nicht schon in `dev` stand. Drei trugen eigene Arbeit und sind übernommen:

| Zweig | Inhalt | Wie übernommen |
| --- | --- | --- |
| `agent/tests-api-pfad-patch-…` (PR 61) | Tests für `PATCH /api/tasks/:id` | an den heutigen Stand angepasst (zwei Erwartungen waren 113 Commits alt), Commit `fd8e4c6` |
| `agent/UGR-11-…` (PR 65) | Messanleitung zum Schubladen-Hänger | unverändert |
| `claude/loving-poincare-584c3d` (nur lokal) | mehrere Pläne je Coding-CLI: Z.ai und lokale Modelle (ADR 0052, Nachtrag 3), 41 Dateien | sechs Konflikte aufgelöst, Merge `fd2518e`; 1377 Tests grün |

### 2.6 Nachprüfung gegen die Ausgangstexte (06.12.2026, nach S3)

Nach S3 wurden der Auftrag des Owners und die drei externen Texte noch einmal Punkt für Punkt gegen Code und Pläne gelesen. **Ergebnis:** Geplant ist fast alles, gebaut sind S0 bis S3. Team je Projekt, Variablen, Verbindungen, Projektfabrik, wirksame Skills und die gesamte Videoproduktion gibt es bisher nur in den Plänen (S4 bis S9, Phasen 2 bis 5). Die folgenden Punkte standen in keinem Plan.

| Lücke | Beleg | Wohin |
| --- | --- | --- |
| **Videoproduktion ohne Entwurf.** Phase 5 war eine halbe Seite. Das Video Studio ist eine eigene lokale Anwendung mit eigener Auftragsverarbeitung; wie die Plattform sie erreicht, was sie übernimmt und was das Office zeigt, stand nirgends | `definitions/` kennt nur Software; `nodes/port.ts` (`NODE_JOB_KINDS`: umsetzen, fragen); `platform/ports.ts` (`BlobPort.get` gibt nur Text zurück) | [Video-Plan](video-studio-plan.md), M1 bis M9 |
| **Keine Rangfolge zwischen Projekten.** Der Takt geht die Projekte in der Reihenfolge ihrer Kennung durch; bei drei Tickets firmenweit bekommt den freien Platz, wer zuerst an der Reihe ist | `work/autopilot.ts` (`ORDER BY a.tenant_id, a.project_id`), `work/limits.ts` (`maxParallel: 3`) | S4, Masterplan R6, SD7 |
| **Nach einem Deployment folgt nichts.** Ein gescheitertes Deployment wird gespeichert und gezeigt; es entsteht kein Ticket, und das Projekt mergt weiter | `environments/deployments.ts` (`ENVIRONMENT_STATE`: `failed`); den Zustand lesen nur die Anzeige und die Vorschau-Links, weder Lagebild noch Autopilot (`work/` und `workflow/` fragen die Tabellen nicht ab) | S7, SD8 (gebaut 07.12.2026: Störung, ein Reparatur-Ticket, Merge-Halt, Wartegrund „Dev läuft nicht“; `environments/incidents.ts`, `work/dev-health.ts`) |
| **Drei Wartegründe fehlen:** „Verbindung oder Rechner nicht erreichbar“, „keine Bindung für eine nötige Fähigkeit“, „kein passender Skill im Team“ | `work/reason.ts` (`WAIT_CODES`: neun Gründe; seit S6 elf) | S6 (die ersten zwei gebaut 07.12.2026), S8, Video-Plan M2 |
| **Zwei Aktionsklassen fehlen:** Geld für einen einzelnen bezahlten Auftrag und das Anlegen oder Löschen einer Ressource bei einem Anbieter. G2 lässt beides bei Ugur, aber der Katalog kennt nur Budgets für Modelle und die Klasse für Repositories | `policy/catalog.ts` (`CLASSES`: neun Klassen; seit S6 dreizehn), `work/limits.ts` | S6 (`spend`, `infra`; gebaut 07.12.2026), Video-Plan M5 |
| **Kein Weckruf für ein von Hand angelegtes Ticket.** Vorgemerkt wird ein Projekt nur, wenn ein Ablauf endet oder die Betriebsart gewählt wird; ein neues Ticket wartet bis zu fünf Minuten auf den Takt | `work/wake.ts` (`requestWake` nur aus `workflow/engine.ts` und `work/autopilot.ts`) | S2, Rest; **gebaut 07.12.2026:** Anlegen und jeder Statuswechsel eines Tickets merken das Projekt vor (`work/tasks.ts`; `tests/scenario-wake.test.ts`) |
| **Zweiter Weg zur Betriebsart.** Die alte Route des Autopiloten schaltet an der Betriebsart vorbei, und `pnpm ugur autopilot on\|off` benutzt sie | `work/autopilot-routes.ts` (Zweig `autopilot`), `tooling/cli/src/commands/autopilot.ts` | S1, Rest; **gebaut 07.12.2026:** Die Route schaltet nur noch über `setMode` (an: Begleitet, Selbstständig bleibt; aus: Aus), Frist und Vorhaben je Tag bleiben dort; `autopilot on\|off` ist die Kurzform |

**Berichtigt in diesem Plan:** Abschnitt 3.2 nannte `apps/api/modal/` als Quelle für Rendering; dort liegen nur Sprachmodelle und die Stimme. Abschnitt 7 sagt jetzt, welche Datei „der dritte Text“ ist.

**Geprüft und kein Fehler:** Die Vormerkung eines Weckrufs liegt nur im Arbeitsspeicher. Das ist so gewollt und steht in `work/wake.ts`: Geht sie verloren, greift der Takt nach höchstens fünf Minuten. `package.json` nennt ISC, entschieden ist Apache-2.0; die Lizenz wird mit der Veröffentlichung gesetzt (Masterplan 3.3, G4).

## 3. Zielbild

### 3.1 Vier Ebenen

Jedes Ding gehört genau einer Ebene. Was weiter unten steht, erbt von oben und darf enger sein, nie weiter.

| Ebene | Ihr gehört | Beispiel |
| --- | --- | --- |
| **Konto** (heute Mandant) | Verbindungen, Rechner mit ihren Abos, Mitarbeiter, Skill-Bibliothek, Grenzen für Geld und Parallelität | „Ugur“ |
| **Projekt** | Ziel (`PRODUCT.md`), Repositories, Apps, Besetzung, Betriebsart, Variablen, Bindungen an Verbindungen, Wissen, Arbeit | `video-studio` |
| **App** | Pfad im Repository, Art, Ziel des Deployments | `web` als Cloudflare Worker |
| **Umgebung** | Adresse, Werte der Variablen für diese Stufe, Deployments | `dev` auf `workers.dev` |

Projekt, App, Umgebung und Deployment gibt es als Tabellen schon (ADR 0063). Neu ist, dass sie einstellbar werden und dass Variablen, Besetzung und Bindungen an ihnen hängen.

### 3.2 Verbindungen, Plugins und Fähigkeiten

Drei Begriffe, die ADR 0070 schon nennt, bekommen je eine feste Bedeutung:

| Begriff | Bedeutung | Beispiel |
| --- | --- | --- |
| **Plugin** | Die Art eines Anschlusses, als Code in der Plattform: welche Fähigkeiten er bietet, welche Angaben er braucht, wie man prüft, ob er lebt | `cloudflare`, `github`, `claude-code`, `viralsync`, `video-studio` |
| **Verbindung** | Ein eingerichtetes Plugin am Konto, mit Zugang und Zustand | „Cloudflare, Konto Ugur“, „Claude Max auf Rechner Ugur“ |
| **Bindung** | Ein Projekt benutzt für eine Fähigkeit eine Verbindung | `video-studio`: `app.host` → „Cloudflare, Konto Ugur“ |

Die fünf Speicher aus 2.1 werden dabei nicht neu erfunden. Jeder bekommt ein Plugin, das seine Zeilen als Verbindungen zeigt; verschoben werden Daten erst, wenn eine Tabelle sonst doppelt gepflegt würde.

| Plugin | Fähigkeit | Quelle heute |
| --- | --- | --- |
| Modellanbieter (15) | `model.chat` | `provider_credentials` |
| Coding-CLI mit Abo oder Schlüssel (Claude Code, Codex, Copilot, Z.ai, lokale Modelle) | `code.execute` | Heartbeat des Rechners, `coder_quota` |
| GitHub | `git.repository` | `github_app`, `tenant_installations` |
| MCP-Server | Werkzeuge je Rolle | `tool_servers` |
| Cloudflare, Vercel | `app.host` | Manifest und GitHub-Deployments (nur beobachtet) |
| Modal | eigene Modelle und Stimme; später `media.render` auf GPU (Masterplan P4) | `apps/api/modal/` enthält nur Sprachmodelle und die Stimme, kein Rendering |
| Video Studio | `media.voice`, `media.image`, `media.render` | neu ([Video-Plan](video-studio-plan.md), M2): die Aufträge der lokalen Anwendung, erreicht über den Rechner |
| ViralSync | `publish.schedule` | neu (S9) |
| YouTube | `publish.youtube` | neu (Phase 5) |

Ein Agent bekommt nie den Wert eines Zugangs. Er fordert eine Fähigkeit an, die Plattform löst die Bindung des Projekts auf und ruft den Anbieter (ADR 0065, Punkt 5; Masterplan P6).

### 3.3 Mitarbeiter und Skills

- Ein Mitarbeiter ist **eine** Identität am Konto. Was er in einem Projekt ist, sagt die **Besetzung**: Rolle, zusätzliche Skills, optional ein fester Plan oder ein festes Modell.
- Eine Rolle kann in einem Projekt mehrfach besetzt sein (Masterplan A5).
- Skills liegen in der Bibliothek des Kontos. Wer einen Skill bekommt, entscheidet sich in drei Stufen, die spätere gewinnt: Rolle (Vorgabe aus `definitions/`), Projekt, Besetzung. Geladen wird nur, was zur Aufgabe gehört (Masterplan A3).

### 3.4 Betriebsart: ein Schalter je Projekt

Heute stellt man zusammen ein: Autopilot an oder aus, vier Stufen der Autonomie, neun Aktionsklassen, Rechte je Mitarbeiter, Frist, Vorhaben je Tag. Die Oberfläche zeigt künftig **eine** Wahl; die Policy darunter bleibt, wie sie ist.

| Betriebsart | Autopilot | Stufe | Von selbst | Bei Ugur |
| --- | --- | --- | --- | --- |
| **Aus** | aus | unverändert | nichts | alles |
| **Begleitet** | an | Hoch | Ziel, Plan, Sprint, Umsetzung, Prüfung, Pull Request | der Merge jedes Tickets |
| **Selbstständig** | an | Maximal | dazu der Merge nach `dev` nach bestandener Prüfung, das nächste Ticket und das nächste Vorhaben | nur die festen Grenzen |

Feste Grenzen, in jeder Betriebsart und nicht einstellbar (G2): Release nach `main`, Produktion, CI/CD, Secrets, neue Repositories, Veröffentlichen nach außen, Geld. Im Repository der Plattform und bei geschützten Dateien mergt nie ein Agent.

Rechte je Mitarbeiter (ADR 0054) und die einzelnen Grenzen des Autopiloten bleiben erhalten, stehen aber unter „Erweitert“ und sind die Ausnahme.

### 3.5 Eine Projektakte, ein Bereich

**Regel:** Der gewählte Bereich gilt überall. Jede Seite sagt im Kopf, ob sie die Firma zeigt oder ein Projekt. Jede Einstellung wird an genau einer Stelle geändert; alle anderen Stellen zeigen sie und verlinken dorthin.

| Seite | Ebene | Inhalt | Heute |
| --- | --- | --- | --- |
| Projektakte · Übersicht | Projekt | Ziel, Betriebsart, Lagebild mit nächstem Schritt und Grund, Adressen | seit S3 so vorhanden |
| Projektakte · Apps und Umgebungen | Projekt | Apps, Stufen, Adressen, Deployments, Einrichten | seit S3 ein Reiter mit Umgebungen und Repositories; Einrichten fehlt |
| Projektakte · Variablen | Projekt | Tresor je Stufe (ADR 0065): Tabelle Name × Stufe mit Herkunft, Fassungen, Vergleich, Gruppen, Lese-Tokens, Protokoll | seit S5 vorhanden |
| Variablen (Gruppen) | Konto | geteilte Gruppen von Variablen, die mehrere Projekte einbinden | seit S5 vorhanden (`/settings/variables`) |
| Projektakte · Team | Projekt | Besetzung, Skills je Besetzung | fehlt |
| Projektakte · Verbindungen | Projekt | Bindungen je Fähigkeit: was das Projekt benutzt, woher das kommt, was fehlt; Wahl, wo es eine gibt | seit S6 vorhanden |
| Projektakte · Arbeit, Wissen, Verlauf | Projekt | Vorhaben, Sprints, Tafel, Wissen, Commits | vorhanden |
| Firma · Team | Konto | Mitarbeiter, Rollen | `/settings/organization` |
| Firma · Rechner und Abos | Konto | Rechner, Pläne, Kontingente | `/settings/machines`, Verbrauch · Grenzen |
| Firma · Verbindungen | Konto | alle Verbindungen mit Zustand und den Projekten, die sie benutzen; Fähigkeiten mit ihrem Plugin | seit S6 vorhanden (`/settings/connections`); angelegt wird weiter unter Modelle, Werkzeuge, Rechner und im Projekte-Fenster |
| Firma · Skills | Konto | Bibliothek | `/settings/skills` |
| Firma · Verbrauch und Grenzen | Konto | Geld, Kontingente, Infrastruktur | vorhanden |

Das Portal behält Anmeldung, Admin-Konten und Anfragen der Website (ADR 0050). Seine doppelten Seiten entfallen nach der Abnahme der Projektakte (Entscheidung SD2).

### 3.6 Apps miteinander: Video Studio und ViralSync

Zwei Apps reden nicht direkt miteinander. Die eine erzeugt ein **Ergebnis**, die andere bietet eine **Fähigkeit**.

1. `video-studio` erzeugt ein Ergebnis der Art Mediendatei, gespeichert über `BlobPort`, mit Herkunft und Prüfung (Masterplan A2, P5).
2. ViralSync ist ein Plugin mit der Fähigkeit `publish.schedule`: einen Beitrag für verbundene Konten zu einem Zeitpunkt einplanen.
3. `video-studio` bindet `publish.schedule` an die Verbindung „ViralSync“. Der Schritt *Veröffentlichen* fällt in die Aktionsklasse `publish` und wartet je Kanal auf die Freigabe oder folgt einem freigegebenen Redaktionsplan (G3, P8).

ViralSync ist damit zweierlei: ein **Projekt** der Plattform (sein Code, mit eigenem Cloudflare-Konto und eigenem Infisical, ADR 0022 und 0023) und ein **Plugin** (seine API als Dienst für andere Projekte). Ob ViralSync eine API mit Token zum Einplanen hat, ist nicht geprüft; es ist ein anderes Repository.

Für das Video Studio gilt dasselbe Paar: Projekt (sein Code) und Plugin (seine Aufträge). Anders als ViralSync läuft es nur lokal und ohne Anmeldung; die Plattform erreicht es über den Rechner, auf dem es läuft. Wer was tut und in welchen Schritten das entsteht, steht im [Video-Plan](video-studio-plan.md).

### 3.7 Adressen

Es gilt ADR 0063. Nichts wird gekauft.

| Wofür | Adresse |
| --- | --- |
| Verwaltung | `office.uguroezdamar.com`, auf dev `office-dev.uguroezdamar.com` |
| App, Produktion | eigene Domain des Projekts oder eine Subdomain einer Zone des Owners, im Manifest genannt |
| App, Dev und Vorschau je Pull Request | `workers.dev`, geschützt über Access (E5); nie unter einer Produktionsdomain |

## 4. Schritte (Phase S)

Jeder Schritt endet auf `dev` mit grünem `pnpm check`, einem Test, der die Abnahme beweist, und etwas, das Ugur im Office sieht.

| Schritt | Inhalt | Stellen | Abnahme | Braucht |
| --- | --- | --- | --- | --- |
| **S0 Zweige** | Alles nach `dev`, nur `main` und `dev` bleiben | Git | erledigt 06.12.2026 (2.5) | – |
| **S1 Betriebsart und Merge-Tor** | Eine Wahl je Projekt (3.4), gesetzt über eine Route, die Autopilot und Stufe zusammen schreibt. „Selbstständig“ hebt auf „Maximal“. Die Wahl steht in der Projektakte und an der Projektkarte; die drei anderen Stellen zeigen sie nur noch. Ein Ticket, das in „Begleitet“ auf den Merge wartet, bekommt diesen Grund sichtbar | `work/autopilot-routes.ts`, `policy/`, `AutopilotBlock.tsx`, `AutonomyPage.tsx`, Projektkarte | **erledigt 06.12.2026** (`tests/scenario-mode.test.ts`): In „Selbstständig“ laufen zwei voneinander abhängige Tickets bis zum Merge, der Sprint schließt, das nächste Vorhaben beginnt, ohne Klick. In „Begleitet“ steht an jedem wartenden Ticket „Wartet auf deinen Merge“ mit dem Grund. Beim Wechsel auf „Selbstständig“ werden wartende Tickets sofort gemergt. Seit S3: Die Stufe je Projekt ist nur noch unter *Berechtigungen* und nur bei „Aus“ einstellbar; jede andere Stelle zeigt sie. **Offen (2.6):** `PUT /api/projects/:id/autopilot` mit `enabled` schaltet weiter an der Betriebsart vorbei und hebt dabei auf „Hoch“; `pnpm ugur autopilot on\|off` geht diesen Weg. Dabei werden wartende Tickets nicht nachgeholt, und das Protokoll nennt keine Betriebsart. Ziel: `on` und `off` rufen die Route der Betriebsart; die alte Route setzt nur noch Frist und Vorhaben je Tag | SD1 (entschieden) |
| **S2 Weckruf und Grund** | R2 und R3 des Masterplans: Aufruf des Autopiloten nach einem Ereignis; Grund je Mitarbeiter, Platz, Ticket und Projekt. Dazu U10: Ein beiseitegelegtes Ticket plant der Planer sofort um (R1) | `work/wake.ts`, `work/reason.ts`, `work/situation.ts`, `work/seats.ts`, `workflow/engine.ts` (`replanAside`), `workflow/review-brief.ts`; Office: `ui/office/reasons.ts`, `ui/world/FigureLabels.tsx` | **erledigt 06.12.2026** (`tests/scenario-wake.test.ts`, `tests/wait-reason.test.ts`, `tests/office-reasons.test.ts`): Nach dem Wählen der Betriebsart plant das Projekt ein Vorhaben, gibt den Plan frei und startet das erste Ticket, ohne einen Takt abzuwarten. Projekt, Ticket, Platz und freie Figur nennen ihren Grund; „Nichts zu tun“ steht nur dort, wo der Autopilot selbst nichts gefunden hat. Ein beiseitegelegtes Ticket steht mit seinem Grund im Auftrag des Rückblicks, der sofort startet. Offen: auf api-dev mit einem echten Projekt gemessen ist die Zeit vom Ziel bis zum ersten Ticket noch nicht; ein von Hand angelegtes Ticket merkt sein Projekt nicht vor und wartet auf den Takt (2.6) | – |
| **S3 Projektakte** | Die Projektseite wird die eine Seite je Projekt mit den Reitern aus 3.5; zuerst Übersicht mit Betrieb und Lagebild. Alle Seiten unter `/settings` lesen den Bereich und sagen im Kopf, was sie zeigen. Jede doppelte Einstellung wird zur Anzeige mit Link | `apps/office/src/features/projects`, `settingsMenu.ts`, `useOfficeScope.ts` | **erledigt 06.12.2026** (`tests/office-scope.test.tsx`; im Browser gegen api-dev geprüft, dunkel, hell und mobil): Die Liste „Jede Einstellung, ihr einer Ort“ steht in der README des Office. Die Akte hat die Reiter Übersicht (Betriebsart, Lagebild, Ziel, Adressen), Apps und Umgebungen, Arbeit, Wissen, Einstellungen; alte Adressen führen weiter. Jede Seite unter `/settings` hat im Kopf die Leiste mit Bereich, einem Satz, was sie zeigt, und dem Link zur Akte; `/settings/autonomy?project=` zeigt nur das Projekt. Berechtigungen, Wissen, Skills, Aktivität und Verbrauch hören auf den Bereich. Zur Anzeige mit Link wurden: Stufe im Inspector und am Mitarbeiter, Grenze je Mitarbeiter unter *Berechtigungen*, „Projekt entfernen“ und die GitHub-Verbindung in der Projektliste, der Projektfilter im Verbrauch. Offen: *Qualität* zeigt weiter die Firma, bis `/api/quality` nach Projekt filtert; die Reiter Variablen, Team und Verbindungen kommen mit S5, S4, S6; SD2 (Portal-Seiten) wartet auf die Abnahme durch den Owner | S1 |
| **S4 Besetzung** | Tabelle für die Besetzung je Projekt, Route, Verteiler liest sie; Reiter *Team* (Masterplan A5, R6). Dazu die Rangfolge zwischen Projekten, wenn Plätze oder Kontingent knapp sind (2.6, SD7) | neue Migration, `workflow/flows.ts` (`stepAgent`), Office | Zwei Tickets verschiedener Art laufen gleichzeitig bei zwei passenden Mitarbeitern desselben Projekts | S3 |
| **S5 Tresor** | ADR 0065 wie entschieden: Tabellen, Verschlüsselung, Route, Reiter *Variablen*, Protokoll, CLI `pnpm ugur vars`, Lese-Token für CI (Projektplan P3, P4) | Migration `0080`, `apps/api/src/variables`, Office, `tooling/cli` | **erledigt 06.12.2026** (`tests/api-variables.test.ts`, `api-variables-guard.test.ts`, `cli-vars.test.ts`, `office-variables.test.tsx`; die API-Tests auch auf Postgres; im Browser gegen eine eigene, leere API geprüft, dunkel, hell und mobil): Variable je Stufe setzen, verdeckt sehen, aufdecken, Fassung wiederherstellen, zwei Stufen vergleichen; geteilte Gruppen mit Reihenfolge; Lese-Token für genau ein Projekt und eine Stufe; kein Wert in Tabelle, Ereignis, Log oder Datenansicht, und nur `src/variables/` fragt die Tabellen ab (Wächter). Was genauer wurde, steht im Nachtrag zu ADR 0065. Offen: Ein Workflow, der mit Token liest, ist als Muster beschrieben ([Secrets](../operations/secrets.md#der-tresor-der-projekte)) und über die Route getestet, aber in keinem Repository in Betrieb; das kommt mit S7. Der Prüfschritt bekommt noch keine Testwerte (Projektplan P5) | S3 |
| **S6 Verbindungen** | Plugin-Vertrag in der API (Kennung, Fähigkeiten, Schema der Angaben, Prüfung, Kostenmeldung; Masterplan P1, P2). Die fünf Speicher erscheinen als Verbindungen. Bindungen je Projekt und Fähigkeit. Seite *Firma · Verbindungen*, Reiter *Verbindungen*. Aktionsklassen `publish` und `secrets` (P8), dazu `spend` (ein einzelner bezahlter Auftrag außerhalb der Budgets für Modelle) und `infra` (eine Ressource bei einem Anbieter anlegen oder löschen), beide bei Ugur oder in einem Rahmen, den er freigegeben hat. Wartegründe „Verbindung nicht erreichbar“ und „keine Bindung“ (2.6) | `apps/api/src/plugins/`, `policy/catalog.ts`, `work/reason.ts`, `work/situation.ts`, `work/autopilot.ts`, `workflow/waits.ts`, Migration `0081`, Office (`features/projects/ui/connections`) | **erledigt 07.12.2026** (`tests/api-connections.test.ts`, auch auf Postgres; `wait-reason.test.ts`, `office-connections.test.tsx`; im Browser gegen eine eigene API mit Testdaten geprüft, dunkel, hell und mobil): Die Seite *Verbindungen* zeigt jede Verbindung der fünf Plugins mit Zustand und den Projekten, die sie benutzen; ein abgelehnter Schlüssel steht oben in seinem Block, rot, mit dem Grund des Anbieters. Ein Projekt, dessen Repository kein verbundenes GitHub-Konto hat, nennt das im Lagebild als Wartegrund, der Autopilot unternimmt dort keinen Schritt, und die Akte führt zum Teil *Verbindungen*. „App ausliefern“ lässt sich je Projekt binden und lösen. Was enger wurde und offen bleibt, steht im Nachtrag S6 zu ADR 0071: kein Werkzeug zum Anfordern einer Fähigkeit, kein Rahmen für die vier Klassen, Hosting nur beobachtet. Nicht gegen api-dev im Browser geprüft | S3, S5 |
| **S7 Projektfabrik** | Neues Projekt aus dem Office (Projektfabrik B2 bis B7, Umgebungen E5 und E6): Fragebaum → Repository über die GitHub-Verbindung → Manifest → Dev-Umgebung über `project-deploy.yml` → Variablen aus dem Tresor als Secrets des Workflows → Ziel → Betriebsart. Eine Freigabe am Anfang nennt, was entsteht und was es kostet. Inventar jeder angelegten Ressource und Abbau. Der Zustand nach einem Deployment zählt: Scheitert Dev nach einem Merge, entsteht ein Ticket mit dem Lauf als Beleg, und das Projekt mergt nicht weiter, bis Dev wieder läuft (2.6, SD8) | `apps/api/src/factory/`, `environments/incidents.ts`, `work/dev-health.ts`, `workflow/complete.ts`, `variables/workflow.ts`, Migration `0082`, `.github/actions/platform-vault`, `project-deploy.yml`, Office (`features/projects/ui/factory`) | **gebaut 07.12.2026; die Abnahme gegen echte Anbieter steht aus** (`tests/api-factory.test.ts`, `scenario-dev-broken.test.ts`, `api-variables-workflow.test.ts`, alle auch auf Postgres; `platform-vault.test.ts`, `office-factory.test.tsx`; im Browser gegen eine eigene API mit Testdaten geprüft, dunkel, hell und mobil): Unter *Projekte → Neu anlegen* werden aus sieben Antworten ein Plan mit Ressourcen, Kosten und Problemen. Eine Freigabe für genau diesen Plan startet die Schritte; ein angehaltener Lauf nennt den Grund des Anbieters und setzt dort fort. Die Projektakte führt das Inventar und plant den Abbau, der nur das Inventar durchgeht (Worker gelöscht, Repository archiviert, Projekt archiviert; was bleibt, steht mit Grund da). Der Ablauf holt die Variablen per OIDC aus dem Tresor, das neue Repository hält kein Secret. Ein gescheitertes Dev-Deployment öffnet genau eine Störung mit einem Reparatur-Ticket und hält jeden anderen Merge an, bis Dev wieder läuft (Test). **Nicht live bewiesen:** der Lauf gegen GitHub und Cloudflare und der geänderte Ablauf. Der Tag `env-v2` ist seit dem 07.12.2026 gesetzt; es fehlen der Zugang zum Hosting in einer Variablengruppe und der erste Klick des Owners. Enger als geplant: kein Access (E5), kein Einrichten bestehender Repositories (E6), keine Sandkasten-Organisation, kein Vorlagen-Repository; siehe [ADR 0072](../architecture/decisions/0072-project-factory-and-state-after-deployment.md) | S5, S6 |
| **S8 Skills zur Laufzeit** | Installierte Skills werden geladen (ADR 0068, O7c); Zuordnung nach 3.3; Kopf der `SKILL.md` mit Fähigkeiten und Schema (Masterplan A3). Verlangt ein Schritt einen Skill, den keine Besetzung des Projekts hat, ist das ein Wartegrund (2.6) | `skills/catalog.ts`, `skills/resolve.ts`, `workflow/steps.ts` | Ein installierter Skill steht im Prompt genau der Besetzung, der er zugeordnet ist, und in keinem anderen (Test) | S4 |
| **S9 Apps verbinden** | Ergebnisse als eigene Art mit Speicher (A2, P5); Plugin `viralsync`; Schritt *Veröffentlichen* mit Klasse `publish`. Ergebnisart, Speicher und Vorschau baut der [Video-Plan](video-studio-plan.md) (M3), das Veröffentlichen eines Videos M8 | `plugins/`, `workflow/`, Office | Ein in `video-studio` erzeugtes Ergebnis steht nach Freigabe als geplanter Beitrag in ViralSync | S6, SD5, Phase 2 (A2) |
| **S10 Aufräumen im Kern** | `nodes/` → `machines/`; eine Anwesenheit; ein Budget (`work_limits`); `previews` in `environments` (E8), Portfolio-Tabellen weg (Projektplan P6), `projects.repo` aus `project_repositories` gelesen (P2); doppelte Portal-Seiten weg. Je ein Commit ohne Verhaltensänderung | `apps/api/src`, Migrationen, `apps/portal` | `pnpm check` grün nach jedem Commit; Wächter für die neuen Grenzen in `pnpm guard` | SD2, SD6 |

**Reihenfolge:** S1 → S2 → S3 → S5 → S6 → S7. S4 und S8 können nach S3 daneben laufen. S9 folgt auf S6 und Phase 2. S10 läuft in kleinen Stücken mit, spätestens vor Phase 6.

**Warum S1 zuerst:** Es ist klein, und ohne es ändert kein späterer Schritt etwas daran, dass ein Projekt nachts beim ersten Merge stehen bleibt.

## 5. Entscheidungen des Owners

| # | Frage | Empfehlung |
| --- | --- | --- |
| SD1 | Soll „Selbstständig“ nach bestandener Prüfung von selbst nach `dev` mergen (außerhalb des Repositories der Plattform)? | Ja. G2 behält den Merge nach `dev` nicht bei Ugur, und ohne ihn entsteht über Nacht kein Fortschritt (U8). „Begleitet“ bleibt für Projekte, in denen Ugur jeden Merge sehen will. **Entschieden am 06.12.2026: ja** |
| SD2 | Entfallen die doppelten Seiten im Portal nach S3? | Ja. Das Portal bleibt Anmeldung, Admin-Konten und Anfragen |
| SD3 | Betriebsart neuer Projekte (ersetzt D1 des Masterplans) | Aus der Projektfabrik: „Selbstständig“. Ein verbundenes bestehendes Repository: „Aus“, bis ein Ziel freigegeben ist. **Gebaut mit S7 als Vorgabe im Formular der Fabrik; der Owner wählt je Plan** |
| SD4 | Namen in der Oberfläche: „Verbindungen“ statt Werkzeuge, Dienste und Schlüssel; „Betriebsart“ statt Autopilot und Autonomie | Ja |
| SD5 | Bekommt ViralSync eine API mit Token zum Einplanen von Beiträgen? | Entscheidet sich im Repository von ViralSync; S9 beginnt erst danach |
| SD6 | `nodes/` im Code in `machines/` umbenennen | Ja, in S10; reine Umbenennung |
| SD7 | Welches Projekt bekommt zuerst einen Platz, wenn mehrere warten? | Ugur setzt je Projekt eine Rangstufe (hoch, normal, niedrig) in der Projektakte; bei gleicher Stufe zuerst das Projekt, dessen bereites Ticket am längsten wartet. Heute entscheidet die Kennung des Projekts |
| SD8 | Was geschieht nach einem gescheiterten Dev-Deployment? | Ein Ticket mit dem Lauf als Beleg, und kein weiterer Merge in diesem Projekt, bis Dev wieder läuft. Zurückrollen von Produktion bleibt bei Ugur. **Gebaut mit S7 (07.12.2026); das Reparatur-Ticket ist die eine Ausnahme vom Merge-Halt** |
| MD1 bis MD5 | Videoproduktion: welche zuerst, Brücke, Ablageort, Bestätigungen vor dem Rendern, Geldrahmen | siehe [Video-Plan](video-studio-plan.md), Abschnitt 6 |

## 6. Was dieser Plan aus den Teilplänen vorzieht

| Plan | Schritte | Hier |
| --- | --- | --- |
| [Masterplan](platform-masterplan.md), Phase 1 | R1 (Rest), R2, R3 | S1, S2 |
| Masterplan, Phase 2 | A3, A5 | S8, S4 |
| Masterplan, Phase 3 | P1, P2, P3, P6, P8 | S6, S5 |
| Masterplan, Phase 4 | O7 | S3 |
| [Projekte und Variablen](projects-plan.md) | P2 bis P4, P6 | S5, S10 |
| [Umgebungen](environments-plan.md) | E5, E6, E8 | S7, S10 |
| [Projektfabrik](projektfabrik-plan.md) | B2 bis B7 | S7 |

In ihren eigenen Phasen bleiben: R4 bis R7, A1, A2, A4, A6, P4, P5, P7, O1 bis O6, Phase 5 und Phase 6. Phase 5 hat seit dem 06.12.2026 einen eigenen [Video-Plan](video-studio-plan.md).

## 7. Der dritte externe Text (`docs/recommendation.md`)

Gemeint ist der dritte Text in der Reihenfolge des Gesprächs, nicht die Datei mit der Nummer 3: `recommendation2.md` schlägt die drei Produkte vor (ADR 0070), `recommendation3.md` enthält den Audit und die Epics A0 bis A11 (eingeordnet in der [Gegenprüfung](../architecture/external-audit-check-2026-12-06.md), Abschnitt 4), `recommendation.md` kam zuletzt.

`docs/recommendation.md` ist ein Umsetzungsplan mit 53 Tickets in vier Gruppen. Er deckt sich weitgehend mit dem Masterplan; neu ist nur die Gliederung.

| Gruppe | Wo sie steht |
| --- | --- |
| CPA-01 bis CPA-13 (Automatisierung) | Masterplan R1 bis R7. CPA-01 („Autopilot ändert keine Policy“) entfällt wie A1 der Gegenprüfung; an seine Stelle tritt S1 |
| AGT-01 bis AGT-10 (Agenten, Skills) | Masterplan A1 bis A6; AGT-02, AGT-03, AGT-07 hier als S4 und S8 |
| INF-01 bis INF-18 (Provider, Infrastruktur) | Masterplan P1 bis P8; INF-06 bis INF-12 hier als S5 bis S7 |
| UI-01 bis UI-12 (Office) | UI-01 bis UI-06 und UI-08 bis UI-12 hier als S3, S5, S6; UI-07 mit R4 |

Nicht übernommen, wie schon in der Gegenprüfung: Dev-Adressen unter einer Produktionsdomain und Verwaltung unter `uguroezdamar.com/office` (ADR 0063, 0039), „Ausgewogen“ als Grundhaltung (G2), ein allgemeiner Infrastructure Manager mit Soll- und Ist-Abgleich für jede Art von Ressource (die Projektfabrik legt an, was ein Projekt braucht, und führt ein Inventar), die Schlange vor allem anderen (R4 bleibt nach R1 bis R3).

## 8. Was bewusst nicht passiert

- Kein neues Paket und kein neuer Dienst. Plugins sind ein Ordner in `apps/api`, bis ein zweiter Nutzer sie braucht (ADR 0017).
- Kein Umzug bestehender Zugangsdaten, solange ein Plugin sie dort lesen kann, wo sie liegen.
- Keine Ressource bei einem Anbieter ohne Eintrag im Inventar, und keine von einem Rechner aus: Angelegt wird über den Deploy-Workflow des Projekts.
- Kein Agent liest je den Wert einer Variable oder eines Zugangs.
- Keine zweite Verwaltungsoberfläche je App. Eine App meldet Module an (Masterplan O5), das Office zeigt sie.

## 9. Verwandte Dokumente

- [ADR 0071](../architecture/decisions/0071-account-project-app-connection.md): Entscheidung zu diesem Plan
- [ADR 0072](../architecture/decisions/0072-project-factory-and-state-after-deployment.md): Projektfabrik, Inventar, Abbau, OIDC für den Ablauf, Zustand nach einem Deployment (S7)
- [Masterplan Agentenplattform](platform-masterplan.md), [ADR 0070](../architecture/decisions/0070-one-platform-three-products.md)
- [ADR 0063](../architecture/decisions/0063-environments-and-urls-per-project.md) (Umgebungen), [ADR 0064](../architecture/decisions/0064-a-project-owns-repositories.md) (Repositories), [ADR 0065](../architecture/decisions/0065-project-variables-vault.md) (Tresor), [ADR 0067](../architecture/decisions/0067-autopilot.md) (Autopilot), [ADR 0068](../architecture/decisions/0068-installed-skills.md) (Skills)
- [Gegenprüfung des externen Audits](../architecture/external-audit-check-2026-12-06.md)
- [Video-Plan](video-studio-plan.md): Video Studio an der Plattform (Phase 5)
