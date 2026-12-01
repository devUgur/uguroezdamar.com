# ADR 0058: Betriebsmodell der Agenten

- Status: accepted (B1 umgesetzt; B2 bis B6 folgen, je mit eigenem Abschnitt)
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
- **Bewusst nicht umgesetzt:** Auswahl im Office. Sie kommt mit dem Brief (B2), damit der Owner das Profil im Gespräch und nicht in einem Formular festlegt.

## Folgen

- Das Werkzeugbudget in `tests/api-tool-contract.test.ts` steigt um rund 400 Zeichen. Nur der Planer trägt das neue Werkzeug, der Chef nicht.
- Die Definition of Done steht jetzt im Prompt von Entwickler und QA, mit unter 400 Zeichen.
- Neue Profile sind ein Eintrag im Katalog.

## Rückprüfung

Neu entscheiden, wenn ein Projekt in keins der Profile passt oder die Schritt-Bewertungen (`step_scores`) zeigen, dass Pläne mit Profil nicht besser durchlaufen als ohne.
