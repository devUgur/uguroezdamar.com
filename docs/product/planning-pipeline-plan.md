# Planungs-Pipeline: Audit und Plan

- **Stand:** 07.12.2026, gegen den Code auf `dev` (`3a8475b`) und den Live-Zustand von `api-dev` am Abend (`/api/situation`, `/api/autopilot`, `/api/seats`, `/api/approvals`, `/api/quality?days=7`)
- **Zweck:** Warum aus Zielen keine gelieferte Arbeit wird, und wie Ziel → Plan → Ticket → Merge je Projekt gleich robust läuft
- **Einordnung:** Konkretisiert Phase 1 (R1, R6, R7) und S8 des [Masterplans](platform-masterplan.md) sowie D3 bis D5 des [Dauerbetriebs](dauerbetrieb-plan.md). Kein neuer Baustein, keine neue Schicht

## 1. Kurzurteil

Die Maschine läuft, gefüttert wird sie mit schlechten Eingaben. Ablauf-Engine, Autopilot, Weckruf, Wartegründe, QA-Tor und „die CI entscheidet“ sind gebaut und getestet. Dass trotzdem nichts geliefert wird, hat vier Gründe:

1. Die Modelle, die die Arbeit bekommen, liefern fast nie etwas Abnahmefähiges.
2. Der Planer plant zuerst Arbeit am Repository selbst statt am Ziel.
3. Fünf von sechs Projekten sind ausgeschaltet.
4. Fragen erreichen Ugur nicht, und wenn doch, kann er sie nicht beantworten.

## 2. Befunde

Belegt mit Zahlen von `api-dev`, 07.12.2026 gegen 23:30.

| # | Befund | Beleg | Gewicht |
| --- | --- | --- | --- |
| B1 | **Fast keine Umsetzung wird abgenommen.** In 7 Tagen gab es rund 115 Umsetzungsschritte und davon **5 Abnahmen**: 4 mit DeepSeek V4 Pro (29 Schritte, 0,55 $ je Abnahme) und 1 mit Claude Sonnet auf dem Rechner (7 Schritte). Die Gratis-Modelle (Llama 3.3, Kimi K3.1, Nemotron, Gemini Flash) haben in 70 Schritten **0 Abnahmen**. 30 Schritte endeten ohne Modell („unbekannt“). Ein Ticket von `video-studio` steht bei Runde 13 | `/api/quality?days=7` | sehr hoch |
| B2 | **Beide Rechner stehen bis Di., 17:18.** Das Claude-Abo hat seinen Anteil für Tickets in dieser Woche verbraucht. Damit bleibt nur die Cloud mit „nur kostenlos“ (U14), also B1 | `/api/seats`, `idle.code = quota` | sehr hoch |
| B3 | **Sprint 1 ist überall Arbeit am Repository, nicht am Ziel.** Repoan-CLI: „Fundament: Prüfskript und sauberes Repository“. mein-neues-projekt: „Prüfung angleichen 2/2 (CI)“. video-studio: „pnpm check einführen“, „MANIFEST.json“, „SYSTEM.md angleichen“, „Integrationsbranch dev“. Ursache steht in den Vorgaben: Der Skill `backlog-slicing` sagt „Prüfskript … kommt in den ersten Sprint“, und der Ziel-Schritt verlangt „Abstand zum Profil“ als Bestandsaufnahme | `definitions/skills/backlog-slicing/SKILL.md`, `definitions/flows/onboarding/1-goal.md`, Sprint-Ziele in `/api/situation` | hoch |
| B4 | **Genau diese Tickets lassen sich am schlechtesten prüfen.** Ein Ticket, das das Prüfskript erst anlegt, scheitert an `code_verify`, weil es noch kein Prüfskript gibt. Das ist ein Henne-Ei-Problem: „nach 4 Runden nicht prüfbar fertig: kein Prüfskript“ in mein-neues-projekt, „code_verify ist rot“ in drei Projekten. „Prüfung einrichten“ als vorgeschalteter Schritt ist laut Masterplan R1 noch offen | Autopilot-Protokoll je Projekt | hoch |
| B5 | **Fünf von sechs Projekten stehen auf „Aus“.** Nur `video-studio` ist „Selbstständig“. Repoan-CLI und mein-neues-projekt haben Ziel, Plan und Sprint, warten aber auf einen Klick. albiononlinepro, viralsync-io und uguroezdamar haben kein freigegebenes Ziel | `/api/autopilot` | hoch |
| B6 | **Fragen erreichen Ugur nicht.** Es gibt keinen Kanal nach außen: keine Push-Nachricht, keine Mail, kein Tagesbericht (R7 offen). Was auf ihn wartet, sieht er nur, wenn er das Office öffnet. `/api/approvals` ist leer; was wartet, steckt als „Lieferung wartet auf dich“ in Tickets | Code ohne Benachrichtigung außer MCP; `/api/situation.next` | hoch |
| B7 | **Wer fragt, fragt so, dass Ugur nicht antworten kann.** Der Wartegrund ist die rohe letzte Antwort des Modells, teils mit Werkzeugaufrufen als Text (`{"name": "repo_open_pull_request", "parameters": …`). Die QA übergibt mit „Ein automatisches Bestehen ist nicht ausreichend belegt“, ohne Optionen, Empfehlung oder Folge. `ask_owner` mit Vorschlag gibt es nur im Planungsablauf, nicht beim Scheitern einer Umsetzung | `waits[].text` in mein-neues-projekt und repoan-cli | mittel |
| B8 | **Schleife statt Eskalation.** Ein Ticket bekommt Runde um Runde dasselbe schwache Modell. Erst nach mehreren Runden und der Frist von 2 h geht es zurück in den Backlog, dann plant es der Planer wieder ein. Es gibt kein Rundenbudget, nach dem ein stärkeres Modell übernimmt oder der Planer das Ticket umschneidet | Autopilot-Protokoll video-studio (Runde 12, 13), `firstPass` 0 bis 0,17 | mittel |
| B9 | **Ziele haben keinen messbaren Fortschritt.** `PRODUCT.md` hat Meilensteine mit Abnahmekriterien, aber kein Ticket verweist auf ein Kriterium, und niemand zählt, wie viele erfüllt sind. Zwischen Projekten gibt es keine Rangfolge (SD7 offen); Vorrang hat heute nur `video-studio` per Hand | `work/plan.ts`, `autopilot-plan.ts` (`NEXT_INITIATIVE_PROMPT`) | mittel |
| B10 | **Die Skills der Planung sind dünn.** 8 eingebaute Skills mit je 4 bis 6 Stichpunkten. Es fehlen Spielbücher je Stack (Node/Next, Go, statische Seite, Python) und eine Vorlage für Tickets. Installierte Skills werden zur Laufzeit nicht geladen (S8 offen) | `definitions/skills/`, `skills/catalog.ts` | mittel |

