# Masterplan Agentenplattform: drei Produkte, eine Infrastruktur

- **Stand:** 06.12.2026, geprüft gegen den Code auf `dev` (`09cbe14`) und den Live-Zustand von `api-dev` am selben Tag
- **Zweck:** Der eine Fahrplan für Agenten-Infrastruktur, Office und Anwendungen wie Video Studio: Zielbild, Bestand, Reihenfolge, Entscheidungen
- **Besitzer:** Owner (Ugur). Gepflegt bei jeder abgeschlossenen Phase und jeder Entscheidung aus Abschnitt 4
- **Entscheidung:** [ADR 0070](../architecture/decisions/0070-one-platform-three-products.md)
- **Vorrang:** Ersetzt als Fahrplan den [Masterplan Office](office-master-plan.md) vom 30.11.2026. Der bleibt als Verlauf und als genaue Beschreibung der gebauten Bausteine erhalten, ebenso die Teilpläne; Abschnitt 8 sagt, welcher ihrer Schritte in welche Phase gehört.

## 1. Jetzt

Es gibt genau einen Schritt unter „Jetzt“.

| Stand | Schritt | Was der Owner danach im Office auf dev sieht |
| --- | --- | --- |
| erledigt 06.12.2026 | **Phase 0: Bestandsaufnahme** (Abschnitt 3) | dieser Plan |
| **Jetzt** | **R1 Kein Tor ohne Weg** (Abschnitt 6, Phase 1). Kern auf dev seit 06.12.2026; offen: „Prüfung einrichten“, Tickets nur für Ugur, D1 | Ein Ticket, das heute auf „wartet auf dich“ stehen bleibt, geht nach einer Frist von selbst weiter oder wird mit Grund beendet, und das Nachbarticket läuft weiter |
| erledigt 06.12.2026 | **S1 Betriebsart und Merge-Tor** ([Strukturplan](structure-plan.md), Phase S; SD1 entschieden) | Ein Projekt in „Selbstständig“ mergt nach bestandener Prüfung von selbst und geht zum nächsten Ticket; in „Begleitet“ steht an jedem wartenden Ticket „Wartet auf deinen Merge“ (`tests/scenario-mode.test.ts`) |
| erledigt 06.12.2026 | **S2 Weckruf und Grund** ([Strukturplan](structure-plan.md)): R2 Weckruf nach Ereignis, R3 Grund für jedes Warten, Umplanen statt Backlog (`tests/scenario-wake.test.ts`) | Zwischen zwei Abläufen (Ziel → Plan → Sprint → nächstes Vorhaben) vergehen Sekunden statt bis zu 15 Minuten; an jeder freien Figur steht, worauf sie wartet |
| erledigt 06.12.2026 | **S3 Projektakte** ([Strukturplan](structure-plan.md)): eine Seite je Projekt, der Bereich gilt auch in den Einstellungen, jede Einstellung an einem Ort (`tests/office-scope.test.tsx`) | Wer ein Projekt wählt und die Einstellungen öffnet, sieht dieses Projekt, und im Kopf jeder Seite steht, was sie zeigt. Die Projektakte zeigt Betriebsart, Lagebild, Ziel und Adressen auf einen Blick |
| erledigt 07.12.2026 | **[Dauerbetrieb](dauerbetrieb-plan.md) D1 und D2:** eigener Grund je Rechnerplatz; Coder „Plattform-Modelle“ mit Modellzugang der Agenten-API, Kette Abo → Plattform-Modelle → Cloud (`tests/platform-models.test.ts`). Wirkt, sobald der Agent auf dem Rechner neu gestartet ist | Ein Rechner mit gesperrtem Abo nimmt Tickets weiter an; seine Figur nennt sonst den eigenen Grund und was ihn löst |
| erledigt 11.12.2026 | **Stillstand in video-studio behoben** (Live-Befund 11.12.2026, [Dauerbetrieb](dauerbetrieb-plan.md), Abschnitt 7): Python und Go im Container der Rechner (ADR 0042, Nachtrag „Toolchains“); ein Push der eigenen GitHub-App bewegt kein Ticket mehr, an dem ein Ablauf gearbeitet hat (`trace/rules.ts`); Tickets, die die Plattform selbst „in Arbeit“ zurückließ, und Sprint-Tickets, die auf ein zurückgelegtes warten, gehen ins Backlog und zum Planer (`workflow/orphans.ts`, `tests/stuck-work.test.ts`, `tests/git-rules.test.ts`) | video-studio meldet nicht mehr „Es läuft, was laufen kann“, während nichts läuft; Tickets in Python- und Go-Repositories können auf dem Rechner grün werden |
| vorgeschlagen 07.12.2026 | **[Dauerbetrieb](dauerbetrieb-plan.md) D3 bis D6** (D1, D2 erledigt), Plan: Kette der Konten je Rechner mit Modellzugang der Plattform, Rahmen statt Einzelfreigabe, Ziel mit Fortschritt, Dev-Adresse für bestehende Projekte. Konkretisiert R1, R3, R6, S4 und S7; Entscheidungen DE1 bis DE5 beim Owner | Mit gesperrtem Abo arbeiten beide Rechner weiter; Freigaben kommen je Sprint statt je Commit; jede Projektakte zeigt Fortschritt gegen das Ziel und einen Dev-Link |
| erledigt 06.12.2026 | **Nachprüfung gegen die Ausgangstexte** ([Strukturplan](structure-plan.md), Abschnitt 2.6) und [Video-Plan](video-studio-plan.md) für Phase 5 (Vorschlag) | Nichts Neues im Office. Was fehlt, steht jetzt mit Beleg und Schritt in den Plänen: sieben Lücken, zwei neue Entscheidungen (SD7, SD8), fünf zur Videoproduktion (MD1 bis MD5) |

## 2. Zielbild

**Leitsatz:** Nicht jedes Projekt bekommt seine eigene Agenten-Infrastruktur. Jedes Projekt bekommt eine eigene Konfiguration und ein eigenes Team auf derselben Infrastruktur. Automatisiert wird Arbeit, nicht Animation.

**Morgens:** Ugur öffnet das Office und sieht, dass seine Projekte über Nacht Fortschritt gemacht haben: gemergte Tickets, fertige Entwürfe, gerenderte Videos zur Freigabe. Er sieht nicht Agenten, die auf den nächsten Chat warten.

### Drei Produkte

| Produkt | Verantwortung | Heute |
| --- | --- | --- |
| **Agent Infrastructure** (Open Source, Phase 6) | Laufzeit, Agenten, Skills, Abläufe, Provider und Plugins, Projektkonfiguration, Ereignisse, Rechte, Verbrauch | `apps/api`, `apps/node-host`, Rechner-Teile von `tooling/cli` |
| **Agent Office** | Organisation, 3D-Welt, Management, Monitoring, Gespräche, Freigaben | `apps/office`, Verwaltung in `apps/portal` |
| **Anwendungen** | eigenes Team, eigene Abläufe, Skills und Arbeitsbereiche je Fachgebiet | Software (läuft), Video Studio (Phase 5) |

### Fünf Schichten

| Schicht | Inhalt | Stand am 06.12.2026 |
| --- | --- | --- |
| 5 Application Workspaces | Teams, Abläufe und Oberflächen-Module je Fachgebiet | nur Software; Rollen und Abläufe sind Dateien (`apps/api/definitions/`) |
| 4 Visual Control Center | Office: Welt, Inspector, Tafel, Gespräche, Verbrauch | gebaut, zeigt nur Ereignisse aus dem Backend; Leerlauf ist erkennbar Stimmung |
| 3 Agent & Workflow Engine | Rollen, Skills, Planung, Delegation, Ausführung, Review, Trigger, Scheduler, Gedächtnis | gebaut; Weckruf nur über Takt, Tore ohne Autopilot-Weg (Abschnitt 3) |
| 2 Provider & Plugin System | Modelle, Rechenleistung, Speicher, Browser, Git, Medien, externe Werkzeuge | Modelle (15 Anbieter), Coding-CLIs, MCP-Client; kein Vertrag für Fähigkeiten |
| 1 Platform Runtime | Host, Ereignisse, Persistenz, Rechte, Secrets, Schlange, Isolation | Ports mit Cloudflare- und Node-Adaptern; keine allgemeine Arbeitsschlange |

