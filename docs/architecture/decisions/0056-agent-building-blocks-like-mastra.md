# ADR 0056: Bausteine der Agenten nach dem Muster von Mastra

- **Status:** angenommen (Owner, 01.12.2026: „baue bitte alles gründlich“, Empfehlungen D1–D5 übernommen)
- **Datum:** 01.12.2026
- **Bezug:** [ADR 0037](0037-agent-memory-and-knowledge.md) (Gedächtnis, Mastra geprüft), [ADR 0040](0040-platform-core-and-providers.md) (Ports), [Masterplan](../../product/office-master-plan.md) Abschnitt 4 und Entscheidung E4
- **Audit:** „Audit: Agenten-Architektur und Zielbild“ (Claude Doc vom 01.12.2026, Stand `dev` 07c286f)

## Anlass

Der Owner will die Agenten auf eine Grundstruktur bringen, die so stabil und modular ist wie Mastra oder besser, und den Wissensgraphen im Office strukturiert sehen.

Das Audit fand eine tragfähige Laufzeit (Ports, plattformfreie Schleife, Policy, SQL-Abläufe, hybride Suche), aber keine einheitliche Form der Bausteine:

- Werkzeuge mit handgeschriebenem JSON-Schema und ungetypten Argumenten.
- 411 direkte `env.DB`-Aufrufe in 52 Dateien.
- `ThreadRuntime` mit 912 Zeilen.
- Abläufe als feste Listen; die Übergabe zwischen Rollen ist Freitext, den ein Regex liest.
- Rolle und Mitarbeiter in einer Zeile.
- Der Wissensgraph wurde am 30.11.2026 entfernt (E4), weil er leer war und keinen Aufrufer hatte.

## Entscheidung

1. **Mastras Verträge nachbauen, Mastra nicht einbinden (D2).** Die Gründe aus ADR 0037 gelten weiter. Unsere Bausteine bekommen dieselbe Form wie in Mastra, damit ein späterer Wechsel offen bleibt.
2. **Zod ist die Schema-Bibliothek von `apps/api` (D1).** Aus einem Schema entstehen das JSON-Schema für das Modell, die Prüfung jedes Aufrufs und die Typen der Argumente.
3. **Ein Baustein, eine Fabrik**, in `apps/api/src/core/`:
   - `defineTool` (umgesetzt, A1)
   - `defineAgent` (A2)
   - `defineWorkflow` (A5)
4. **Wissensgraph aus Bestandsdaten (D3).** Knoten und Kanten entstehen aus Tickets, Vorhaben, Läufen, Plätzen, Pull Requests und Wissensquellen, ohne Modellaufruf. Jede Kante nennt ihren Beleg. Eine Extraktion durch ein Modell folgt erst, wenn eine Messung zeigt, dass Kontext fehlt.
5. **Nachbarschaftsansicht des Graphen (D4):** Empfohlen war React Flow. Gebaut ist eine SVG-Zeichnung auf dem Server, ohne neue Bibliothek und ohne Client-JavaScript (siehe G2). Für Nachbarn bis Tiefe 2 reicht das; React Flow kommt erst, wenn Ziehen oder Zoomen gebraucht wird.
6. **Reihenfolge (D5):**
   1. A1 `defineTool`
   2. G1 Graph
   3. G2 Graph im Office
   4. A2 Rolle und Mitarbeiter
   5. A3 Speicher-Bereiche
   6. A4 Laufzeit zerlegen
   7. A5 typisierte Abläufe
   8. E1 Scorer

   Jede Phase ist ein eigener Pull Request gegen `dev`.

## A1: Werkzeugvertrag (umgesetzt)

`defineTool({ name, description, input, requiresApproval?, requiresProject?, previewChars?, check?, already?, run })`:

- **`input` ist ein Zod-Objekt.** Das Modell sieht davon ein kompaktes JSON-Schema. `$schema`, `additionalProperties` und Grenzen, die nur die Prüfung braucht (nicht leer, sichere Ganzzahl), gehen nicht mit, denn jede Werkzeugbeschreibung steht in jedem Schritt.
- **Prüfung vor Policy und Freigabe:** `check` prüft zuerst das Schema, dann die eigene Regel des Werkzeugs. Ein unvollständiger Aufruf wird so nie zur Freigabe. Die Meldung ist deutsch und nennt das Argument (`Argument "path" fehlt.`).
- **Ausgelassene Argumente:** `null` und `""` auf oberster Ebene gelten als ausgelassen. Zahlen, die das Modell als Text schickt, werden umgewandelt.
- **`run` bekommt die geprüften, getypten Argumente.** Wer ein Werkzeug direkt aufruft (Tests, Rechner), läuft durch dieselbe Prüfung.
- **`previewChars`:** Das Werkzeug legt seine Vorschaulänge im Protokoll selbst fest. Die Schleife prüft keine Werkzeugnamen mehr.
- **Wächter:** `tests/api-tool-contract.test.ts` prüft:
  - Jedes Werkzeug hat ein Schema und einen eindeutigen Namen.
  - Jedes Werkzeug, das ein Agent nennt, existiert.
  - Alle Werkzeugbeschreibungen zusammen bleiben unter 10.400 Zeichen. Vor A1 waren es 10.386.

Die Risikoklasse einer Aktion bleibt im Katalog der Policy (`policy/catalog.ts`). Sie hängt von den Argumenten ab, etwa vom Branch und den Pfaden eines Commits. Als Sicherheitsregel steht sie an einer Stelle, nicht verteilt auf die Werkzeuge.

## G1: Wissensgraph (umgesetzt)

**Gelesen statt kopiert.** Der Graph eines Projekts entsteht bei jeder Abfrage aus den Tabellen, die die Arbeit ohnehin halten (`knowledge/graph.ts`, `loadProjectGraph`). Anders als im Audit skizziert gibt es keine Projektion in eigene Knotentabellen: Eine zweite Kopie von Tickets und Läufen könnte veralten, eine Abfrage nicht.

**Knoten**

| Typ | Quelle |
| --- | --- |
| Projekt | `projects` |
| Vorhaben, Epic, Story, Ticket | `tasks` |
| Sprint | `sprints` |
| Agent | `agents` |
| Platz (Rechner oder Cloud) | `seat_id` in `tasks` und `runs` |
| Lauf | `runs`, die letzten 200 |
| QA-Prüfung | `task_reviews` |
| Dokument | `knowledge_sources` |
| Pull Request, Commit, Datei | `graph_edges` |

**Kanten aus Tabellen:** `part_of`, `depends_on`, `in_sprint`, `assigned_to`, `placed_on`, `worked_on`, `ran_by`, `ran_on`, `reviewed`.

**Aufgezeichnete Kanten.** `graph_edges` (Migration `0044`) hält nur, was keine Tabelle festhält:

- `opened`: Ticket → Pull Request, geschrieben von `repo_open_pull_request`.
- `committed`: Ticket → Commit, und `touches`: Commit → Datei, geschrieben von `repo_commit_files`.
- `links` (Dokument → Dokument) und `mentions` (Dokument → Datei in Backticks), geschrieben vom Wissensindex beim Indexieren.

Jede Kante nennt ihren Ursprung und ihren Beleg (URL oder Dokument). Ein neu indexiertes Dokument ersetzt genau seine eigenen Kanten. Arbeitet ein Agent ohne Ticket, beginnt die Kante bei ihm selbst.

**Zugang**

- **HTTP:** `GET /api/projects/:id/graph` (Zahlen je Typ), `…/graph/nodes?type=&q=` und `…/graph/node?id=&depth=1|2&edges=`. Die Abfrage `id` nimmt eine ID, einen Pfad oder einen Titel an.
- **Werkzeug:** `graph_neighbors(node, depth)` für Entwickler und Tech Lead. Die Antwort ist kompakt: eine Zeile je Nachbar, höchstens 40.
- **Ohne Werkzeug:** Chef und Reviewer bleiben ohne `graph_neighbors`, weil sonst ihre Prompt-Budgets (`tests/api-prompt-budget.test.ts`) überschritten würden.

## G2: Wissensgraph im Office (umgesetzt)

`/settings/projects/[id]/graph` (Feature `apps/office/src/features/graph`), erreichbar über „Wissensgraph“ auf der Projektseite:

- **Links:** Suche (Titel, Pfad, ID) und die Knotentypen mit ihrer Zahl.
- **Mitte:** die Knoten der Auswahl. Ohne Auswahl stehen dort die Tickets.
- **Rechts:** der gewählte Knoten mit einem Bild seiner direkten Nachbarn (SVG, bis 24 im Ring) und allen Beziehungen, gruppiert nach Art. Jede Beziehung nennt ihren Beleg: einen Link zu Commit oder Pull Request oder das Dokument. Umschaltbar auf zwei Schritte.

Server Components ohne Client-Code: Die ganze Ansicht steht in der URL (`type`, `q`, `node`, `depth`), jeder Zustand ist verlinkbar. Die Zeichnung ist für Screenreader verborgen; die Liste trägt dieselben Links. `/lab/graph` zeigt die Seite lokal mit Beispieldaten, ohne API und Anmeldung.

## A2: Rollenvertrag (umgesetzt)

- **`core/agent.ts`** definiert `AgentDefinition`, `defineAgent` und `defineCustomAgent`:
  - `defineAgent({ id, name, summary, modelAlias, tools, duties, rules })` setzt den Prompt zusammen: Aufgaben der Rolle, gemeinsame Regeln, Notizen des Projekts. Die stabilen Teile stehen vorn, für den Prompt-Cache.
  - `defineCustomAgent` ist für Chef und Reviewer. Deren Prompt ist als Ganzes geschrieben und durch `tests/api-prompt-budget.test.ts` vermessen.
- **`tools/names.ts`** führt alle Werkzeugnamen ohne Code. Agenten nennen ihre Werkzeuge als `ToolName`, ein Tippfehler ist damit ein Typfehler. Der Vertragstest hält Namensliste und Werkzeuge gleich.
- **Kein neuer Prompt:** Die Prompts aller sechs Rollen sind Zeichen für Zeichen dieselben wie vorher, geprüft gegen den Stand vor dem Umbau.
- **Bewusst nicht umgesetzt:** eigene Zeilen je Mitarbeiter in `agents`. ADR 0048 hat das zurückgestellt, bis ein Entwickler eigene Einstellungen je Platz braucht. Der Umbau würde die Kennung des Agenten in Gesprächen, Ereignissen, Aufgaben, Einstellungen und Budgets ändern. Der Rollenvertrag ist die Voraussetzung dafür: Eine Instanz wird dann eine Rolle mit eigenen Daten, ohne zweiten Prompt.

## A5: Übergaben aus Nachweisen (umgesetzt)

Bisher las die nächste Rolle die Übergabe der vorigen als Freitext. Der Engine schnitt dafür den Abschnitt „Übergabe:“ aus der Antwort, bis 2.000 Zeichen. Nun gilt:

- **`workflow/facts.ts`** liest, was die Plattform zu einem Ticket aufgezeichnet hat: Pull Request, letzten Commit, geänderte Dateien (aus `graph_edges`) und die letzte Prüfung (`code_verified`).
- **Übergabe nach der Umsetzung:** Sie beginnt mit diesen Nachweisen. Die Übergabe des Agenten folgt, gekürzt auf 1.200 Zeichen, nur noch für Entscheidungen und offene Punkte.
- **QA-Prüfung:** Ihr Auftrag nennt die Nachweise. Der Reviewer muss den Pull Request nicht mehr suchen, das spart Werkzeugaufrufe.
- **Bewusst nicht umgesetzt:** ein `defineWorkflow` mit Verzweigung und parallelen Schritten. Die beiden Abläufe sind linear und als Daten beschrieben (`workflow/flows.ts`). Ein Zeitlimit je Schritt gibt es schon (40 Minuten als Fangnetz). Parallel laufen Tickets, nicht Schritte eines Tickets (ADR 0054).

## A4: Laufzeit zerlegt (umgesetzt)

`runtime/thread-runtime.ts` hatte über 900 Zeilen. Drei Aufgaben stehen jetzt in eigenen Modulen, ohne Verhaltensänderung:

- **`runtime/task-outcome.ts`:** wie der Lauf eines Tickets endet. Dazu gehören das Prüfergebnis des Reviewers, die Prüfung, ob ein Bestehen belegt ist, und der nächste Status des Tickets.
- **`runtime/thread-memory.ts`:** was der Thread für das Modell behält, als Klasse `ThreadMemory`. Das sind die Zusammenfassung, das Arbeitsgedächtnis und das Fenster, das ein Lauf sieht.
- **`runtime/delta-buffer.ts`:** gestreamter Text an den Live-Hub.

In der Laufzeit bleiben die Stufen, die Warteschlange und die Übergabe an Rechner. `reviewHasPassingEvidence` wird aus der Laufzeit weiter exportiert, damit bestehende Aufrufer nicht brechen.

## A3: Speicher-Bereich Workflow-Läufe (umgesetzt, erster Bereich)

- **`workflow/run-store.ts`** enthält die Klasse `WorkflowRuns`. Sie fasst jede Anweisung auf `workflow_runs` zusammen, die der Engine braucht:
  - öffnen, lesen und anlegen;
  - Notiz und Status setzen;
  - Status nur übernehmen, wenn er noch gilt (`claim`);
  - Nacharbeit zählen;
  - Versuche je Schritt zählen.
- **Methoden auf `…Statement`** geben die gebundene Anweisung für eine Transaktion zurück.
- **Der Engine schreibt kein SQL mehr auf `workflow_runs`.** Die Notiz wird an einer Stelle gekürzt.
- **Bewusst nicht verschoben:** Abfragen über mehrere Bereiche, etwa Board oder Sprints. Sie bleiben dort, wo sie gelesen werden.
- **Nächste Bereiche nach demselben Muster:** Tickets (`work/tasks.ts`) und Wissen (`knowledge/store.ts`). Jeder kommt erst, wenn an ihm ohnehin gearbeitet wird.

## E1: Bewertung der Ablaufschritte (umgesetzt)

- **`core/scorer.ts`** ist der Vertrag nach Mastras `createScorer`:
  - `defineScorer` erzeugt einen Scorer. Ein Wert wird auf 0 bis 1 begrenzt.
  - Bei vollem Wert entfällt die Begründung.
  - `runScorers` lässt einen fehlerhaften Scorer aus und bricht nicht ab.
- **`workflow/scorers.ts`** bewertet jeden fertigen Schritt mit Regeln, ohne Modellaufruf:
  - `handoff`: Die Übergabe für die nächste Rolle ist vorhanden.
  - `first_try`: wie viele Durchgänge der Schritt brauchte. Gilt nicht für die QA, weil sie nach jeder Nacharbeit erneut läuft.
  - `delivery_evidence`: nach der Umsetzung sind Pull Request, Commit und eine grüne Prüfung aufgezeichnet.
  - `qa_decided`: Die QA hat entschieden und Belege genannt.
- **Speicher:** Die Werte stehen in `step_scores` (Migration 0045), eine Zeile je Schritt und Scorer.
- **Abruf:**
  - `/api/deliveries` zeigt sie je Schritt.
  - `GET /api/workflow-scores` mittelt sie je Rolle und Scorer über 30 Tage.
- **Bewusst nicht umgesetzt:** ein Scorer, der ein Modell fragt. Er kostet bei jedem Schritt Tokens. Er kommt erst, wenn eine Regel nicht sieht, worauf es ankommt.
- **Noch offen:** eine Anzeige im Office. Sie folgt mit der nächsten Arbeit am Board, nach Freigabe der Gestaltung.

## Folgen

- `apps/api` hängt von `zod` ab (Version aus dem Katalog in `pnpm-workspace.yaml`, wie `packages/server`).
- **Strengere Prüfung:** Einige Meldungen an das Modell sind neu formuliert, und ein Werkzeug lehnt jetzt ab, was es früher still verworfen hat, etwa eine Rückfrage ohne Text. Bisher verlangte die Beschreibung für das Modell diese Argumente schon, nur der Code prüfte sie nicht.
- `step_scores` ist eine neue Tabelle (Migration 0045, Postgres-Schema nachgezogen, im Datenkatalog).
- Diese ADR wird mit jeder Phase um einen Abschnitt ergänzt.