**Was nicht die Ursache ist:** Engine, Autopilot, Weckruf, Grenzen und Budget. Wo ein starkes Modell auf ein prüfbares Ticket traf, lief es durch (03.12.2026: sechs Merges in einer Stunde).

## 3. Zielbild

Jedes Projekt läuft nach demselben Muster, unabhängig vom Stack:

```
Charta (PRODUCT.md, fester Aufbau) ─► Prüfbarkeit (deterministisch, vor jeder Planung)
   ─► Meilenstein-Plan (Plan-Tor ohne Modell) ─► Tickets mit Rang
   ─► Umsetzung mit Rundenbudget und Eskalation ─► QA ─► Merge
   ─► Fortschritt gegen das Ziel ─► nächster Meilenstein
Entscheidungen: ein Postfach, jede Karte mit Empfehlung, Frist und Folge, Push an Ugur
```

Drei Regeln tragen das Muster:

1. **Jedes Ticket zahlt auf ein Abnahmekriterium eines Meilensteins ein.** Ausnahme sind Befähiger, höchstens einer je Sprint.
2. **Was ohne Modell prüfbar ist, prüft die Plattform ohne Modell.** Dazu gehören Plan, Prüfskript und Fortschritt.
3. **Ugur bekommt nur Entscheidungen, keine Logs.** Jede Karte nennt Frage, Optionen, Empfehlung, Frist und was danach geschieht.

## 4. Schritte