Begriffe (Agent, Mitarbeiter, Skill, Werkzeug, Fähigkeit, Provider, Ablauf, Ergebnis, Projektmanifest) stehen in ADR 0070, Abschnitt 3.

### Produktprinzipien

1. **Ziel statt Ticket.** Ugur sagt, was er erreichen will. Die Plattform leitet Plan, nötige Fähigkeiten, Team und Aufgaben ab und beginnt. Er legt keine 30 Tickets an.
2. **Autonomie statt Chat-Abhängigkeit.** Agenten nehmen Arbeit selbst auf, übergeben, prüfen und lösen Folgearbeit aus. Ein Gespräch ist ein Eingang, nicht der Motor.
3. **Sichtbarkeit statt Blackbox.** Jederzeit sichtbar: was gemacht wird, warum, von wem, was es verbraucht, was blockiert, welche Entscheidung Ugur braucht.
4. **Menschliche Kontrolle an den richtigen Stellen.** Ugur setzt Ziele, trifft die Entscheidungen, die nur er treffen darf, und prüft Ergebnisse. Er verteilt keine Arbeit.

## 3. Bestandsaufnahme (Phase 0, 06.12.2026)

Geprüft: der Code auf `dev` (`09cbe14`) in `apps/api`, `apps/node-host`, `apps/office` und `tooling/cli`, dazu der Live-Zustand von `api-dev` am 06.12.2026 gegen 09:30 (`GET /api/situation`, `/api/deliveries`, `/api/seats`, `/api/limits`, `pnpm ugur autopilot status --stage dev`). Befunde aus dem Code tragen den Pfad; die Zahlen von dev gelten für diesen Zeitpunkt.

### 3.1 Warum die Agenten untätig sind

Am Morgen des 06.12.2026 lief auf dev kein Ticket. Alle drei Arbeitsplätze (zwei Rechner, Cloud) waren frei, der Tagesverbrauch war 0 $, keine Grenze war erreicht. Die Ursachen, nach Wirkung geordnet:

| # | Ursache | Beleg | Wirkung auf dev |
| --- | --- | --- | --- |
| U1 | **Ein Ticket, das auf Ugur wartet, hält den ganzen Sprint an.** Solange ein Ablauf des Sprints auf `waiting_owner` steht, startet kein weiteres Ticket, auch keines ohne Abhängigkeit | `workflow/engine.ts`, `continueSprints` und `continueSprint` | `mein-neues-projekt` (Autonomie „Maximal“, Autopilot an) steht seit dem 05.12.2026, 15:16, mit 4 Tickets im Backlog |
| U2 | **Tore ohne Autopilot-Weg.** Der Autopilot übergeht Abnahmen von Tickets, blockierte Tickets und einzelne Freigaben und wartet nur (`hold`). Eine Übergabe der QA an den Owner nach zwei Nacharbeiten (`MAX_REWORK = 2`) und „nach 4 Runden nicht prüfbar fertig“ enden in `waiting_owner` ohne Frist | `work/autopilot-plan.ts` (`accept`, `unblock`, `approvals`), `workflow/delivery.ts`, `workflow/engine.ts` (`waitForOwner`) | drei Lieferungen warten seit dem 05.12.2026 auf Ugur: zwei, weil das Zielrepository kein Prüfskript hat, eine, weil die QA eine Messung am Handy verlangt, die nur Ugur machen kann |
| U3 | **Autopilot und Autonomie stehen standardmäßig auf Stillstand.** `project_autopilot.enabled` hat die Vorgabe 0, die Autonomie eines neuen Projekts „Manuell“. Der Autopilot geht einen Schritt je Projekt und Takt, nur am Ende der Wartung alle 15 Minuten (Node-Host: 30), nie nach einem Ereignis. Innerhalb eines Ablaufs geht es dagegen sofort weiter | `migrations/0075_autopilot.sql`, `policy/catalog.ts`, `maintenance.ts`, `wrangler.jsonc` (`*/15 * * * *`), `workflow/engine.ts` (`stepFinished`) | an in 2 von 6 Projekten; `video-studio` (Autonomie „Hoch“), `uguroezdamar`, `viralsync-io` und `albiononlinepro` tun nichts, bis Ugur klickt |
| U4 | **Ohne Ziel keine Arbeit.** Vier Projekte haben keine `PRODUCT.md`; ohne Autopilot entsteht sie nie, und ohne Ziel plant niemand | `work/situation.ts` (`goal`), `work/autopilot-plan.ts` (`plan` setzt `hasGoal` voraus) | `video-studio`, `viralsync-io`, `albiononlinepro` ohne Ziel; das Ziel von `uguroezdamar` wartet seit Tagen auf Freigabe |
| U5 | **Waisen.** Tickets stehen auf `qa`, ohne dass ein Ablauf läuft. Das Lagebild zählt sie als „läuft“, der Autopilot meldet „Es läuft, was laufen kann“ | Live: `Repoan-CLI` mit einem Ticket auf `qa` und ohne Lieferung; `mein-neues-projekt` MNP-6, MNP-7, MNP-8 | Repoan-CLI steht still und hält sich für beschäftigt |
| U6 | **Kein sichtbarer Grund.** Der Grund eines Wartens steht nur im Protokoll des Autopiloten (im Office nur unter *Einstellungen → Berechtigungen*) und in der Notiz eines Ablaufs. Die Anwesenheit kennt nur `idle`, `working`, `waiting`, `error` ohne Grund; das Lagebild holt das Office nicht ab | `office/activity.ts`, `office/presence.ts`, `work/situation.ts`, `AutopilotBlock.tsx` | Im Office sitzen freie Figuren in der Lounge, ohne dass man sieht, warum |
| U7 | **Planung erzeugt Arbeit, die nur Ugur tun kann**, ohne sie so zu kennzeichnen. Ein Untersuchungsticket verlangte Messwerte vom Gerät; die QA konnte es nie abnehmen | Lieferung zu UGR-11, drei Durchgänge | ein Ticket mit drei Durchgängen und drei QA-Läufen ohne Ergebnis |

**Nachtrag vom selben Tag:** Der [Strukturplan](structure-plan.md), Abschnitt 2.3, belegt drei weitere Ursachen. U8: Bei „Hoch“ endet jedes Ticket beim Merge durch Ugur, und abhängige Tickets und das Sprint-Ende warten darauf. U9: ein Ticket je Projekt zur selben Zeit. U10: Was in den Backlog zurückgeht, startet nicht von selbst wieder.

**Nachtrag vom 07.12.2026** (Live-Zustand von `api-dev` gegen 15:30, `GET /api/situation`, `/api/limits`, `/api/approvals`, `/api/seats`):

