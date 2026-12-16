# ADR 0082: Aufbewahrung der Protokolle und Geheimnis-Filter

- **Status:** gebaut am 16.12.2026 (API, Office, CLI, Tests)
- **Datum:** 16.12.2026
- **Beteiligte:** Projektverantwortlicher
- **Umsetzung:** E19 in [Effizienz und Workflows](../../product/efficiency-and-workflows-plan.md)

## Anlass

Die Plattform löschte kein Protokoll, und Ausgaben der Cloud-Werkzeuge gingen ungefiltert an Modelle und ins Protokoll. Eine Messung auf Dev am 16.12.2026 zeigte außerdem, wo der Platz hingeht: 38 von 126 MB waren Listen der Modelle, die ein Schritt ausgelassen hat (bis 359 je Aufruf), doppelt gespeichert in `events` und `model_calls` und mit jedem Ereignis an jeden offenen Browser geschickt.

## Entscheidung

1. **Weniger schreiben vor mehr löschen.** Ein Modellaufruf speichert aufgerufene Modelle im Wortlaut und ausgelassene je Grund gezählt. Das Ereignis `model_result` trägt die Liste nicht mehr; sie steht einmal, in `model_calls`.
2. **Altersgrenzen nur für das Feine eines Laufs** (`apps/api/src/retention.ts`):

| Tabelle | Was geht | Nach |
| --- | --- | --- |
| `events` | Zwischenschritte (Denken, Modell- und Werkzeugschritte, Lebenszeichen) | 90 Tagen |
| `tool_calls`, `model_calls` | alle, außer zu nicht erledigten Tickets | 180 Tagen |
| `thread_messages` | Gespräche von Schritten beendeter Abläufe, in die seither niemand geschrieben hat | 180 Tagen |
| `policy_decisions` | alle | 365 Tagen |

   **Es bleiben:** Nachrichten des Owners und der Agenten, seine eigenen Gespräche, Freigaben, Tickets mit Statuswechseln, Läufe mit ihren Summen, der Tagesverbrauch, das Protokoll des Tresors.
3. **Ein Merker je Tabelle statt eines Index.** Die Wartung geht einmal am Tag in Fenstern von 1.000 Zeilen voran und sieht jede Zeile einmal. Ist nichts fällig, kostet das eine gelesene Zeile je Tabelle.
4. **Ein Filter für alles, was ein Cloud-Werkzeug zurückgibt** (`apps/api/src/redact.ts`), vor dem Modell und vor dem Protokoll. Er entfernt nur eindeutige Formen (GitHub, OpenAI/Anthropic, AWS, Google, Slack, JWT, private Schlüssel). In Protokollen gehen zusätzlich Anmeldungen in URLs und Bearer-Header. Die Rechner kennen dieselben Formen; ein Test hält beide Listen gleich.
5. **Kein Zugang im Commit.** `repo_commit_files` lehnt neuen Text mit einem Zugang ab, ebenso den Platzhalter `[geschwärzt]`: Ein Modell, das eine gefilterte Datei ganz zurückschreibt, würde sie sonst beschädigen.

## Folgen

- Auf Dev ist frühestens Ende Februar 2027 etwas fällig; bis dahin löscht die Wartung nichts.
- Die Detailansicht eines Laufs ist nach 180 Tagen leer, seine Summen bleiben. Auswertungen über mehr als 180 Tage nennen das Modell alter Schritte nicht mehr.
- Schon gespeicherte lange Listen werden nicht umgeschrieben; sie gehen mit ihrer Frist.
- Der Filter kennt Formen, keine Werte: Ein Kennwort ohne erkennbare Form fällt ihm nicht auf.
- Im Office zeigt *Einstellungen → Datenbank* je Tabelle, was nach wie vielen Tagen geht.