| Schritt | Inhalt | Stellen im Code | Abnahme |
| --- | --- | --- | --- |
| **PL0 Sofort (Entscheidungen, kein Code)** | Modellrahmen: Umsetzung darf DeepSeek V4 Pro (oder ein anderes gemessen gutes Modell) mit Tagesdeckel bezahlen, Gratis-Modelle nur für T0/T1. Betriebsart „Begleitet“ für Repoan-CLI und mein-neues-projekt. Rangfolge der Projekte festlegen | `/api/models/routing`, `pnpm ugur autopilot mode` | Tickets laufen wieder, bevor das Abo am Dienstag frei wird |
| **PL1 Qualitätstor für Modelle** | Ein Modell bekommt Umsetzung erst, wenn seine gemessene Abnahmequote je Stufe (`/api/quality`) über einer Schwelle liegt; ohne Messung nur auf Probe (höchstens 1 von 5 Tickets). Schritte ohne Modell („unbekannt“) gelten als Plattformfehler und werden gemeldet, nicht wiederholt | `models/router.ts`, `models/feedback.ts`, `evaluation/scorecard.ts` | In `/api/quality` hat kein Modell mehr als 5 Umsetzungen ohne Abnahme in Folge |
| **PL2 Rundenbudget und Eskalation** | Höchstens 3 Runden je Ticket. Ab Runde 2 eine Stufe stärker (Gratis → bezahlt → Abo auf dem Rechner). Nach dem Budget entscheidet der Planer, nicht Ugur: neu schneiden, Beschreibung schärfen oder streichen, mit Grund | `workflow/engine.ts`, `workflow/delivery.ts`, `intelligence/task-intelligence.ts` | Szenario-Test: ein Ticket mit dreimal rotem `code_verify` wird umgeschnitten und landet nicht bei Ugur |
| **PL3 Prüfbarkeit zuerst** | Vor der ersten Planung prüft die Plattform ohne Modell, ob das Repository prüfbar ist (Prüfskript, CI). Fehlt etwas, legt sie es aus einer Vorlage je Stack an (Node: `check` mit Lint, Typecheck, Test; Go: `go vet && go test ./...`; statisch: HTML-Prüfung) und öffnet einen Pull Request. Erledigt den offenen Punkt „Prüfung einrichten“ aus R1 | neu `workflow/verify-bootstrap.ts`, Vorlagen in `definitions/templates/`, `factory/starter` | Ein Repository ohne Prüfskript bekommt es in einem PR der Plattform, ohne Modell und ohne Ticket |
| **PL4 Plan-Tor ohne Modell** | `plan_submit` prüft vor dem Anlegen: Jedes Ticket nennt Meilenstein und Kriterium, höchstens ein Befähiger je Sprint, Kriterien maschinell prüfbar, Story Points ≤ 5, Bereiche gesetzt, Abhängigkeiten ohne Kreis, keine Arbeit nur für Ugur. Verstöße gehen mit Begründung an den Planer zurück; im Plan steht eine Punktzahl | `work/plan.ts`, `tools/work.ts` (`plan_submit`), `workflow/plan-draft.ts` | Die drei heutigen Sprint-1-Pläne würden abgelehnt (Test mit den echten Plänen als Fixture) |
| **PL5 Skills für den Planer** | Eigene Skills mit Beispielen statt Stichpunkten: `project-charter` (fester Aufbau der PRODUCT.md), `milestone-planning`, `ticket-writing` (Ziel, Kontext, Dateien, Abnahme, Test), `verification-bootstrap`, `question-design` (wann fragen, wie: Optionen, Empfehlung, Folge), dazu je Stack ein Spielbuch. Zuordnung über Projektprofil und Schritt; installierte Skills laufen zur Laufzeit (S8). `backlog-slicing` verliert die Regel „Prüfskript in Sprint 1“ | `definitions/skills/`, `skills/catalog.ts`, `skills/resolve.ts` | Regressionsrunde: Pläne der drei Projekte neu erzeugt, jeder besteht PL4 |
| **PL6 Entscheidungs-Postfach mit Push** | Ein Postfach für alles, was auf Ugur wartet: Rückfragen, Freigaben, übergebene Tickets. Die Karte baut die Plattform aus Daten, nie aus rohem Modelltext; sie nennt Frage, Optionen, Empfehlung, Frist und Folge. Ein Kanal nach außen meldet jede neue Karte. Morgens kommt der Tagesbericht (R7) | `work/questions.ts`, `work/situation.ts`, `approvals.ts`, neu `notify/` hinter einem Port | Eine Rückfrage erreicht Ugurs Handy in unter einer Minute; ein Tipp auf die Empfehlung beantwortet sie |
| **PL7 Rang und Fortschritt** | Projekte bekommen eine Rangfolge (SD7), Tickets einen Rang aus Meilenstein-Priorität, Größe und Risiko. Der Verteiler nimmt den höchsten Rang (R6). Je Projekt steht in der Projektakte und im Tagesbericht der Fortschritt gegen das Ziel: erfüllte Kriterien je Meilenstein (D5) | `work/capacity.ts`, `work/situation.ts`, `projects/goal-state.ts` | In der Projektakte steht „Meilenstein 1: 3 von 5 Kriterien“, und das stimmt mit den gemergten Tickets überein |
| **PL8 Charta für alle Projekte** | albiononlinepro, viralsync-io und uguroezdamar bekommen ihr Ziel. Der Product Owner erarbeitet es nach `project-charter`, Ugur beantwortet die offenen Fragen im Postfach | Ablauf `onboarding` | Alle sechs Projekte haben eine freigegebene `PRODUCT.md` mit Rang |