| # | Ursache | Beleg | Stand |
| --- | --- | --- | --- |
| U11 | **Freigaben belegen alle Plätze.** Ein Ablauf, dessen Schritt auf eine Freigabe wartet (Commit an CI, neue Abhängigkeit), zählte gegen die Obergrenze der Firma. Drei solche Schritte (RC-8, RC-10, UGR-11) hielten seit dem Vormittag alle drei Plätze; jedes andere Ticket stand auf „Wartet auf Kontingent“ | `work/limits.ts` (`capacityBlock`), `today.runningTickets: 3` bei 0 $ Verbrauch | **behoben 07.12.2026:** zählt nur, woran ein Schritt arbeitet; Bereiche zählen weiter (`tests/work-limits.test.ts`) |
| U12 | **Kein starkes Modell erreichbar.** Beide Rechner offline, für Anthropic kein Schlüssel, OpenRouter antwortet 402, Gemini ist für private Repositories gesperrt; übrig bleibt Llama 3.3 auf Workers AI, das für `planner-strong` unter der Mindestqualität liegt. Der Planer von `video-studio` hängt daran, und die Umsetzungen der Entwickler sind unbrauchbar (Prüfskript `echo "Check"`, vier Runden ohne Commit) | Notiz des Vorhabens „Nächster Meilenstein“ in `video-studio`, `machinesOnline: 0` | **teils behoben 07.12.2026:** Rechner verbunden, der Entwurf von `video-studio` lief darauf durch. Ein Anthropic-Schlüssel folgt (U13). `repoan-cli` arbeitet nur auf dem Rechner (`local-only`), damit kein Gemini-Ergebnis mehr gemergt wird |
| U13 | **Ein Abo reicht nicht für Owner und Projekte.** Das Claude-Abo stieg an einem Nachmittag von 58 auf 73 % der Woche, fast nur durch die Sitzungen des Owners; danach warteten alle sieben Tickets bis zum nächsten Tag auf Kontingent, auch bei `local-first`, weil ein zurückgehaltenes Ticket nie in die Cloud ging (ADR 0059, Z2) | `/api/usage/quota`, Wartegrund „Anteil für Tickets verbraucht“ an jedem Ticket | **Regel geändert 07.12.2026:** Bei `local-first` übernimmt die Cloud, wenn ein starkes API-Modell mit Schlüssel erreichbar ist (`nodes/placement.ts`, `tests/plan-gate.test.ts`). Statt eines Anthropic-Schlüssels gilt seit dem Abend U14. Vorrang hat nur `video-studio` |
| U14 | **Gratis-Modelle lagen ungenutzt.** Schlüssel für Gemini, NVIDIA und OpenRouter waren hinterlegt, aber die Modellwahl stand auf „manuell“ mit festen Ketten, und fünf Rollen hatten ein festes Modell: Entwickler und Assistent Llama 3.3, Product Owner, Tech Lead und QA DeepSeek. Ein festes Modell umgeht die Mindestqualität; daher kamen die unbrauchbaren Umsetzungen. Private Projekte sperrten zudem jeden Anbieter, der Eingaben auswerten darf | `/api/agents/:id/settings`, `/api/models/routing`, Versuchsliste der Fehler in `video-studio` | **eingestellt 07.12.2026, Entscheidung des Owners „erst alles kostenlos“:** Modellwahl „nur kostenlos“ ohne bezahlten Ersatz, Vorrang „ausgewogen“ (mit „Qualität“ fielen Kimi K2 und Qwen3 Coder knapp unter die Schwelle des Planers); keine festen Modelle mehr in den Rollen; `video-studio` mit Datenrichtlinie `open`, die anderen privaten Projekte bleiben geschützt. Das Claude-Abo auf dem Rechner bleibt erste Wahl für Planung und Tickets. Dazu behoben: Ein stillgelegtes Modell (NVIDIA, Qwen3 Coder 480B, 410) und eine Zeitüberschreitung sperrten den ganzen Anbieter für den Schritt, sodass Kimi K2 nie versucht wurde; jetzt sperren nur Fehler des Kontos (Rate-Limit, Ausfall) einen Anbieter (`models/router.ts`, `tests/api-model-routing.test.ts`). Die Pro-Modelle von Gemini haben in der kostenlosen Stufe kein Kontingent (429) |
| U15 | **Auch mit „nur kostenlos“ scheiterte jeder Schritt.** Nach U14 endeten von 18:40 bis 19:20 Uhr alle Schritte von Entwickler, DevOps und Designer mit „All models … failed“ (71 Fehler am 07.12.); VS-11 stand bei Durchgang 12. Drei Fehler im Code: (1) Gemini 3 verlangt die Gedanken-Signatur jedes Werkzeugaufrufs zurück, der Adapter ließ sie fallen, also 400 ab dem zweiten Schritt (DeepSeek ebenso mit `reasoning_content`); (2) die Limits von Gemini gelten je Modell, aber zwei 429 von Modellen ohne freies Kontingent sperrten den ganzen Anbieter, sodass die Flash-Modelle nie versucht wurden; (3) Live-Modelle, die nur über WebSocket sprechen, standen in der Auswahl. Dazu listete jede Fehlermeldung über 400 Modelle | `/api/events` von api-dev, Typ `error`, Versuchslisten | **behoben 07.12.2026:** Signatur und Begründung werden je Anbieter in `raw` gespeichert und zurückgegeben, fremde Aufrufe bekommen Geminis Platzhalter (`models/openai-compatible.ts`); `limitsPerModel` für Gemini, ein 429 mit `limit: 0` zählt als „nicht verfügbar“ (24 h); Live-Modelle aus `isChatModel`; Fehlermeldungen zählen ausgelassene Modelle (`summarizeAttempts`). Tests in `tests/api-model-wire.test.ts`, `tests/api-model-routing.test.ts`. **Nachgezogen 07.12.2026:** Scheitern alle Modelle nur an Limits, Ausfällen oder Zeitüberschreitungen, meldet der Router „ausgelastet“ mit der Zeit bis zum ersten freien Modell (`MODELS_BUSY`, 5–60 min, `models/port.ts`). Der Ablauf parkt den Schritt dann bis dahin (`workflow_waits.not_before`, Migration 0083), statt ihn sofort zu wiederholen; der 5-Minuten-Takt setzt ihn fort. Ein Warten zählt nicht als gescheiterte Runde; erst nach 12 Wartezeiten in Folge entscheidet Ugur (`waitForModels` in `workflow/engine.ts`). Das Office zeigt „wartet auf ein freies Modell (ca. N min)“ statt eines roten Fehlers (Ereignis `models_busy`). Test in `tests/delivery-workflow.test.ts` |
| U16 | **Die Modelle wurden für Fehler der Modellauswahl bestraft.** Von 30 gescheiterten Umsetzungen der letzten drei Tage endeten 29 mit „Das Modell hat nicht geantwortet: All models … failed“. Jeder dieser Schritte zählte als „failed“ gegen die Modelle, die vorher darin geantwortet hatten. Kimi K3.1 Pro fiel so von 0,85 auf 0,66, Mistral Large von 0,80 auf 0,70 und Nemotron Ultra von 0,80 auf 0,72. Damit lagen sie unter der Mindestqualität des Entwicklers (0,77 bei T3), es blieben weniger Modelle übrig, und noch mehr Schritte endeten so. Dazu verwarf der Autopilot einen ganzen Sprint-Rückblick, weil eine Begründung 340 statt höchstens 300 Zeichen hatte (`skip_review`) | `/api/quality?days=3` (misses), `/api/models/health` (quality gegen qualityPrior) von api-dev | **behoben 07.12.2026:** Ein Schritt, den die Modellauswahl beendet hat, ist kein Urteil über die Modelle; er wird gesehen, aber niemandem angerechnet (`cutOffByRouting` in `models/feedback.ts`). Was vorher so gezählt wurde, nimmt die Wartung einmal zurück (`forgiveCutOffSteps`). Zu lange Texte im Rückblick-Patch werden gekürzt statt abgelehnt (`workflow/review.ts`). Tests in `tests/api-model-feedback.test.ts` und `tests/plan-review.test.ts` |
| U17 | **Ugur gab Pull Requests frei, die nur scheitern konnten.** UGR-11 bat zweimal um die Freigabe eines Pull Requests, ohne dass es den Branch gab: Der Commit war nie gemacht. Beide Freigaben endeten mit „Den Branch … gibt es nicht“. Danach erzeugte ein zweiter Lauf desselben Gesprächs mit genau denselben Argumenten eine zweite Karte für denselben Pull Request: Die Sperre gegen Wiederholungen galt nur innerhalb eines Laufs | `/api/events` (`approval_decided` mit `ok: false`), `/api/approvals` von api-dev | **behoben 07.12.2026:** Werkzeuge haben neben `check` und `already` die Prüfung `blocked`: Sie liest vor der Policy, ob der Aufruf schon gehen kann (`tools/port.ts`, `runtime/loop.ts`). Ein Pull Request ohne Branch geht mit dem Grund an das Modell zurück, außer ein Commit auf diesen Branch wartet in diesem Gespräch noch auf Freigabe (`commitWaitingFor` in `tools/github.ts`). Fragt das Gespräch dasselbe noch einmal, bekommt es die offene Freigabe zurück statt einer neuen (`openApprovalFor` in `runtime/thread-runtime.ts`). Tests in `tests/api-agent-loop.test.ts` und `tests/approval-preview.test.ts` |
| U18 | **Keine Lieferung wurde mehr abgenommen, weil die Prüfung an der Technik scheiterte.** In drei Tagen wurde keiner von rund 100 Umsetzungsschritten abgenommen und kein QA-Urteil bestand; 17 Agenten-PRs blieben offen, 7 davon bei GitHub grün. Drei Fehler: (1) `code_verify` prüfte auf dem Rechner, auch wenn die CI des Repositories auf dem Commit schon grün war; dort brach `pnpm install` nach 5 Minuten ab. (2) War der Rechner belegt („Der Node bearbeitet schon einen Auftrag“), galt das als roter Lauf des Commits und wurde eine Stunde lang wiederverwendet; der Agent suchte Fehler im Code, die es nicht gab. (3) Der Weg über die CI speicherte keinen Commit, also fand weder der Merge noch die QA je einen grünen Lauf auf dem Head; abgebrochene Doppelläufe zählten zudem als rot | `/api/quality?days=3`, `/api/events` (`code_verified`, `sandbox_run`), `gh pr view` je Repository von api-dev | **behoben 07.12.2026:** Hat die eigene CI (GitHub Actions) auf dem Commit gelaufen, entscheidet sie, mit Commit-SHA; Rechner und Workstation prüfen nur Repositories ohne CI-Lauf (`tools/verify.ts`). Je Check zählt der neueste Lauf (`latestRuns`), ein Review-Bot allein ist keine CI (`hasActions`). Ein belegter Rechner gibt den Lauf an den nächsten Weg ab; was der Rechner nicht zu Ende brachte (Quelle, Zeit), heißt `unavailable` statt rot und wird nicht gespeichert (`nodes/executor.ts`, `workflow/engine.ts`). Auf dem Rechner liegt `node_modules` jetzt auf einem leeren Docker-Volume je Auftrag statt im vom Windows-Rechner eingebundenen Ordner: `pnpm install` von video-studio dauerte über 10 Minuten, jetzt 21–34 s (`withModulesVolume` in `tooling/cli/src/commands/node-job.ts`, auch für die Prüfung des Entwicklers). Tests in `tests/api-verify.test.ts` und `tests/node-executor.test.ts`. **Offen:** VS-9s Prüfskript ruft `git ls-files`; ein Auftrag auf dem Rechner bekommt die Quelle ohne `.git`, also nur in der CI grün. **Nachgezogen 07.12.2026, live gefunden:** Nach dem neuen Anlauf war VS-8 über die CI grün, die QA fand alle Kriterien erfüllt, und trotzdem wurde ihr „bestanden“ zu „braucht Ugur“. `repo_check_status` lieferte auch den von `concurrency` abgebrochenen älteren Lauf desselben Jobs (zählte als rot), und der Reviewer fragte mit dem kurzen SHA, die Auswertung verglich aber mit dem vollen Head. Jetzt liefert `repo_check_status` je Check nur den neuesten Lauf und den vollen Commit (`commit`); die Auswertung vergleicht den, wertet `skipped`/`neutral` wie `code_verify` und lässt Checks eines anderen Commits nicht als rot gelten (`runtime/task-outcome.ts`). Test in `tests/qa-evidence.test.ts` |

