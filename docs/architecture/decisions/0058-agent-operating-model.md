# ADR 0058: Betriebsmodell der Agenten

- Status: accepted (B1 bis B6 umgesetzt; OAuth für Claude Desktop folgt)
- Datum: 2026-12-01
- Beteiligte: Projektverantwortlicher
- Ergänzt: [ADR 0041](0041-initiatives-and-planning-lifecycle.md), [ADR 0043](0043-task-intelligence-and-deterministic-model-routing.md), [ADR 0055](0055-conversations-on-machines-and-placement.md), [ADR 0056](0056-agent-building-blocks-like-mastra.md)
- Ist-Zustand: [So arbeiten die Agenten](../agents-operating-model.md)

## Kontext

Der Owner will mit den Agenten reden, und im Hintergrund entstehen Schritt für Schritt Vorhaben, Epics, Tickets und Sprints. Das soll für jede Art von Projekt passen (App, Spiel, Bibliothek), über mehrere Projekte parallel laufen und die Abos auf den eigenen Rechnern nutzen.

**Bisher:**
- Ein Planer plant in einem Lauf mit Sonnet über die API; Rechner nehmen nur `implement` und `ask` an.
- Kein Projekttyp, keine Phase, keine Versionierung, keine Definition of Ready oder Done.
- Sprints ohne Kapazität; über Projekte hinweg keine Priorität.
- Regeln stehen als Fließtext in Prompts, zum Teil doppelt.

## Entscheidung

Kein neues Framework. Fünf Bausteine auf den Verträgen aus ADR 0056 (`defineTool`, `defineAgent`, Workflow-Engine, Scorer), jeder als Daten mit Schema:

| Baustein | Inhalt | Vorbild |
| --- | --- | --- |
| B1 Projektprofil | Typ, Phase (Idee, MVP, v1, Pflege), Versionierung, Definition of Ready/Done je Projekt | Spec mit Grenzen „immer, erst fragen, nie“ ([Osmani](https://addyosmani.com/blog/good-spec/)) |
| B2 Brief | Gesprächs-Planung: Pflichtfelder je Profil, Fragen nur nach fehlenden Feldern, jede Antwort sofort gespeichert; Pause und Fortsetzung mit Schema | Mastra `suspend`/`resume` mit `suspendSchema` und `resumeSchema` ([Mastra](https://mastra.ai/docs/workflows/suspend-and-resume)) |
| B3 Strukturierte Planung | Der Plan als ein JSON nach Schema, geprüft und in einer Transaktion angelegt; bevorzugt über das Abo auf einem Rechner (Opus), sonst Cloud | Structured Outputs `output_config.format` ([Claude](https://platform.claude.com/docs/en/build-with-claude/structured-outputs)) |
| B4/B5 Zyklus und Verteiler | Release → Epic → Ticket; Sprintkapazität aus dem Durchsatz der letzten drei Sprints; eine Warteschlange über alle Projekte nach Gewicht und Priorität; parallele Tickets, wenn Bereiche sich nicht überschneiden | Yesterday's Weather ([Scrum Inc.](https://www.scruminc.com/yesterdays-weather/)), Durchsatz statt Punkte ([Scrum.org](https://www.scrum.org/resources/blog/throughput-driven-sprint-planning)) |
| B6 Skills und MCP | Regeln je Rolle, Profil und Werkzeug als Skills mit Name und Beschreibung, Inhalt erst bei Bedarf; die Plattform als MCP-Server für Claude Desktop und Claude Code | Agent Skills ([Best Practices](https://platform.claude.com/docs/en/agents-and-tools/agent-skills/best-practices)), MCP 2025-11-25 mit Tasks und Elicitation ([Changelog](https://modelcontextprotocol.io/specification/2025-11-25/changelog)) |

**Grundsätze:**
1. Jede Regel steht einmal, als Daten. Ein Schritt bekommt nur die Regeln seiner Rolle, seines Profils und seiner Werkzeuge.
2. Denken selten und stark, Ausführen oft und günstig. Planung auf dem stärksten Modell, bevorzugt über das Abo; Tickets nach Klassifizierung (ADR 0043).
3. Die Plattform schreibt, was sich aus Daten ableiten lässt (Tickets aus dem Plan-JSON, Sprint-Bericht aus Ereignissen), ohne Modellaufruf.
4. Durchsatz wächst mit Arbeitsplätzen, nicht mit mehr Agenten (Masterplan, Abschnitt 6).

## B1: Projektprofil (umgesetzt)

- **`core/profile.ts`**: `defineProfile`, Phasen, Versionierung und die gemeinsamen Definitionen of Ready und Done.
- **`profiles/catalog.ts`**: sechs Profile: Web-App, Mobile-App, Spiel, Bibliothek, Service/API, Website. Jedes hat Fragen für die Planung, ein erstes Epic je Phase und eigene Punkte für Ready und Done.
- **Speicher:** `projects.profile`, `projects.stage` und `projects.versioning` (Migration 0047). NULL heißt: noch nicht festgelegt.
- **Setzen:**
  - Der Owner über `PATCH /api/projects/:id` mit `profile`, `stage`, `versioning`.
  - Der Planer mit dem Werkzeug `project_profile`, wenn er es aus Repository und Wunsch ableitet (Aktionsklasse `work`).
- **Lesen:** `profileBrief` gibt jedem Schritt nur seinen Teil:
  - Der Planer liest Profil, Phasenregel, erstes Epic, Versionierung, Fragen, Ready und Done.
  - Entwickler und QA lesen nur die Definition of Done.
  - Ohne Profil soll der Planer es ableiten und setzen oder nachfragen.
- **Auswahl im Office:** Projektseite, Block „Projektprofil“ (seit B2). Jedes Feld wird sofort gespeichert; „ableiten“ überlässt es dem Planer.

## B2: Brief im Gespräch (umgesetzt)

- **Pflichtfelder je Profil:** Die Fragen des Profils sind die Felder des Briefs. Der Eingang (Chef) bekommt sie mit `profileBrief(…, "intake")`, unter 600 Zeichen.
- **Nur fehlende Felder:** Der Chef beantwortet jedes Feld in seiner Zusammenfassung mit Quelle (Wunsch, Repository, Ugurs Antwort). Mit `ask_owner` fragt er nur, was keine Quelle beantwortet, je mit Vorschlag.
- **Pause und Fortsetzung:** Das gibt es schon, ohne neues Framework:
  - Jede Frage ist eine Zeile in `owner_questions` mit dem Schema Frage, Grund, Vorschlag und Antwort (Mastra: `suspendSchema` und `resumeSchema`).
  - Der Ablauf wartet (`waitForOwner`). Jede Antwort wird sofort gespeichert.
  - Mit den Antworten läuft der Schritt erneut und liest sie im Kontext. Ein Brief kann also Tage ruhen.
- **Im Office:** Die Rückfragen beantwortet der Owner im Vorhaben, mit einem Klick auf den Vorschlag. Das Profil legt er auf der Projektseite fest.
- **Ohne Profil** nennt der Eingang Typ, Phase und Versionierung, wie er sie ableitet. Der Planer setzt sie dann mit `project_profile`.

## B3: Planung als ein strukturierter Plan (umgesetzt)

- **`workflow/plan-draft.ts`**: Das Schema `PLAN_DRAFT` beschreibt den ganzen Plan.
  - Epics enthalten Tickets mit Schlüssel, Beschreibung, Kriterien als Liste, Punkten (höchstens 5), Abhängigkeiten als Schlüssel und Bereichen (Pfaden).
  - Dazu kommen die Sprints in Reihenfolge.
  - `planProblems` findet, was das Schema nicht sieht: doppelte oder unbekannte Schlüssel, Kreise, ein Ticket in keinem oder zwei Sprints, eine Abhängigkeit in einem späteren Sprint.
- **Werkzeug `plan_submit`**: Der Planer sendet den Plan einmal. Die Prüfung läuft vor der Policy; Fehler gehen als Liste an den Planer zurück, damit er sie selbst behebt (so verlangt es MCP SEP-1303 für Eingabefehler).
- **`work/file-plan.ts`**: Die Plattform legt den Plan über `createTask` an, also mit Klassifizierung und Ereignissen wie bisher. Scheitert etwas, verwirft sie den Teil, der schon angelegt ist (`discardDraft`): Ein Plan ist ganz da oder gar nicht.
- **Bereiche:** `tasks.areas` (Migration 0048) hält die Pfade je Ticket für den Verteiler (B5).
- **Stärkeres Modell:** Das neue Alias `planner-strong` versucht zuerst Claude Opus 5.5, dann Sonnet und die freien Anbieter. Der Planer behält es auch dann, wenn das Vorhaben anders klassifiziert ist (`runtime/thread-runtime.ts`), denn die Klassifizierung bewertet den Wunsch und nicht den Plan.
- **Ersparnis:** Bisher kostete ein Plan mit 30 Tickets rund 35 Modellschritte (je Ticket und Sprint einer, jeder liest den ganzen Kontext). Jetzt ist es ein Schritt. Das Schema kostet einmal rund 1.650 Zeichen.
- **Bleibt:** `task_create` und `sprint_propose` für einzelne Tickets außerhalb der Planung.
- **Auf dem Rechner (`nodes/plan.ts`):** Ist ein Rechner des Projekts frei, geht der Planungsschritt an sein Coding-CLI, über das Abo und mit der stärksten Stufe (`large`, bei Claude Code Opus), bis zu 20 Minuten.
  - Es ist ein Auftrag der Art `ask` mit eigenem Prompt. Ein neuer Auftragstyp wäre nötig gewesen, damit Rechner mit älterem Agenten ihn annehmen; so plant jeder gekoppelte Rechner sofort.
  - Statt `plan_submit` endet die Antwort mit einem Block ` ```plan ` (kompaktes JSON nach `PLAN_DRAFT`, dazu optional das Profil). Die Plattform prüft ihn mit `planProblems` und legt ihn mit `filePlan` an; danach endet der Schritt wie in der Cloud.
  - Die Antwort eines Rechners ist auf 24.000 Zeichen begrenzt; der Prompt verlangt höchstens 20.000. Das reicht für die 60 Tickets eines Vorhabens bei knappen Beschreibungen.
  - **Rückfall auf die Cloud:** kein Block (der Rechner hat Rückfragen), ungültiges JSON, ein Fehler aus `planProblems`, ein Rechner ohne Kontingent, ohne Antwort oder belegt. Ebenso bei einer Überarbeitung, unter deren Vorhaben schon Tickets liegen, denn nur der Cloud-Planer kann sie mit `tasks_list` lesen.
  - Der Ort folgt der Projekteinstellung: `cloud-only` plant nie auf einem Rechner.

## B4: Sprintbericht und Kapazität (umgesetzt)

- **Sprintbericht:** Ist ein Sprint fertig, schreibt die Plattform aus ihren eigenen Daten einen Bericht in `sprints.report` (Migration 0049): Tickets und Punkte geplant und erledigt, Nacharbeitsrunden, Tage. Das geschieht ohne Modellaufruf, und das Ereignis `sprint_updated` trägt den Bericht.
- **Kapazität:** `work/capacity.ts` mittelt die letzten drei Berichte eines Projekts („Yesterday's Weather“). Der Planer bekommt daraus eine Zeile: so viele Tickets und Punkte je Sprint, nicht mehr.
- **Ohne Verlauf** gibt es keine Zahl. Dann gelten die Definition of Ready und höchstens 20 Tickets je Sprint.
- **Bewusst nicht umgesetzt:** ein automatischer Vorschlag für den nächsten Sprint mit einem Modell. Bei einem freigegebenen Plan startet der nächste Sprint schon von selbst (ADR 0041).

## B5: Parallel nach Bereichen, fair über Projekte (umgesetzt)

- **Je Projekt:** Ein Ticket mit Bereichen (`tasks.areas`) darf neben anderen laufen, solange sich die Pfade nicht überschneiden (`areaConflict` in `work/limits.ts`). Ohne eigenes Limit des Projekts sind es dann bis zu drei Tickets (`PARALLEL_WITH_AREAS`).
- **Ohne Bereiche** bleibt alles wie vorher: ein Ticket je Projekt. Ein Limit, das der Owner für das Projekt gesetzt hat, gilt immer.
- **Im Sprint:** Überschneidet sich ein Ticket mit einem laufenden, wartet es auf „bereit“ (409), und der Sprint versucht das nächste. Ein volles Team oder Budget (429) beendet den Durchgang wie bisher.
- **Über Projekte:** `continueSprints` beginnt mit dem Projekt, in dem gerade die wenigsten Tickets laufen, danach mit dem älteren Sprint. So wartet bei drei Projekten keins hinter dem ganzen Sprint eines anderen.
- **Bewusst nicht umgesetzt:** Gewichte je Projekt. Sie kommen, wenn die faire Reihenfolge nicht reicht.

## B6: Skills und MCP-Server (umgesetzt)

- **`core/skill.ts`**: `defineSkill` nach dem Muster der Agent Skills. Name höchstens 64 Zeichen, Beschreibung höchstens 1.024, Regeln als Liste. Ein Skill nennt die Rollen, Schritte und Profile, für die er gilt.
- **Auswahl ohne Modell:** Bei Agent Skills wählt das Modell anhand der Beschreibung. Hier wählt die Plattform, weil Rolle, Schritt und Profil feststehen. Das kostet keine Tokens für die Auswahl, und kein Skill liegt umsonst im Prompt.
- **`skills/catalog.ts`**, erste sechs Skills:
  - `architecture-sketch` und `backlog-slicing` für den Planer: Damit sind Tech Lead und Scrum Master als Regeln beim Planer (Entscheidung D4). Ihre Rollen bleiben im Katalog, ohne Schritt.
  - `game-planning` für Spiele, `release-tickets` für Projekte mit SemVer.
  - `git-workflow` für den Entwickler, `review-checklist` für die QA.
- **Export:** `skillMarkdown` erzeugt eine SKILL.md, damit Claude Code auf den Rechnern dieselben Regeln liest. Das Schreiben in Repositories kommt mit der Planung auf dem Rechner.
- **MCP-Server (`mcp/server.ts`, Betrieb in [MCP-Server der Plattform](../../operations/mcp.md)):**
  - Endpunkt `POST /api/mcp`, MCP 2025-11-25 über Streamable HTTP. Er ist zustandslos, ohne Stream, jede Antwort ein JSON.
  - Sieben Werkzeuge: Projekte lesen, Vorhaben starten, Stand und Rückfragen lesen, Rückfragen beantworten, Plan lesen, Plan ändern lassen, Skills als SKILL.md.
  - Jedes Werkzeug ruft denselben Handler wie das Office. Freigeben, Abbrechen und Veröffentlichen fehlen bewusst, denn das entscheidet der Owner im Office.
- **Anmeldung je Gerät (Entscheidung):**
  - Ein Token je Gerät (`mcp_tokens`, Migration 0050), nur als SHA-256 gespeichert, im Office angelegt und widerrufen.
  - Ohne Scopes: Ein Gerät handelt wie die Arbeitswerkzeuge des Owners, nie als Admin. Der Service-Token des Portals gilt dort nicht.
  - Dazu: Schutz vor fremdem `Origin` und ein Rate-Limit für falsche Tokens.
  - Ein Token statt OAuth, weil Claude Code damit sofort verbindet und die Auth-Änderung klein bleibt. OAuth 2.1 nach MCP 2025-11-25 kommt für Claude Desktop dazu, das entfernte Server nur so anbindet. Das Gerätemodell bleibt dann bestehen.

## Folgen

- Das Werkzeugbudget in `tests/api-tool-contract.test.ts` steigt um rund 400 Zeichen. Nur der Planer trägt das neue Werkzeug, der Chef nicht.
- Die Definition of Done steht jetzt im Prompt von Entwickler und QA, mit unter 400 Zeichen.
- Neue Profile sind ein Eintrag im Katalog.

## Rückprüfung

Neu entscheiden, wenn ein Projekt in keins der Profile passt oder die Schritt-Bewertungen (`step_scores`) zeigen, dass Pläne mit Profil nicht besser durchlaufen als ohne.