**Stand 07.12.2026:**

- **PL0** ist auf api-dev gesetzt: Modellwahl „automatisch“ (bezahlte Modelle zugelassen), Tagesbudget 3 $; Repoan-CLI und mein-neues-projekt laufen in „Begleitet“. Die Rangfolge (PE2) ist notiert, wirkt aber erst mit PL7.
- **PL1 und PL2 sind gebaut** (ADR 0067, Nachtrag 07.12.2026). Abweichung vom Plan: Bewährte Modelle gehen vor, statt einer festen Schwelle. Die Cloud bekommt die höhere Stufe über die Reihenfolge, die Rechner über `escalated`. `thread-runtime.ts` bleibt unverändert.
- **PL3 und PL4 sind gebaut** (08.12.2026). PL3: Meldet die Prüfung eines Tickets „kein Prüfskript“, legt `workflow/verify-bootstrap.ts` ohne Modell eines aus der Vorlage an (Node: `check` aus vorhandenen Skripten; statisch: HTML- und Markdown-Prüfung) und committet es auf den Branch des Tickets. Bei Autonomie „manuell“ bleibt es bei der Bitte an den Coder. Statt eines eigenen Pull Requests vor der Planung läuft es im ersten Ticket mit, so braucht es keinen Sonderablauf. PL4: Jedes Ticket nennt `serves` (Meilenstein oder Kriterium) oder ist als `enabler` markiert; höchstens ein Befähiger je Sprint und ein Viertel insgesamt; reine Repository-Arbeit (CI, Prüfskript, Konfiguration) muss Befähiger sein, und kein Sprint besteht nur daraus. `backlog-slicing` verliert die Regel „Prüfskript in Sprint 1“.
- **PL5 ist gebaut** (08.12.2026): neue Skills `project-charter` (Schritt goal), `milestone-planning`, `ticket-writing`, `question-design` (auch für Entwickler), `verification-bootstrap` (Umsetzung) und je Profil ein Spielbuch (`playbook-website`, `-web-app`, `-service`, `-library`; Spiel und App haben `game-planning` und `release-tickets`). Jede Regel mit einem Beispiel, wo eines hilft. Das Format bleibt eine Liste (`core/skill.ts`); die Zuordnung über Rolle, Schritt und Profil reicht, es braucht kein eigenes Projektprofil je Stack. Offen: die Regressionsrunde mit neu erzeugten Plänen auf api-dev.
- **PL6 ist gebaut** (08.12.2026), mit Web-Push (PE3):
  - **Postfach:** `notify/inbox.ts` baut die Karten aus Zeilen: offene Rückfragen (mit Optionen, Empfehlung und Grund), Freigaben (mit Frist), Abnahmen und Abläufe, die auf Ugur warten. Ein Ablauf, der nur auf Antworten wartet, ist schon eine Frage-Karte. Route: `GET /api/inbox`.
  - **Versand:** `notify/web-push.ts` macht VAPID und aes128gcm nur mit WebCrypto, ohne Bibliothek; derselbe Code läuft im Worker und auf dem Node-Host. Das Schlüsselpaar legt die API beim ersten Gebrauch selbst an und versiegelt es mit der Schlüsselablage (`PROVIDER_KEYS_SECRET`); es gibt kein neues Secret. Die API schickt nur an die bekannten Push-Dienste.
  - **Auslöser:** Wechselt ein Ablauf auf „wartet auf Ugur“ oder „wartet auf Abnahme“, geht die Meldung sofort raus (`engine.ts`, `changed`). Alles andere, etwa Freigaben, nimmt der Takt alle fünf Minuten mit. Jede Karte meldet sich einmal (`push_sent`). Mehr als drei neue Karten auf einmal werden zu einer Sammelmeldung. Morgens ab 7 Uhr (Berlin) kommt der Tagesbericht.
  - **Ein Tipp:** Eine Frage mit Empfehlung bekommt in der Benachrichtigung einen Knopf. Er beantwortet sie über `/inbox/answer` im Office mit der Sitzung des Owners. Seit 12.12.2026 trägt auch eine Freigabe zwei Knöpfe, „Erteilen“ und „Ablehnen“ ([ADR 0073](../architecture/decisions/0073-owner-mandate-for-the-assistant.md)); Vorschau und Warnungen stehen weiter im Office.
  - **Office:** neue Seite `/settings/notifications` mit Schalter je Browser, Postfach und Empfängern, dazu `public/sw.js` und das Manifest. Auf dem iPhone kommt Push erst an, wenn das Office auf dem Home-Bildschirm liegt.
  - **Daten:** Migration `0084_push.sql` mit `push_subscriptions`, `push_sent` und `push_keys`.