**Was nicht die Ursache ist:** Budgets und Grenzen (0 $ von 10 $, 0 von 3 Tickets), die Rechner (online, frei) und die Laufzeit selbst. Wo Arbeit ankam, lief sie: Am 03.12.2026 wurden in einer Stunde sechs Tickets gemergt.

**Folge:** Der größte Hebel ist kein neuer Baustein, sondern dass jeder Wartezustand eine Frist, eine Regel und einen sichtbaren Grund bekommt und dass ein Stillstand nicht mehr den ganzen Sprint anhält. Das ist Phase 1, R1 bis R5.

### 3.2 Stand je Auditbereich

| Bereich | Frage | Befund |
| --- | --- | --- |
| Agent Runtime | Starten Agenten selbst Folgeaufgaben? | Ja, innerhalb eines Ablaufs sofort (Umsetzung → QA → Merge → nächstes Ticket des Sprints, `stepFinished`, `continueSprintOf`) und über den Autopiloten zwischen Abläufen, dort nur im Takt (U3). Rollen ohne Ablauf: Tech Lead und Scrum Master (nur über `delegate` erreichbar) |
| Orchestrierung | Planung, Delegation, Reviews zuverlässig? | Planung, Rückfragen, Plan-Freigabe, Sprints, QA mit Nacharbeit und Merge sind gebaut und mit Szenario-Tests belegt (`tests/autopilot.test.ts`, `tests/scenario-*.test.ts`). Schwach: Abbruch in `waiting_owner` (U2) und Sprint-Stopp (U1) |
| Task System | Werden Aufgaben automatisch erkannt und verteilt? | Bereite Tickets eines aktiven Sprints ja; sonst nur über Autopilot oder Klick. Keine allgemeine Schlange mit Lease auf Cloudflare; die Wege sind verstreut (Sprint, Autopilot, Handstart, Regressionsrunde) |
| Scheduler | Was weckt Agenten? | Cron alle 15 Minuten (`maintenance.ts`: Zeitlimits, Freigaben, Sprints, Git-Abgleich, Eingang, Autopilot), Webhooks von GitHub, Antworten der Rechner, Gespräche. Kein Weckruf nach Ende eines Ablaufs für den Autopiloten |
| Memory | Was wird langfristig gespeichert? | Arbeitsgedächtnis je Mitarbeiter und Projekt mit Fassungen, Projekt-Notizen, Wissensindex mit Volltext, Vektoren und Reranker, Wissensgraph aus Bestandsdaten (ADR 0037, 0056, 0069). Kein Erfahrungswissen je Projekt („was funktioniert“); auf dem Node-Host keine Vektoren |
| Skills | Wie definiert, geladen, ausgeführt? | Acht eingebaute Skills als `SKILL.md`, Bindung an Rolle, Schritt und Projektprofil; installierbare Skills per URL, auf Commit und Hash eingefroren, deterministisch geprüft (ADR 0068). Installierte Skills werden noch nie zur Laufzeit geladen (O7c offen). Es fehlen Ein- und Ausgabeschema, benötigte Fähigkeiten, Werkzeugrechte und Tests je Skill |
| Provider | Welche Adapter funktionieren? | Ports `Sql`, `KeyValue`, `Blob`, `ActorState`, `VectorIndex`, `Inference`, `InfraUsage`, `Background` (`platform/ports.ts`), dazu `ThreadStore`, `Scheduler`, `Workflow`, `Workstation`, `NodeSession`, `Model`. Adapter für Cloudflare und Node; auf Node ohne Vektoren und ohne Inferenz. **Es fehlen** ein `SecretPort` und ein `GitPort` (GitHub wird direkt gerufen) und jede Form von Fähigkeit oder Provider-Katalog. 15 Modellanbieter mit Gesundheit, Kosten und Datenrichtlinie; drei Coding-CLIs; MCP-Client mit Rechten je Rolle, aber ohne Version, Gesundheitsprüfung oder Kostenmeldung je Server |
| Office | Sind gezeigte Zustände echt? | Arbeit, Warten, Fehler und Übergabe kommen aus Ereignissen des Backends (ADR 0047, `office/activity.ts`). Pausen in Lounge und Forum rechnet der Browser aus Uhrzeit und ID (`world/simulation.ts`, `world/routine.ts`); sie sind Stimmung, keine Behauptung über Arbeit. Es fehlt der Grund des Wartens (U6) |
| Video Studio | Welche Schnittstellen fehlen? | Alle fachlichen: keine Rollen, Abläufe oder Skills für Medien, keine Ergebnisart außer Code, Plan, Urteil, Notiz, Ziel, Patch und Entwurf (`scripts/definitions.ts`), kein Speicher für Ergebnisse (`BlobPort` dient nur Skill-Bündeln), kein Medien-Code außer FFmpeg im Image der Stimme auf Modal. Lieferung endet fest im Squash-Merge eines Pull Requests (`workflow/complete.ts`). Das Video Studio selbst ist eine eigene lokale Anwendung mit eigener Auftragsverarbeitung; Bestand und Brücke stehen im [Video-Plan](video-studio-plan.md) |
| Sicherheit | Sind Agenten, Projekte, Plugins und Secrets isoliert? | Mandanten-Wächter über rund 40 Tabellen, statisch getestet (`tenancy.ts`, `tests/api-tenancy.test.ts`). Policy mit vier Stufen, neun Aktionsklassen, drei davon hart, mit Protokoll (`policy/`). Code läuft im Container ohne Internet (Cloud) oder in Docker mit begrenztem Netz (Rechner). Der Tresor je Projekt (ADR 0065) ist seit 06.12.2026 gebaut: Werte je Projekt und Stufe verschlüsselt, kein Modell und kein Agent liest sie (Wächter-Test). **Offen:** Schlüssel von Modellen und MCP-Servern sind je Mandant verschlüsselt, aber nicht je Projekt |

