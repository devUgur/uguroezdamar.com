# ADR 0069: Wissenssystem Stufe 3 – erst messen, dann präziser suchen, Code als Graph

- **Status:** angenommen am 04.12.2026; W1 (Messung) gebaut am 04.12.2026, W2 bis W7 folgen
- **Datum:** 04.12.2026
- **Bezug:** [Plan Wissenssystem](../../product/knowledge-plan.md), [ADR 0037](0037-agent-memory-and-knowledge.md) (Gedächtnis und Wissen), [ADR 0056](0056-agent-building-blocks-like-mastra.md) G1 (Wissensgraph aus Bestandsdaten), [ADR 0040](0040-platform-core-and-providers.md) und [ADR 0045](0045-agent-runtime-independent-of-durable-objects.md) (Ports, Node-Host), [Audit vom 02.12.2026](../agent-platform-audit-2026-12.md)
- **Ergänzt:** ADR 0037 und ADR 0056 (G1). Beide bleiben gültig.

## Anlass

Die Wissenssuche der Agenten ist hybrid (FTS5 und Vectorize, RRF) und hat einen Graphen aus Bestandsdaten. Sie deckt aber den Code nicht ab, ordnet nicht nach Relevanz nach, und niemand weiß, wie gut sie findet. Der Masterplan hat am 30.11.2026 entschieden (E4), einen neuen Graphen erst zu bauen, wenn eine Messung zeigt, dass Kontext fehlt. Der Plan schlägt sieben Schritte vor, W1 bis W7, und beginnt mit der Messung.

## Entscheidungen des Owners (04.12.2026)

Ugur hat alle sechs Empfehlungen des Plans übernommen.

| # | Frage | Entscheidung |
| --- | --- | --- |
| E1 | Vertex AI einbinden? | Nein. Cloudflare (D1, Vectorize, Workers AI) bleibt Kern; pgvector kommt als zweiter Adapter für `VectorIndexPort` auf dem Node-Host (W4). |
| E2 | Graphdatenbank? | Nein. Der Graph bleibt in D1 und SQLite; Abfragen gehen bis Tiefe 3 mit Indizes und rekursiven CTEs. |
| E3 | Code-Graph womit? | TypeScript-Compiler für TypeScript-Projekte, Tree-Sitter für andere Sprachen, beides im Workstation-Container (W3). |
| E4 | Wissen für die CLIs auf den Rechnern? | Erst als Datei `.platform/context.md` vor dem Baseline-Commit (W4); MCP aus dem Container später. |
| E5 | Fakten von Agenten? | Ja, als „abgeleitet“ markiert; Aussagen des Owners gehen vor (W5). |
| E6 | Fremde Doku (W6)? | Erst nach W3 und nur, wenn Regressionsrunden an veraltetem Framework-Wissen scheitern. |

## Entscheidung

### Regel für jeden Baustein

Ein neuer Baustein der Suche (Reranker, Kontext je Abschnitt, Code-Graph, Fakten, Wiki) bleibt nur, wenn Recall@8 steigt oder die Laufmaße der Regressionsrunde sinken, ohne dass deren Ergebnis schlechter wird. Jeder Baustein ab W2 bekommt dafür einen Schalter je Projekt.

### W1: Abrufsammlung

- **Frage:** Eine Frage je Projekt mit den Quellen, die die Suche finden muss, so benannt wie im Index (`file:<pfad>`, `task:<id>`). Tabelle `retrieval_cases`, höchstens 80 je Projekt, eine Frage gibt es je Projekt nur einmal.
- **Vorschläge aus echten Läufen:** Ein `knowledge_search`, nach dem derselbe Lauf noch Dateien mit `repo_read_file` las (bis zur nächsten Suche), schlägt seine Frage mit diesen Dateien vor. Gelesen wird aus `tool_calls` (Argumente als gekürzte Vorschau, deshalb ohne JSON-Parser des Ganzen). Der Wartungslauf liest einmal am Tag die letzten zwei Tage, ein Klick des Owners die letzten 30 Tage. Ein Vorschlag zählt erst nach Bestätigung durch den Owner; ein verworfener kommt nicht wieder. Fragen, die der Owner selbst anlegt, gelten sofort.
- **Messung:** Eine Runde stellt jede bestätigte Frage eines Projekts genau so an `search()`, wie `knowledge_search` es tut, und speichert in `retrieval_rounds` Recall@8 (Anteil der erwarteten Quellen unter den ersten acht Treffern), MRR (1 durch den Rang des ersten richtigen Treffers), die mittlere Antwortzeit und wie viele Fragen der Vektorindex beantwortete. Kein Modell bewertet. Kosten: eine Einbettung je Frage. Eine Runde läuft nur auf Klick.
- **Laufmaße:** Die Regressionsrunde (`evaluation/regression.ts`) zeigt je Ticket die Werkzeugaufrufe und die verschiedenen per `repo_read_file` gelesenen Dateien über alle Läufe des Tickets, dazu die Mittel der Runde. Bei einer Umsetzung auf einem Rechner steht dort nichts, weil das CLI dort ohne die Werkzeuge der Plattform liest.
- **Sichtbar:** im Office unter *Einstellungen → Qualität*: Vorschläge bestätigen (Quellen dabei korrigieren) oder verwerfen, Fragen anlegen, messen, Ergebnisse je Frage. Eine erwartete Quelle, die nicht im Index steht, ist markiert: Sie kann nicht gefunden werden. Das ist heute bei Code der Fall und ist der Ausgangswert für W3.

### Routen

| Route | Zweck |
| --- | --- |
| `GET /api/retrieval?project=` | Fragen (ohne verworfene) und die letzten zwölf Messungen |
| `POST /api/retrieval/cases` | Frage des Owners `{ projectId, question, expected }` |
| `PUT /api/retrieval/cases/:id` | Vorschlag bestätigen oder verwerfen, Quellen ändern `{ status?, expected? }` |
| `DELETE /api/retrieval/cases/:id` | Frage entfernen; frühere Messungen bleiben |
| `POST /api/retrieval/propose` | Vorschläge aus den Läufen der letzten 30 Tage `{ projectId }` |
| `POST /api/retrieval/rounds` | jetzt messen `{ projectId, label? }` |

Alles außer Lesen braucht `organization:write`.

## Konsequenzen

- Migration `0077_retrieval_eval.sql`: zwei Tabellen und ein Index `tool_calls (tool, ts)`, damit der tägliche Lauf nicht die ganze Tabelle liest. Das Postgres-Schema ist nachgezogen.
- Die Messung zeigt heute vor allem, was fehlt: Fragen nach Code finden nichts, weil nur Doku und erledigte Aufgaben im Index stehen. Das ist gewollt und der Maßstab für W2 und W3.
- Auf dem Node-Host misst die Runde nur den Volltext, bis W4 pgvector bringt. Die Zahl „mit Vektoren“ zeigt das.
- Offen: W2 bis W7 nach dem Plan, jede Stufe gegen den Ausgangswert aus W1.