- **PL7 ist gebaut** (08.12.2026):
  - **Rangfolge der Projekte** (SD7): `projects.rank`, gesetzt über `PUT /api/projects/ranking` und die Pfeile unter Einstellungen → Projekte. Der Verteiler (`continueSprints`) gibt weiter zuerst dem Projekt mit den wenigsten laufenden Tickets einen Platz. Bei Gleichstand entscheidet jetzt der Rang, ein Projekt mit Rang vor einem ohne. Abweichung vom Plan: Der Rang geht nicht vor die faire Verteilung, sonst stünde ein Projekt mit niedrigem Rang ganz still.
  - **Rang der Tickets** im Sprint (`continueSprint`), in dieser Reihenfolge:
    1. Priorität
    2. früherer Meilenstein
    3. was mehr andere Tickets freigibt
    4. kleinere Story Points
    5. Alter
  - **Fortschritt** (D5): `projects/progress.ts` liest die freigegebene PRODUCT.md, die Fassung mit dem freigegebenen Fingerabdruck. Kriterien ohne eigene Kennung bekommen ihre Nummer nach der Stelle (M1.1, M1.2 …). Ein Kriterium ist erfüllt, wenn mindestens ein Ticket darauf einzahlt und alle diese Tickets gemergt sind. Tickets merken sich `serves`, `milestone` und `criterion` (Migration `0085_rank.sql`); ältere lesen es aus der Beschreibung.
  - **Wo der Fortschritt steht:**
    - im Block „Fortschritt“ der Projektakte
    - unter `GET /api/projects/:id/progress`
    - im Tagesbericht je Projekt nach Rang
    - im Prompt des Planers, mit den Kriterien des aktuellen Meilensteins samt Kennung, damit seine Tickets sie in `serves` nennen
  - **Grenze:** Ändert jemand die PRODUCT.md direkt im Repository, zählt weiter die freigegebene Fassung, bis ein neues Ziel freigegeben ist.

**Reihenfolge:** PL0 heute, dann PL1 und PL2 (der größte Hebel, B1, B8), dann PL3 und PL4 (B3, B4), danach PL5, PL6, PL7, PL8. PL6 kann neben PL3 laufen, weil es andere Dateien ändert.

**Abnahme des Ganzen:** Drei Projekte arbeiten 48 Stunden ohne Klick. Mindestens die Hälfte der Umsetzungen wird im ersten Durchgang abgenommen, im Mittel reichen 2 Runden je Ticket. Jedes Ticket verweist auf ein Kriterium. Jede Frage an Ugur kam als Push mit Empfehlung, und der Tagesbericht stimmt mit dem Protokoll überein.

## 5. Entscheidungen beim Owner

| # | Frage | Empfehlung |
| --- | --- | --- |
| PE1 | Modellrahmen für Umsetzungen | DeepSeek V4 Pro bezahlt zulassen, mit 3 $ je Tag. Gemessen kostet eine Abnahme dort 0,55 $; „nur kostenlos“ hat in 7 Tagen keine einzige gebracht |
| PE2 | Welche Projekte laufen, in welcher Rangfolge | 1. video-studio, 2. Repoan-CLI, 3. mein-neues-projekt, alle in „Begleitet“ oder „Selbstständig“; die anderen drei bekommen erst ihre Charta |
| PE3 | Kanal für Push-Nachrichten | Web-Push aus dem Office (eigene Domain, kein Fremddienst, ein Tipp öffnet die Karte). Einfacher, aber über einen Fremddienst: ntfy oder Telegram |