### 3.3 Was für ein eigenes Open-Source-Repository fehlt

- `apps/api` importiert kein Workspace-Paket und hängt nur an `@anthropic-ai/sdk` und `zod`: Es lässt sich herauslösen.
- `apps/node-host` greift über relative Pfade in `apps/api/src`; das wird ein Paket oder bleibt im selben Repository.
- `apps/office` hängt an `@ugur/core` und `@ugur/ui`; beide gehen mit oder werden veröffentlicht.
- Die Rechner-Teile der CLI (`tooling/cli/src/coders`, `src/egress`, `commands/node-*`) hängen an keinem Paket.
- Festwerte des Owners müssen heraus: Standard-Repository und GitHub-Konten im Node-Host, die Schema-Adresse unter `api.uguroezdamar.com`, deutsche Prompts und Texte.
- Es gibt keine `LICENSE`; `package.json` nennt ISC, alle Pakete sind privat.

## 4. Entscheidungen

### Getroffen am 06.12.2026 (ADR 0070)

| # | Frage | Entscheidung |
| --- | --- | --- |
| G1 | Was wird das Open-Source-Projekt? | Universelle Agentenplattform mit Laufzeit, Plugins, SDK und Office |
| G2 | Wie autonom? | Hoch, innerhalb fester Grenzen. Jedes Tor hat einen Autopilot-Weg; beim Owner bleiben Release nach `main`, Produktion, CI/CD, Secrets, neue Repositories, Veröffentlichen nach außen und Geld |
| G3 | Wie veröffentlicht Video Studio? | Je Kanal einstellbar. Vorgabe: Produktion automatisch, Veröffentlichung nach Freigabe; ein freigegebener Redaktionsplan kann sie je Kanal ersetzen |
| G4 | Lizenz | Apache-2.0, festgelegt mit der Veröffentlichung |
| G5 | Eigenes Repository | erst in Phase 6, wenn Video Studio die Schnittstellen wirklich benutzt |
| G6 | Neue Laufzeit, Temporal, Kubernetes, fremdes Agenten-Framework? | Nein. Begriffe übernehmen, eigene Laufzeit behalten (wie Masterplan Office, Abschnitt 4) |
| D2 | Frist, nach der ein Tor ohne Antwort weitergeht (mit R1 entschieden) | 30 Minuten für Rückfragen (wie bisher), 2 Stunden für jedes Ticket, das auf Ugur wartet: übergebene QA, „nicht prüfbar“, blockiert. Danach letzte Runde, dann zurück in den Backlog (ADR 0067, Nachtrag) |

Die Vorgaben G2 und G3 sind die Empfehlung, die Ugur am 06.12.2026 übernommen hat. Er kann sie jederzeit ändern; dann ändert sich hier die Zeile und, wo nötig, ADR 0070.

### Offen

| # | Frage | Empfehlung | Wann |
| --- | --- | --- | --- |
| D1 | Autopilot je Projekt standardmäßig an? | Ja für neue Projekte und für `video-studio`, `Repoan-CLI` und `mein-neues-projekt`; aus für `uguroezdamar`, `viralsync-io` und `albiononlinepro`, bis Ugur dort ein Ziel nennt. Ohne Ziel plant der Autopilot nichts Eigenes, er erarbeitet zuerst das Ziel | mit R1 |
| SD1 bis SD6 | Betriebsart mit Merge nach `dev`, Portal-Seiten, Betriebsart neuer Projekte (ersetzt D1), Namen in der Oberfläche, API von ViralSync, Umbenennung im Code | siehe [Strukturplan](structure-plan.md), Abschnitt 5 | mit S1 und S3 |
| SD7, SD8 | Rangfolge zwischen Projekten; was nach einem gescheiterten Dev-Deployment geschieht | siehe [Strukturplan](structure-plan.md), Abschnitt 5 | mit S4 und S7; SD8 gebaut 07.12.2026 |
| MD1 bis MD5 | Videoproduktion: welche zuerst, Brücke zum Video Studio, Ablageort der Medien, Bestätigungen vor dem Rendern, Geldrahmen | siehe [Video-Plan](video-studio-plan.md), Abschnitt 6 | vor M1 |
| D3 | Name des Produkts | „Agent Office“ als Arbeitsname; der endgültige Name vor Phase 6, nach Prüfung von Marken und Paketnamen | Phase 6 |
| D4 | Wo rendert Video Studio? | Lokal auf den Rechnern (FFmpeg, Remotion im Container), Modal als zweiter Provider für GPU-Arbeit; Cloudflare nicht für Rendering | Phase 3 |
| D5 | Welche Plattformen außer YouTube? | Erst YouTube über die offizielle Data API; weitere erst nach einem Kanal, der läuft | Phase 5 |

## 5. Was bleibt, was ruht

| Teil | Entscheidung |
| --- | --- |
| Agenten-API als Kern hinter Ports, Cloudflare als erster Host | bleibt |
| Node-Host und Postgres-Dialekt (ADR 0045) | bleibt, wird in Phase 6 der Weg zum Selbsthosten; bis dahin eingefroren wie bisher |
| Policy-Engine, SQL-Ablauf-Engine, Verbrauchsbuch, Autopilot | bleibt, wird in Phase 1 ausgebaut |
| Rechner mit Coding-CLIs (ADR 0042, 0052) | bleibt; Rechner werden in Phase 3 allgemeine Rechenleistung (auch Rendern) |
| Office-Welt, Inspector, Sprechblasen, Stimme | bleibt; neue Welt-Arbeit erst in Phase 4 |
| Stimme vom Server (V1 bis V4), Gespräch mit Haru (G1 bis G7) | ruht bis nach Phase 2; gebaut ist genug zum Sprechen |
| Projektfabrik (B2 bis B7) | ruht bis Phase 3; sie braucht Provider für Repository, Umgebung und Secrets |
| Wissen W3 bis W7 | W3 (Code-Graph) in Phase 2, der Rest nach Messung (ADR 0069) |
| Mandanten für Fremde (ADR 0032, Stufen 3 und 4) | ruht bis Phase 6; `tenant_id` und der SQL-Wächter bleiben |
| Englische Oberfläche (S5) | in Phase 4, weil ein Open-Source-Office englisch sein muss |

## 6. Phasen

Jede Phase endet auf `dev` mit grünem `pnpm check`, einem Szenario-Test, der die Abnahme in Sekunden beweist, und einer Abnahme, die Ugur im Office sieht. Jede Phase ab 2 besteht vorher die Regressionsrunde (Audit 02.12.2026, Schritt 1) ohne Verschlechterung.

### Phase 1: Laufzeit, die von selbst arbeitet

**Ziel:** Ein Agent im Leerlauf, für den es passende offene Arbeit gibt, bleibt nicht im Leerlauf. Und keiner startet ohne Arbeit, nur damit das Office beschäftigt aussieht.

| Schritt | Inhalt | Abnahme |
| --- | --- | --- |
| **R1 Kein Tor ohne Weg** | Ein Ticket, das auf Ugur wartet, hält nur noch die Tickets an, die von ihm abhängen, nicht mehr den ganzen Sprint (U1). Jeder Zustand „wartet auf Owner“ bekommt eine Frist und eine Regel, was danach geschieht (ADR 0067: jedes Tor braucht einen Weg, den der Autopilot gehen kann). Übergabe der QA an den Owner: nach Frist abnehmen, wenn die Prüfung grün ist und nur Hinweise offen sind, sonst eine letzte Nacharbeit mit dem Befund, sonst beenden mit Grund. Umsetzung „nach 4 Runden nicht prüfbar“: ein vorgeschaltetes Ticket „Prüfung einrichten“ statt Stillstand. Blockierte Tickets: Grund an den Planer, der umplant oder streicht. Ein Ticket, das nur Ugur erledigen kann (Messung am Gerät), wird als solches geplant und blockiert keine Abhängigen | Szenario-Test: drei der heutigen Stillstände (Abschnitt 3) laufen ohne Klick weiter oder enden mit Grund; im Office sieht Ugur die Entscheidung im Protokoll des Autopiloten |
| ↳ Stand 06.12.2026 | **Gebaut:** Ein wartendes Ticket hält nur seine Abhängigen an. Nach 2 Stunden gibt der Autopilot dem Ticket eine letzte Runde mit dem Grund (ein schneller Ablauf geht stattdessen an das Team); kommt es wieder zu Ugur, geht es mit seinen Abhängigen zurück in den Backlog und aus dem Sprint, der dann abschließen kann (ADR 0067, Nachtrag; `tests/autopilot-settle.test.ts`). Seit S2 plant der Planer ein beiseitegelegtes Ticket sofort neu ein: Der Rückblick des Vorhabens startet mit dem Grund im Auftrag, und ein Sprint, der dadurch leer wird, schließt (`replanAside`; `tests/scenario-wake.test.ts`). **Offen:** vorgeschaltetes Ticket „Prüfung einrichten“; Planung legt Tickets, die nur Ugur erledigen kann, als solche an; QA-Übergabe nach Frist abnehmen, wenn die Prüfung grün ist; D1 | Live auf api-dev: die Stillstände in `mein-neues-projekt` gehen nach der Frist weiter oder enden mit Grund |
| **R2 Weckruf nach Ereignis** | Innerhalb eines Ablaufs startet der nächste Schritt schon heute sofort (`stepFinished` → `advance`). Zwischen Abläufen geht nur der Autopilot weiter, und der nur im Takt. Endet ein Ablauf, wird ein Ziel, Plan oder Rückblick fertig oder schließt ein Webhook ein Ticket, ruft die Plattform den Autopiloten des Projekts sofort auf (ADR 0067, „Nicht entschieden“). Der Takt bleibt Fangnetz | Vom freigegebenen Ziel bis zum ersten laufenden Ticket vergehen Minuten statt Stunden |
| ↳ Stand 06.12.2026 | **Gebaut, Vorstufe:** Der Cron läuft alle 5 statt 15 Minuten; zur Viertelstunde die ganze Wartung, dazwischen nur Aufräumen und Autopilot (`maintenance.ts`, `clockWork`; ADR 0067, Nachtrag). Ein Glied der Kette wartet höchstens 5 Minuten. **Gebaut 06.12.2026 (S2):** Endet ein Ablauf oder wartet er auf eine Freigabe, merkt die Engine das Projekt vor (`work/wake.ts`, `requestWake`); am Ende des Ereignisses läuft der Autopilot dieses Projekts sofort (`wakeAutopilot`: nach einem fertigen Schritt, nach jeder schreibenden Anfrage, nach einer GitHub-Zustellung, nach dem Wählen der Betriebsart), bis zu drei Schritte in Folge. Sperre, Protokoll und Circuit Breaker sind die des Takts; der Takt bleibt Fangnetz (ADR 0067, Nachtrag) | `tests/scenario-wake.test.ts`: Betriebsart gewählt → Vorhaben geplant → Plan freigegeben → erstes Ticket läuft, ohne Takt. Auf api-dev mit einem echten Projekt noch nicht gemessen |
| **R3 Grund für jedes Warten** | Je Mitarbeiter, Platz, Ticket und Projekt ein maschinenlesbarer Grund: wartet auf Owner, auf Kontingent, auf Abhängigkeit, außerhalb des Betriebsfensters, Autopilot aus, kein Ziel, nichts zu tun. Im Lagebild, in `GET /api/seats` und an der Figur im Office | Jede freie Figur zeigt beim Überfahren ihren Grund; „nichts zu tun“ erscheint nur, wenn es stimmt |
| ↳ Stand 06.12.2026 | **Gebaut, Teil:** Wartet ein Ablauf auf Ugur, trägt das Lagebild die Notiz des Ablaufs (`stuck`) als Grund, und der Autopilot nennt sie, solange das Ticket noch Ugurs ist (`tests/stuck-work.test.ts`). **Gebaut 06.12.2026 (S2):** Neun Gründe mit Code, Kurzform und Satz (`work/reason.ts`): wartet auf dich, auf Kontingent, auf eine Abhängigkeit, außerhalb des Betriebsfensters, Autopilot angehalten, Betriebsart „Aus“, kein Ziel, nächster Schritt folgt, nichts zu tun. Das Lagebild nennt ihn je Projekt (`waiting`), je Ticket (`waits`) und für die Firma (`idle`); `GET /api/seats` je bereitem Platz (`idle`). Bei eingeschaltetem Autopiloten ist es dessen eigenes Urteil aus dem letzten Durchgang (`project_autopilot.last_reason`). Im Office steht der Grund an der freien Figur unter dem Zeiger, im Team-Menü und im Inspektor | `tests/wait-reason.test.ts`, `tests/office-reasons.test.ts`; im Browser unter `/lab` hell und dunkel geprüft, die angemeldete Seite noch nicht |
| **R4 Schlange mit Lease** | Eine Arbeitsschlange für alles, was ein Agent oder Rechner aufnimmt (Ticket, Planungsschritt, Prüfung, Indexlauf), mit Lease, Wiederholung mit Abstand und totem Briefkasten. Sie ersetzt die verstreuten Wege (Sprint-Start, Autopilot-Zug, Handstart) als einzige Quelle für „was ist dran“ | Ein abgebrochener Auftrag erscheint nach Ablauf der Lease wieder; nach drei Fehlschlägen steht er im toten Briefkasten mit Grund, sichtbar im Office |
| **R5 Zustand ohne Waisen** | Ein Ticket auf `qa` oder `in_progress` ohne laufenden Ablauf wird beim Takt erkannt und zurückgeholt (heute: vier solche Tickets auf dev). Ebenso ein Schritt, dessen Eintrag in `workflow_waits` gelöscht wurde, bevor er startete (`takeWait` löscht vor `startStep`) | Szenario-Test; `pnpm ugur autopilot status` meldet keine Waisen mehr |
| ↳ Stand 06.12.2026 | **Gebaut für `qa`:** Abbrechen schickt ein Ticket ins Backlog (`cancelWorkflow`; das Beiseitelegen von R1 bewegt es selbst, `keepTicket`). Ein Ticket auf `qa` ohne offenen Ablauf und ohne laufende Prüfung geht nach einer ruhigen Stunde ins Backlog (`workflow/orphans.ts`, bei jedem Takt). **Bewusst nicht für `in_progress`:** dorthin bewegt auch Git Tickets für Arbeit außerhalb der Plattform (`trace/rules.ts`); ein Waise dort braucht ein zweites Merkmal. **Offen:** `workflow_waits` vor `startStep`, Meldung in `autopilot status` | — |
| **R6 Zuweisung nach Fähigkeit und Auslastung** | Der Verteiler wählt den Mitarbeiter nach Rolle, Skills, freier Kapazität und Kontingent, nicht nach fester Rolle je Schritt. Warten mehrere Projekte auf einen Platz, entscheidet eine Rangfolge, die Ugur setzt, nicht die Kennung des Projekts (SD7) | Zwei Tickets verschiedener Art laufen gleichzeitig bei zwei passenden Mitarbeitern |
| **R7 Tagesbericht** | Je Projekt, was in 24 Stunden geschah und was Ugur entscheiden muss (O9 des Orchestrierungsplans), ohne Modell aus Ereignissen | Morgens eine Karte im Office: geliefert, wartet auf dich, verbraucht |

**Abnahme der Phase:** Drei Projekte mit Autopilot arbeiten 48 Stunden ohne Klick. Am Ende gibt es gemergte Tickets, kein Ticket ohne Grund im Wartezustand, und der Tagesbericht stimmt mit dem Protokoll überein.

### Phase S: Struktur (Konto, Projekt, App, Umgebung, Verbindungen)

Eingefügt am 06.12.2026 ([ADR 0071](../architecture/decisions/0071-account-project-app-connection.md), vorgeschlagen). Sie beginnt mit S1 neben dem Rest von Phase 1 und zieht aus den Phasen 2 bis 4 vor, was eine neue App braucht, um ohne Handarbeit zu entstehen. Inhalt, Stellen im Code und Abnahme je Schritt stehen im [Strukturplan](structure-plan.md), Abschnitt 4.

| Schritt | Inhalt | Zieht vor |
| --- | --- | --- |
| S0 Zweige | alles nach `dev`, nur `main` und `dev` bleiben | erledigt 06.12.2026 |
| S1 Betriebsart und Merge-Tor | eine Wahl je Projekt: Aus, Begleitet, Selbstständig | R1 (Rest), U8 |
| S2 Weckruf und Grund | Aufruf nach Ereignis, Grund für jedes Warten, Umplanen statt Backlog | R2, R3; erledigt 06.12.2026 |
| S3 Projektakte | eine Seite je Projekt, der Bereich gilt überall, jede Einstellung an einem Ort | O7; erledigt 06.12.2026 |
| S4 Besetzung | Team je Projekt, Rolle mehrfach besetzbar | A5, R6 |
| S5 Tresor | Variablen je Projekt und Stufe (ADR 0065) | P6, Projektplan P3 und P4; erledigt 06.12.2026 |
| S6 Verbindungen | Plugin-Vertrag, alle Anschlüsse auf einer Seite, Bindung je Projekt und Fähigkeit, Klassen `publish`, `secrets`, `spend` und `infra` | P1 (Katalog), P2, P8; erledigt 07.12.2026 |
| S7 Projektfabrik | neues Projekt mit Repository, Dev-Adresse und Variablen aus dem Office; ein gescheitertes Dev-Deployment hält die Merges an | Projektfabrik B2 bis B7, Umgebungen E6 für neue Projekte; gebaut 07.12.2026, der erste echte Lauf steht aus ([ADR 0072](../architecture/decisions/0072-project-factory-and-state-after-deployment.md)) |
| S8 Skills zur Laufzeit | installierte Skills werden geladen, Zuordnung Rolle, Projekt, Besetzung | A3 |
| S9 Apps verbinden | Ergebnis von Video Studio über ViralSync einplanen | A2, P5 |
| S10 Aufräumen im Kern | doppelte Tabellen und Seiten weg, `nodes/` wird `machines/` | Projektplan P6, Umgebungen E8 |

**Abnahme:** Aus einem Satz im Office entsteht ein Projekt mit Repository, laufender Dev-Adresse, Variablen und Team; es arbeitet in „Selbstständig“ über Nacht bis zu gemergten Tickets, und jede seiner Einstellungen steht in seiner Projektakte.

### Phase 2: Universelle Agenten, Skills und Abläufe

| Schritt | Inhalt |
| --- | --- |
| A1 Fachgebiete | Rollen und Abläufe gehören zu einem Fachgebiet (`software`, `video`, `research`, `marketing`); ein Projekt wählt seine Fachgebiete im Manifest. Die heutigen Dateien werden `software` |
| A2 Ergebnisarten | Neben Code, Plan und Urteil: Datei, Mediendatei, Bericht, Entwurf zum Veröffentlichen. Jede Art hat eine Prüfung, die ohne Modell zuerst läuft (Code: `code_verify`; Video: Format, Länge, Ton, Untertitel) |
| A3 Skill-Pakete | `SKILL.md` bekommt im Kopf benötigte Fähigkeiten, Ein- und Ausgabeschema, Qualitätskriterien und Tests (ADR 0068 erweitert); installierte Skills werden zur Laufzeit geladen (O7c); ein Agent bekommt nur die Skills seiner Aufgabe |
| A4 Skill-Discovery | Recherche in öffentlichen Quellen (Anthropic Skills, OpenAI Skills, Framework-Doku), Prüfung mit den deterministischen Checks aus ADR 0068, Lizenz, Test in einer Regressionsrunde, erst dann Übernahme in die Registry des Projekts. Nie automatisch |
| A5 Mitarbeiter je Projekt | Teams werden je Projekt besetzt; eine Rolle kann mehrfach besetzt sein (Befund C des Masterplans Office) |
| A6 Gedächtnis je Projekt | Erfahrung je Projekt (was gut funktionierte) als Fakten mit Gültigkeit (W5 aus ADR 0069), getrennt vom Chatverlauf; Code-Graph W3 für Software |

**Abnahme:** Ein zweites Fachgebiet (Recherche) läuft mit eigenen Rollen und Abläufen ohne Änderung an Laufzeit und Office.

### Phase 3: Provider- und Plugin-System

| Schritt | Inhalt |
| --- | --- |
| P1 Fähigkeiten | Katalog der Fähigkeiten (`model.chat`, `code.execute`, `media.render`, `media.transcribe`, `browser.session`, `storage.blob`, `publish.youtube` …) und ein Werkzeug, mit dem ein Agent eine Fähigkeit anfordert. **Stand 07.12.2026 (S6):** Der Katalog steht mit zehn Fähigkeiten (`plugins/capabilities.ts`); das Werkzeug kommt mit dem ersten Plugin, das selbst handelt |
| P2 Plugin-Vertrag | Version, deklarierte Rechte, Gesundheitsprüfung, Kostenmeldung ans Verbrauchsbuch. Die vorhandenen Modellanbieter, Coding-CLIs und MCP-Server werden die ersten Plugins. **Gebaut 07.12.2026 (S6)** als Vertrag in Fassung 1 mit fünf Plugins (dazu GitHub und Hosting); ein Plugin meldet noch nicht selbst ans Verbrauchsbuch |
| P3 Projektmanifest | `agent-office.yaml` im Repository des Projekts, aus `.github/platform.json` gewachsen: Identität, Teams, Skills, Provider je Fähigkeit, Abläufe, Speicher, Autonomie, Rechte, Oberflächen-Module. Schema mit Version, Prüfung im CI |
| P4 Rechenleistung | Rechner und Container als Provider für `code.execute` und `media.render`; Modal für GPU; Docker lokal |
| P5 Speicher und Browser | `BlobPort` (R2, Dateisystem, S3) für Ergebnisse; kontrollierte Browser-Sitzungen (Playwright) als Provider, nie zum Umgehen von Plattformregeln |
| P6 Secrets je Plugin | `SecretPort` und der Tresor je Projekt (ADR 0065, Schritt P3 des Projektplans, gebaut 06.12.2026 mit S5); Werte nur für deklarierte Fähigkeiten, protokolliert |
| P7 Git als Provider | `GitPort` statt direkter Aufrufe von GitHub; GitHub bleibt erster Adapter |
| P8 Klassen für Außenwirkung | Im Policy-Katalog zwei neue Aktionsklassen, bevor ein Plugin nach außen veröffentlicht oder Werte setzt: `publish` (je Kanal einstellbar, Vorgabe Freigabe, G3) und `secrets` (Variablen und Secrets ändern, immer beim Owner, hart). Dazu seit der Nachprüfung vom 06.12.2026: `spend` (ein einzelner bezahlter Auftrag, etwa Bild oder Stimme auf einer GPU; bei Ugur oder in einem Rahmen, den er freigegeben hat) und `infra` (eine Ressource bei einem Anbieter anlegen oder löschen). Seit S6 (07.12.2026) stehen alle vier im Katalog, fest und mit Freigabe auf jeder Stufe; den Rahmen gibt es noch nicht, und noch kein Werkzeug fällt in eine der vier. Vorher gab es keine ([Gegenprüfung](../architecture/external-audit-check-2026-12-06.md), Abschnitt 3) |

**Abnahme:** Dieselbe Fähigkeit `media.render` läuft einmal auf einem Rechner und einmal auf Modal, nur durch eine Zeile im Manifest umgestellt, und beide Läufe stehen im Verbrauch.

### Phase 4: Office als universelle Managementoberfläche

| Schritt | Inhalt |
| --- | --- |
| O1 Organisationen und Projekte | mehrere Organisationen, Projekte mit Fachgebiet |
| O2 Abteilungen | Abteilungen und Teams aus dem Manifest, Räume der Welt daraus gebaut |
| O3 Produktionsräume | je Ergebnisart eine Darstellung: Render-Aufträge als echte Aufträge, fertige Videos auf einer Produktionstafel |
| O4 Ablauf sichtbar | laufende Abläufe als Bild: Schritt, Mitarbeiter, Skills, Werkzeuge, Dateien, Fortschritt, Befunde der QA |
| O5 Module | eine Anwendung meldet Oberflächen-Module an (Inspector-Reiter, Tafel), das Office lädt sie ohne Fachlogik |
| O6 Englisch | alle Texte englisch, mit Wächter (S5 des Masterplans Office) |
| O7 Projektansicht | dieselben Mitarbeiter, Abläufe, Umgebungen (ADR 0063) und dasselbe Wissen, gefiltert auf ein Projekt. Ein Mitarbeiter bleibt eine Identität, seine Arbeit ist projektbezogen; keine zweite Agentenverwaltung je Anwendung |

**Abnahme:** Ein Klick auf einen Mitarbeiter von Video Studio zeigt Video, Szene, Skills, Werkzeuge, entstandene Dateien und Renderfortschritt.

### Phase 5: Video Studio

Genauer Plan: [Video-Plan](video-studio-plan.md) (Vorschlag vom 06.12.2026, Schritte M1 bis M9). Er unterscheidet zwei Abläufe. Das Video Studio, das es als eigene lokale Anwendung schon gibt, **erzeugt** Videos aus Text, Stimme und Bildern; die Plattform bekommt es als Verbindung und baut seine Pipeline nicht nach. Der unten beschriebene Ablauf **schneidet** vorhandenes Material und hat noch keinen Code; er ist dort M9. Team, Regeln und Abnahme dieser Phase gelten für beide.

**Team:** Research, Video Analyst, Storytelling, Video Editor, Audio, QA, Publishing. **Ablauf** `youtube-shorts-production`: Quellen und Rechte prüfen → Szenen und Momente finden → Erzählung und Hook → Schnitt mit FFmpeg und Remotion, Untertitel → Ton → QA (Format, Schnittfehler, Untertitel, Ton, Inhalt) → Titel, Beschreibung, Metadaten → Freigabe → Upload über die YouTube Data API.

**Regeln, fest eingebaut:**

1. Quellen sind eigene Aufnahmen oder Material mit belegten Nutzungsrechten. Der Schritt **Content Rights Check** prüft das; ohne bestätigte Rechte wird nichts zur Veröffentlichung freigegeben.
2. Keine fremden Videos herunterladen und kaum verändert wieder veröffentlichen. Über die API geladene fremde Inhalte werden nicht gespeichert.
3. Eigene redaktionelle Leistung je Video: Perspektive, Erklärung, Dramaturgie. Keine Massenproduktion fast gleicher Videos.
4. Upload nur über OAuth und die offizielle YouTube Data API, nur nach Freigabe oder freigegebenem Redaktionsplan (G3).
5. Keine künstlichen Aufrufe, Likes, Kommentare oder Abonnenten.
6. KI-erzeugte oder realistisch veränderte Inhalte werden nach den Vorgaben von YouTube gekennzeichnet.

**Abnahme:** Aus eigenem Material entstehen fünf Shorts mit Untertiteln, die QA prüft sie, Ugur sieht sie als Vorschau im Office und gibt einen frei; der Upload landet als privates oder geplantes Video im Kanal.

### Phase 6: Open-Source-Veröffentlichung

Eigenes Repository mit Apache-2.0, README, Self-Hosting-Anleitung, Docker Compose (aus ADR 0045), CLI (`npx agent-office init`, `npx agent-office dev`), SDK (`@agent-office/sdk`), dokumentierte Plugin-Schnittstellen, Beispielprojekte `software-company` und `video-production`, CONTRIBUTING, SECURITY. Das SDK setzt einen klar benannten Runtime-Host voraus (lokal, selbst gehostet oder Cloud) und versteckt keinen Server.

**Abnahme:** Ein fremder Entwickler installiert die Plattform nach der Anleitung auf einem frischen Rechner und lässt das Beispiel `software-company` ein Ticket bis zum Merge in seinem eigenen Repository bringen.

## 7. Zielstruktur des späteren Repositories

Ein Bild für Phase 6, kein Auftrag für heute. Neue Pakete entstehen erst, wenn ein zweiter Nutzer sie braucht (AGENTS.md, ADR 0017).

```text
agent-office/
├── apps/
│   ├── control-center/      # heute apps/office
│   └── runtime-host/        # heute apps/node-host, apps/api (Cloudflare-Adapter)
├── packages/
│   ├── agent-runtime/       # runtime/, agents/
│   ├── workflow-engine/     # workflow/, work/
│   ├── skill-system/        # skills/, definitions/skills
│   ├── provider-sdk/        # platform/ports.ts, Plugin-Vertrag
│   ├── event-system/
│   ├── memory/              # knowledge/
│   └── office-ui/
├── plugins/                 # models, infrastructure, storage, browser, media
├── examples/                # software-company, video-production
├── tooling/cli/
└── docs/
```

## 8. Die Teilpläne in den Phasen

| Plan | Weiter in | Was ruht |
| --- | --- | --- |
| [Strukturplan](structure-plan.md) S1 bis S10 | Phase S | – |
| [Video-Plan](video-studio-plan.md) M1 bis M9 | Phase 5; M1 bis M3 ziehen A1, A2 und P5 für Medien vor | bis S6 gebaut ist |
| [Masterplan Office](office-master-plan.md) S2, S3 | Phase 1 (R6) und Phase 2 (A5) | S5 Englisch bis Phase 4 |
| [Im Fluss bleiben](flow-plan.md) K5 bis K9 | Phase 1 (R3, R6) | – |
| [Orchestrierung](orchestration-plan.md) O2 bis O9 | O6, O9 in Phase 1 (R7); O2 bis O5, O7, O8 in Phase 2 | – |
| [Wissenssystem](knowledge-plan.md) W3 bis W7 | W3, W5 in Phase 2 | W4, W6, W7 nach Messung |
| [Nachverfolgbarkeit](traceability-plan.md) N7, N8 | Phase 4 (Ablauf sichtbar) | – |
| [Umgebungen](environments-plan.md) E5 bis E8 | Phase 3 (Provider Hosting) | – |
| [Projekte und Variablen](projects-plan.md) P2 bis P6 | P2, P3 in Phase 3 (P6 Secrets je Plugin) | P6 Aufräumen |
| [Projektfabrik](projektfabrik-plan.md) B2 bis B7 | Phase 3 | bis dahin |
| [Autonomie härten](autonomy-hardening-plan.md) H1 bis H11 | H1 bis H7 in Phase 1 (R3, R6, R7); H5, H10, H11 in Phase 2 | H8, H9 bis Vorschau je Ticket |
| [Dauerbetrieb](dauerbetrieb-plan.md) D1 bis D6 | Phase 1 (R1, R3, R6) und Phase S (S4, S7) | – |
| [Stimme](../architecture/agent-voice.md), [Gespräch mit Haru](voice-conversation-plan.md) | – | bis nach Phase 2 |

## 9. Was bewusst nicht passiert

- Keine neue Laufzeit, kein Temporal, kein Kubernetes, kein zweites Agenten-Framework (G6).
- Kein Skill-Marktplatz und keine neue 3D-Oberfläche vor Phase 1.
- Keine Aktivität im Office ohne Ereignis aus dem Backend; keine Agenten, die arbeiten, nur damit das Office beschäftigt aussieht.
- Kein eigenes Repository und keine Veröffentlichung, bevor die Schnittstellen mit Video Studio benutzt werden.
- Kein Agent mergt nach `main` dieses Repositories oder deployt Produktion.
- Keine fremden Skills ohne Prüfung, keine automatischen Updates (ADR 0068).
- Keine Veröffentlichung nach außen ohne Freigabe oder freigegebenen Plan, kein Umgehen von Plattformregeln.

## 10. Verwandte Dokumente

- [ADR 0070](../architecture/decisions/0070-one-platform-three-products.md): Entscheidung zu diesem Plan
- [ADR 0071](../architecture/decisions/0071-account-project-app-connection.md) und [Strukturplan](structure-plan.md): vier Ebenen, Verbindungen, Projektakte, Betriebsart (Phase S)
- [Video-Plan](video-studio-plan.md): Video Studio an der Plattform, Brücke über den Rechner, Schritte M1 bis M9 (Phase 5)
- [ADR 0040](../architecture/decisions/0040-platform-core-and-providers.md): Kern mit Ports, angenommen mit den Ergänzungen aus ADR 0070
- [ADR 0067](../architecture/decisions/0067-autopilot.md): Autopilot
- [Audit der Agentenplattform vom 02.12.2026](../architecture/agent-platform-audit-2026-12.md)
- [Gegenprüfung des externen Audits vom 06.12.2026](../architecture/external-audit-check-2026-12-06.md): was davon stimmt, was ADR 0063 und 0067 widerspricht, wo die Epics A0 bis A11 hier stehen
- [Masterplan Office](office-master-plan.md): Verlauf und Bausteine bis 06.12.2026
