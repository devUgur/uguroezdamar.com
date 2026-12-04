# Wissenssystem: RAG und Graph für die Agenten-Plattform

- **Stand:** 04.12.2026, angenommen; E1 bis E6 entschieden wie empfohlen ([ADR 0069](../architecture/decisions/0069-knowledge-system-stage-3.md)); W1 und W2 gebaut am 04.12.2026, W3 bis W7 offen
- **Autor:** Ugur Özdamar
- **Baut auf:** [ADR 0037](../architecture/decisions/0037-agent-memory-and-knowledge.md) (Gedächtnis und Wissen), [ADR 0056](../architecture/decisions/0056-agent-building-blocks-like-mastra.md) G1 (Wissensgraph aus Bestandsdaten), [Audit vom 02.12.2026](../architecture/agent-platform-audit-2026-12.md)
- **Verwandt:** [Graphify-Pilot](../operations/graphify.md) (lokaler Code-Graph dieses Repositorys), [Masterplan](office-master-plan.md) E4 vom 30.11.2026 („neu bauen erst, wenn eine Messung zeigt, dass Kontext fehlt“)

## 1. Kurzfassung und Einstufung

Die Plattform steht auf Stufe 2 von 4. Es gibt eine hybride Suche über die Doku, einen Graphen aus Bestandsdaten und ein Arbeitsgedächtnis. Das ist solider als die meisten Hobbyprojekte, deckt aber den Code selbst nicht ab.

Den größten Gewinn bringen jetzt fünf Bausteine, alle auf dem vorhandenen Cloudflare-Stack und ohne neue Datenbank:

1. ein Code-Graph,
2. Kontext vor jedem Abschnitt,
3. ein Reranker,
4. ein zeitliches Faktengedächtnis,
5. eine Messung der Trefferqualität.

| Stufe | Was sie kann | Wo wir stehen |
| --- | --- | --- |
| 1 Naives RAG | Vektorsuche über Textabschnitte | überschritten |
| 2 Hybrid und strukturiert | Volltext plus Vektoren (RRF), Graph aus Tickets, PRs, Commits und Doku, Arbeitsgedächtnis je Agent | heute (ADR 0037, ADR 0056 G1) |
| 3 Präzise und codebewusst | Kontext je Abschnitt, Reranking, Code-Graph aus dem Syntaxbaum, Abruf-Evals | Ziel dieses Plans, Schritte W1 bis W4 |
| 4 Agentisch und zeitlich | Fakten mit Gültigkeit über Zeit, Wissens-Agent, der selbst pflegt, projektübergreifendes Wissen, generiertes Projekt-Wiki | Schritte W5 bis W7, danach |

**Zu Vertex:** Vertex AI kann das alles auch (RAG Engine, Vector Search, Ranking API). Es bringt hier aber keinen Vorteil, der die Kosten und einen zweiten Cloud-Anbieter rechtfertigt (Abschnitt 5). Empfehlung: Cloudflare bleibt Kern, Vertex nur als austauschbarer Adapter, falls später nötig.

**Grenze aus dem Audit vom 02.12.2026:** keine eigene Graphdatenbank. Der Graph lebt weiter in D1 und SQLite, wie es Codebase-Memory und CodeGraph auch tun.

## 2. Ist-Stand im Repository

Erhoben auf `dev`, Commit `dd0a51c` vom 04.12.2026; am selben Tag gegen `344efc3` nachgeprüft. Gemessen am Stand der Technik ist das Fundament richtig gebaut. Es fehlen Abdeckung und Präzision.

| Baustein | Was er tut | Wo | Lücke |
| --- | --- | --- | --- |
| Wissensindex | Markdown nach Überschriften in Abschnitte bis 1.500 Zeichen; FTS5 (BM25) in D1, Vektoren `@cf/baai/bge-m3` (1.024 Dimensionen) in Vectorize; Fusion per RRF (k = 60) | `knowledge/store.ts`, `chunk.ts`, ADR 0037 | nur README, `AGENTS.md`, `docs/**/*.md` und erledigte Aufgaben, kein Code; kein Reranking; Abschnitte ohne Kontext |
| Indexer | Durable Object je Projekt, Etappen zu 15 Dateien, überspringt unveränderte Blobs; startet per Knopf „Wissen aktualisieren“ und bei jedem Push auf den Integrationsbranch (`github/events/push.ts`) | `knowledge/indexer.ts` | – |
| Wissensgraph | 14 Knotenarten (Projekt bis Datei) und 14 Kanten (`depends_on`, `touches`, `mentions` …), mit Beleg je Kante, ohne Modellaufruf; aus Bestandstabellen plus `graph_edges` | `knowledge/graph.ts`, Migration `0044`, ADR 0056 G1 | Die Datei ist das kleinste Element: keine Funktionen, Aufrufe, Importe, Endpunkte |
| Arbeitsgedächtnis | ein Dokument je Agent und Projekt, bis 4.000 Zeichen, mit Fassungen | `knowledge/memory.ts`, Migrationen `0019` und `0051` | Freitext, keine Fakten mit Gültigkeit; nicht durchsuchbar |
| Werkzeuge | `knowledge_search` (6 Treffer), `graph_neighbors` (Tiefe 1 oder 2), `memory_update` | `tools/knowledge.ts` | kein Werkzeug für Symbole, Aufrufer oder „was bricht, wenn …“ |
| Messung | Regressionsrunden messen ganze Läufe | `evaluation/regression.ts` | kein Maß dafür, ob die Suche das Richtige findet |
| Node-Host | gleiche API ohne Cloudflare | `node/storage.ts` (`noVectors`) | läuft ohne Vektoren, nur Volltext |

Die Coding-CLIs auf den Rechnern (ADR 0052) sehen den ganzen Checkout und suchen selbst mit grep. Vom Wissensindex profitieren sie heute gar nicht.

Lokal gibt es seit dem 26.11.2026 den [Graphify-Pilot](../operations/graphify.md): ein Code-Graph nur dieses Repositorys (2.523 Knoten, 5.948 Beziehungen, 116 Communities), ohne Modell und ohne Anbindung an die Plattform. Er ist ein Vergleichswert für W3, kein Ersatz.

## 3. Stand der Technik (Dezember 2026)

Gute Ergebnisse entstehen 2026 nicht durch eine größere Vektordatenbank. Sie entstehen aus präzisem Abruf, Struktur und einem Agenten, der gezielt nachfragt. Sechs Muster sind belegt:

1. **Kontext je Abschnitt und Reranking.** Anthropic stellt jedem Abschnitt vor dem Indexieren eine kurze Einordnung voran („Contextual Retrieval“). Das senkt fehlgeschlagene Abrufe um 49 %, zusammen mit Reranking um 67 % ([Anthropic](https://www.anthropic.com/news/contextual-retrieval)). Cloudflare bietet mit `@cf/baai/bge-reranker-base` einen Cross-Encoder in Workers AI ([Doku](https://developers.cloudflare.com/workers-ai/models/bge-reranker-base/)).
2. **Hybrid statt nur Vektor.** Cloudflare AI Search macht hybride Suche seit der allgemeinen Verfügbarkeit am 01.10.2026 zum Standard. Das haben wir schon.
3. **Code als Graph statt als Text.** Werkzeuge wie Codebase-Memory parsen den Code mit Tree-Sitter und legen Symbole, Aufrufe und Importe in eine einzige SQLite-Datei; Agenten fragen über MCP ab ([arXiv 2603.27277](https://arxiv.org/abs/2603.27277)). CodeGraph meldet für Claude Code 58 % weniger Werkzeugaufrufe und 22 % weniger Zeit. Laut derselben Arbeit verbesserte RepoGraph bestehende Agenten auf SWE-bench relativ um 32,8 %.
4. **GraphRAG nur, wo es passt.** Benchmarks von KDD 2026 und ICLR 2026 zeigen: Graph-RAG und klassisches RAG ergänzen sich, keines gewinnt immer ([arXiv 2502.11371](https://arxiv.org/abs/2502.11371), [arXiv 2506.05690](https://arxiv.org/abs/2506.05690)). Entity-Extraktion per LLM über alle Dokumente lohnt sich für Querschnittsfragen, nicht für Code.
5. **Gedächtnis mit Zeit.** Graphiti (Zep) speichert Fakten als Kanten mit Gültigkeitsfenster und markiert überholte Fakten als ungültig, statt sie zu löschen ([GitHub](https://github.com/getzep/graphiti), [arXiv 2501.13956](https://arxiv.org/abs/2501.13956)). Genau das fehlt unserem Arbeitsgedächtnis: „Seit 30.11. Workers Paid“ ersetzt „Free Plan“.
6. **Generiertes Projekt-Wiki.** DeepWiki-Open und CodeWiki erzeugen aus einem Repository eine Wiki-Struktur mit Architektur und Diagrammen; Fragen laufen per RAG gegen diese Seiten ([CodeWiki, arXiv 2510.24428](https://arxiv.org/abs/2510.24428)). Die Zusammenfassungen sind selbst gute Suchtreffer für „wie funktioniert X“-Fragen.

Gemeinsam ist allen: Abruf ist ein Werkzeug, das der Agent mehrfach aufruft und kombiniert, kein einmaliger Kontextblock vor dem Prompt.

## 4. Vergleich ähnlicher Open-Source-Projekte

Kein Projekt passt fertig auf unseren Stack: Die meisten laufen in Python mit Neo4j oder einem eigenen Server. Die Ideen lassen sich aber gut übernehmen, wie schon bei Mastra (ADR 0037). Stand der Versionen: 10.11.2026.

| Projekt | Ansatz | Speicher | Übernehmen | Nicht übernehmen |
| --- | --- | --- | --- | --- |
| Codebase-Memory | Tree-Sitter-Graph über 66 Sprachen, Aufruf-Auflösung, Communities (Louvain), 14 Werkzeuge per MCP | eine SQLite-Datei | Schema für Symbole und Kanten, inkrementelles Nachführen, Werkzeugzuschnitt | eigener Server |
| CodeGraph | Symbolgraph plus `codegraph_explore` für Claude Code, Codex und andere | lokale SQLite | ein Erkundungswerkzeug statt vieler kleiner; Messung mit und ohne Graph | Installer, der `AGENTS.md` beschreibt |
| StakGraph | Funktionen, Endpunkte, Datenmodelle, Tests als Graph; dazu Features, PRs, Commits | Neo4j | Knotenarten Endpunkt, Datenmodell, Test | Neo4j |
| LightRAG (MIT) | Entitäten und Beziehungen per LLM, Abruf auf zwei Ebenen | viele Backends | zweistufige Suche für Doku-Querschnitt | Extraktion über alles |
| Microsoft GraphRAG | Communities und deren Zusammenfassungen beim Indexieren | Dateien, Parquet | Zusammenfassung je Bereich vorab | teure Vollindexierung |
| Graphiti (Apache-2.0) | zeitlicher Kontextgraph: Episoden, Fakten mit Gültigkeit, hybride Suche | Neo4j oder FalkorDB | Bi-Temporalität, Ungültig-Setzen statt Löschen | Graphdatenbank |
| Cognee | Gedächtnis-Pipeline aus Dokumenten | mehrere | – | überschneidet sich mit Graphiti |
| DeepWiki-Open / CodeWiki | Wiki je Repository mit Architektur, Diagrammen und „Ask“ | Embeddings und Dateien | Wiki-Seiten als eigene Wissensquelle | eigene Oberfläche |
| Cloudflare AI Search | verwaltete Pipeline: Zerlegen, Embedding, BM25, Reranking | R2 und Vectorize | als Option für externe Doku (Bibliotheken) | als Ersatz für den eigenen Index |

**Einordnung:** Am nächsten an uns liegen Codebase-Memory und CodeGraph, weil sie wie wir SQLite nutzen und die Agenten per Werkzeug fragen lassen. Graphiti liefert die beste Idee für das Gedächtnis, LightRAG und GraphRAG die besten für Querschnittsfragen über viele Dokumente.

## 5. Speicherwahl: Vertex, Cloudflare, Postgres

**Empfehlung:** Vectorize plus D1 bleiben Kern in der Cloud. pgvector kommt als zweiter Adapter für den Node-Host dazu. Vertex wird nicht gebaut. Der Kern spricht schon heute nur mit `VectorIndexPort` und `SqlPort` (ADR 0040, ADR 0045), jeder Anbieter bleibt also austauschbar.

| Option | Was es ist | Kosten | Passt zu uns | Urteil |
| --- | --- | --- | --- | --- |
| Vectorize + D1 (FTS5) | eigener Index, läuft schon | im Workers-Paid-Plan; Embeddings und Reranker über Workers AI | Mandantenfilter, Graph und Gedächtnis in derselben D1 | Kern |
| Cloudflare AI Search | verwaltete Pipeline auf R2 und Vectorize, hybrid und Reranking | Semantik 0,75 $ je 1.000 Anfragen, Volltext 0,10 $; Embedding und Reranking mit ausgewählten Modellen inklusive | gut für fremde Doku-Sammlungen; eigene Zerlegung, Kontexte und Graph gingen verloren | Option für Bibliotheks-Doku (W6) |
| pgvector auf Postgres | Vektoren in derselben Datenbank wie der Node-Host (PGlite oder Postgres) | keine Zusatzkosten | schließt die Lücke „Node-Host ohne Vektoren“ | zweiter Adapter |
| Vertex AI RAG Engine | verwaltetes RAG bei Google | Das verwaltete Backend ist eine Spanner-Instanz, die je Instanz abgerechnet wird; Reranking über die Ranking API kostet extra | zweiter Cloud-Anbieter, zweite Abrechnung, Daten verlassen Cloudflare | nicht bauen |
| Vertex AI Search | Suchmaschine über eigene Daten | Standard 1,50 $ je 1.000 Anfragen, Testkontingent 10.000 Anfragen je Monat | wie oben | nicht bauen |

**Warum nicht Vertex:** Bei Google gibt es für uns nur Pay-as-you-go, und die Plattform soll so kostenlos wie möglich bleiben. Eine Spanner-Instanz läuft dauerhaft und kostet auch ohne Anfragen. Vertex hat außerdem nichts, was die Agenten besser macht und das wir nicht schon haben oder billig ergänzen: Hybrid und Reranking haben wir, das Embedding-Modell ist austauschbar. Sollen es später Gemini-Embeddings sein, läuft das über die Gemini-API in `embed()`, ohne Vertex-Projekt.

**Keine Graphdatenbank (Neo4j, FalkorDB):** Unsere Abfragen sind Nachbarschaften mit Tiefe 1 bis 3 innerhalb eines Projekts. Das schafft SQLite mit Indizes und rekursiven CTEs, wie Codebase-Memory zeigt. Eine Graphdatenbank wäre ein weiterer Dienst ohne Free-Tier auf Cloudflare.

## 6. Zielarchitektur

Drei Eingänge füllen fünf Schichten in derselben D1 und demselben Vectorize-Index. Alles läuft über eine Suchpipeline: Cloud-Agenten nutzen sie als Werkzeuge, die Rechner bekommen sie als vorbereitete Kontextdatei.

| Eingang | Füllt |
| --- | --- |
| Repository (Push über den GitHub-Eingang, Workstation-Container) | 1 Code-Graph, 2 Dokumente, 5 Projekt-Wiki |
| Arbeit (Tickets, Sprints, Läufe, PRs, Commits) | 3 Arbeit und Ereignisse |
| Gespräche und Läufe (Nachrichten des Owners, Abschluss eines Laufs) | 4 Fakten-Gedächtnis |

```text
Repository ─┐                         ┌─ knowledge_search, code_explore, code_impact,
Arbeit     ─┼─► 5 Schichten in D1 ──► Suchpipeline ─┤   graph_neighbors, facts_recall (Cloud-Agenten)
Gespräche  ─┘   und Vectorize         └─ .platform/context.md (Coding-CLIs auf Rechnern)
```

## 7. Wissensschichten im Detail

Fünf Schichten, alle je Mandant und Projekt, alle in D1 (Text, Graph) und Vectorize (Vektoren). Neu sind die Schichten 1, 4 und 5; die Schichten 2 und 3 werden besser.

### 7.1 Code-Graph (neu)

Funktionen, Klassen, Routen, Komponenten, Tabellen und Tests werden Knoten; Aufrufe, Importe und Tests werden Kanten.

- **Wo geparst wird:** nicht im Worker, sondern im Workstation-Container (ADR 0036), der schon für `sandbox_run` auscheckt. Dort läuft ein neuer Befehl `index`: für TypeScript über den TypeScript-Compiler (genaue Auflösung von Importen und Aufrufen), für andere Sprachen über Tree-Sitter. Ergebnis ist ein JSON mit Symbolen und Kanten, das die API übernimmt.
- **Tabellen:** `code_symbols` (Projekt, Repository, Commit, Pfad, Art, Name, voller Name, Zeilen, Signatur, Doku-Kommentar, Hash) und `code_edges` (`calls`, `imports`, `extends`, `implements`, `renders`, `tests`, `routes_to`, `reads_table`, `writes_table`).
- **Anschluss:** Die vorhandenen Dateiknoten bekommen `contains`-Kanten zu ihren Symbolen. So führt ein Weg von Ticket über PR, Commit und Datei bis zur Funktion.
- **Suchbar:** Je Symbol ein kurzer Abschnitt aus Signatur, Doku-Kommentar und Pfad, mit Vektor und Volltext. Damit findet „wo wird die Freigabe geprüft“ die Funktion und nicht nur ein Doku-Kapitel.
- **Aktuell halten:** Auslöser ist der Push auf den Integrationsbranch über den vorhandenen GitHub-Eingang (`github_inbox`, `github/events/push.ts`), der heute schon den Dokumentindex anstößt. Neu geparst werden nur geänderte Dateien und deren direkte Nutzer.

### 7.2 Dokumente (besser)

- **Kontext je Abschnitt:** Beim Indexieren schreibt ein günstiges Modell (Alias `worker-cheap`) ein bis zwei Sätze, wo der Abschnitt steht und worum es geht. Diese Sätze kommen vor den Abschnitt, für den Vektor und für FTS5. Nur geänderte Abschnitte kosten etwas.
- **ADRs als Entscheidungen:** Status, Datum und „Ersetzt“ oder „Ergänzt“ aus dem Kopf jeder ADR werden Knoten `decision` mit Kanten `supersedes`. Ein Treffer in einer ersetzten ADR trägt in der Antwort den Hinweis „ersetzt durch ADR 00xx“. Das verhindert, dass Agenten alten Regeln folgen.
- **Mehr Quellen:** `AGENTS.md` und Skills unverändert; dazu `PRODUCT.md`, `docs/design/**` und Abschlussnotizen von Sprints.

### 7.3 Arbeit und Ereignisse (wie heute)

Der Graph aus Tickets, Sprints, Läufen, PRs und Commits bleibt, wie er ist. Neu sind nur Kanten von Commits zu Symbolen (über Diff-Zeilen) und von Tickets zu den Bildschirmen im Entwurf des Designers.

### 7.4 Fakten-Gedächtnis (neu, nach Graphiti)

Eine Tabelle `facts` mit Subjekt, Aussage, Objekt, `valid_from`, `valid_to`, `recorded_at`, Beleg (Lauf, Nachricht, Commit, ADR) und Urheber.

- **Wie Fakten entstehen:** Am Ende eines Laufs schlägt das günstige Modell höchstens fünf Fakten vor.
- **Widersprüche:** Ein neuer Fakt, der einem alten widerspricht, setzt dessen `valid_to`, statt ihn zu löschen. So bleibt nachvollziehbar, was wann galt.
- **Kontrolle:** Der Owner sieht und korrigiert Fakten im Office unter *Wissen*. Fakten aus seinen eigenen Nachrichten gelten sofort; Fakten, die Agenten ableiten, sind markiert.
- **Arbeitsgedächtnis:** Es bleibt als kurzer Notizzettel, wie es ist. Die Fakten sind das durchsuchbare Langzeitgedächtnis.

### 7.5 Projekt-Wiki (neu, nach DeepWiki und CodeWiki)

Je Bereich des Code-Graphen (Communities, also eng verbundene Module) schreibt der Alias `planner-strong` eine Seite: Zweck, wichtige Symbole, Abläufe, Abhängigkeiten. Neu geschrieben wird eine Seite nur, wenn sich ihr Bereich geändert hat. Die Seiten sind Suchtreffer für „wie funktioniert X“ und im Office lesbar. Sie landen nie automatisch im Repository; ein Agent darf sie per PR nach `docs/` vorschlagen.

## 8. Abruf zur Laufzeit

Agenten holen Wissen über wenige, starke Werkzeuge und kombinieren sie selbst. Vorab im Prompt steht nur, was jeder Lauf braucht.

**Vorab im Prompt (wie heute, ergänzt):** Arbeitsgedächtnis, die Kurzzeilen der Skills und höchstens fünf gültige Fakten, die zum Ticket passen (Volltext auf Titel und Bereich, ohne Modellaufruf).

**Suchpipeline hinter `knowledge_search`:**

1. FTS5 und Vectorize liefern je 30 Kandidaten, gefiltert nach Mandant, Projekt und optional Art (`doc`, `code`, `fact`, `wiki`, `task`).
2. Fusion per RRF wie heute.
3. Die besten 30 bewertet der Reranker `@cf/baai/bge-reranker-base` neu. Fällt er aus, bleibt die RRF-Reihenfolge, so wie heute der Volltext ohne Vektoren trägt.
4. Die besten 8 bekommen je eine Zeile Graph-Kontext: „ersetzt durch ADR 0067“, „wird aufgerufen von 4 Stellen“, „zuletzt geändert in UGR-42“.
5. Jeder Treffer trägt Quelle, Art und Fassung, damit der Agent zitieren kann.

**Werkzeuge:**

| Werkzeug | Für | Antwort |
| --- | --- | --- |
| `knowledge_search` (erweitert) | „Was wissen wir über …“ | Treffer aller Arten, reranked, mit Graph-Zeile |
| `code_explore` (neu) | „Wie funktioniert …“, „wo passiert …“ | Symbole mit Signatur, die wichtigsten Codezeilen, Aufrufer, Aufgerufene, Tests; nach dem Muster von `codegraph_explore` ein Werkzeug statt fünf |
| `code_impact` (neu) | „Was bricht, wenn ich … ändere“ | Rückwärtskanten bis Tiefe 3, betroffene Tests, offene Tickets im selben Bereich |
| `graph_neighbors` | Zusammenhänge von Ticket, PR, Datei | wie heute, jetzt bis zur Funktion |
| `facts_recall` (neu) | „Was gilt zu …“, auch „zum Zeitpunkt X“ | gültige Fakten mit Beleg; mit `as_of` auch frühere |
| `memory_update` | Notizzettel | wie heute |

**Rechner mit Coding-CLI:** Die Container erreichen nur die Hosts ihres CLI (ADR 0052). Deshalb legt die Plattform vor dem Lauf eine Datei `.platform/context.md` in den Checkout, wie die Skills im Skills-Plan: die betroffenen Symbole des Tickets, ihre Aufrufer und Tests, gültige Fakten und ADRs zum Bereich. Die Datei steht vor dem Baseline-Commit und erscheint nie im Pull Request. Später können die CLIs dieselben Werkzeuge über den MCP-Server der Plattform fragen (E4).

**Budget:** Drei neue Werkzeugbeschreibungen erhöhen das Budget in `tests/api-tool-contract.test.ts` (heute `SPEC_BUDGET_CHARS = 15_100`). `code_explore` und `code_impact` bekommen nur Entwickler, DevOps, Reviewer und Planer; der Assistent bekommt `knowledge_search` und `facts_recall`.

## 9. Qualität messen

Ohne Messung lässt sich nicht sagen, ob ein neuer Baustein hilft. Deshalb kommt die Messung zuerst (W1), wie es das Audit vom 02.12.2026 für die Agenten verlangt und E4 im Masterplan vom 30.11.2026 als Bedingung für einen neuen Graphen setzt.

- **Abrufsammlung:** 40 bis 60 Fragen je Projekt, jede mit den Quellen, die gefunden werden müssen (Datei, Symbol, ADR, Fakt). Sie entstehen aus echten Läufen: Jede Suche, nach der ein Agent dieselbe Datei doch per `repo_read_file` lesen musste, ist ein Kandidat. Der Owner bestätigt die erwarteten Quellen im Office.
- **Maße:** Trefferquote unter den ersten 8 (Recall@8), Rang des ersten richtigen Treffers (MRR), Antwortzeit, Kosten je Anfrage. Gerechnet wird ohne Modell als Richter.
- **Laufmaße:** In den vorhandenen Regressionsrunden (`evaluation/regression.ts`) kommen zwei Zahlen dazu: Werkzeugaufrufe je Ticket und gelesene Dateien je Ticket. CodeGraph nennt genau diese Größen als Gewinn; wir prüfen sie an unseren eigenen Tickets.
- **Regel:** Ein Baustein bleibt nur, wenn Recall@8 steigt oder die Laufmaße sinken, ohne dass die Regressionsrunde schlechter wird. Sonst wird er abgeschaltet. Jeder Baustein hat dazu einen Schalter je Projekt in KV.

## 10. Kosten und Grenzen

Die laufenden Kosten bleiben klein, weil teure Modellarbeit nur beim Indexieren und nur für Geändertes anfällt. Abfragen kosten fast nichts.

| Posten | Wann | Treiber | Größenordnung |
| --- | --- | --- | --- |
| Code-Graph | je Push | Containerzeit der Workstation, kein Modell | Minuten Rechenzeit, keine Tokens |
| Kontext je Abschnitt | je geändertem Abschnitt | ein Aufruf `worker-cheap`, Dokument als gecachter Präfix | Anzahl geänderter Abschnitte × ca. 100 Ausgabetokens |
| Embeddings | je geändertem Abschnitt | `bge-m3` in Workers AI | wie heute |
| Reranking | je Suche | `bge-reranker-base`, 30 Kandidaten | laut einer Preisliste 0,003 $ je 1 Mio. Eingabetokens; vor dem Bau in der Cloudflare-Abrechnung prüfen |
| Fakten | je Lauf | ein Aufruf `worker-cheap` | höchstens 5 Fakten je Lauf |
| Wiki | je geändertem Bereich | `planner-strong`, am besten über das Abo auf einem Rechner (ADR 0058, B3) | einmal je Bereich und Änderung |

**Vor dem Bau zu prüfen:**

- Größe der D1-Datenbank und Anzahl der Vektoren je Index beim Code-Graphen großer Repositories. Bei Bedarf bekommt der Code-Graph eine eigene D1-Datenbank.
- Die Eingabelänge des Rerankers ist kurz, laut einer Modellübersicht 512 Tokens. Abschnitte werden für das Reranking deshalb gekürzt, nicht für die Antwort.
- Es gibt keinen Lauf, der von sich aus das ganze Repository neu indexiert. Volle Läufe startet nur der Owner.

## 11. Umsetzung in Schritten

Sieben Pull Requests nach `dev`, in dieser Reihenfolge. W1 bis W4 bringen Stufe 3, W5 bis W7 Stufe 4. Jeder Schritt hat einen Schalter je Projekt und bleibt nur, wenn die Messung aus W1 ihn trägt.

| Schritt | Inhalt | Fertig, wenn |
| --- | --- | --- |
| W1 Messen (**gebaut 04.12.2026**) | Abrufsammlung je Projekt (Tabelle, Office-Ansicht zum Bestätigen), Recall@8 und MRR als Runde ohne Modell; Werkzeugaufrufe und gelesene Dateien je Ticket in der Regressionsrunde | Es gibt einen Ausgangswert für uguroezdamar (offen: Fragen bestätigen, erste Messung) |
| W2 Präziser finden (**gebaut 04.12.2026**) | Reranker in `search()`; Kontext je Abschnitt beim Indexieren; ADRs als `decision` mit `supersedes` | Recall@8 steigt gegenüber W1; ein Treffer in einer ersetzten ADR trägt den Hinweis (offen: messen mit Reranker, dann Kontext einschalten und erneut messen) |
| W3 Code-Graph | Befehl `index` im Workstation-Container (TypeScript-Compiler, Tree-Sitter für andere Sprachen); `code_symbols`, `code_edges`; Symbolabschnitte im Index; Werkzeuge `code_explore`, `code_impact`; Neuparsen beim Push wie der Dokumentindex | Bei Tickets der Regressionsrunde sinken Werkzeugaufrufe oder gelesene Dateien, ohne schlechteres Ergebnis |
| W4 Rechner und Node-Host | `.platform/context.md` vor dem Baseline-Commit; Adapter pgvector für `VectorIndexPort` auf dem Node-Host | Ein Rechner-Ticket zeigt die Datei im Transkript; der Node-Host findet per Vektor |
| W5 Fakten-Gedächtnis | Tabelle `facts` mit Gültigkeit; Vorschläge am Ende eines Laufs; Widerspruch setzt `valid_to`; `facts_recall`; Ansicht und Korrektur im Office unter *Wissen* | Eine geänderte Tatsache („Workers Paid seit 30.11.“) ersetzt die alte, und beide sind mit Zeitraum sichtbar |
| W6 Fremde Doku (optional) | Doku der Bibliotheken in der Version aus `package.json`, je eine AI-Search-Instanz, Werkzeug `docs_search` | Ein Agent zitiert die passende Next.js-Doku statt seines Trainingsstands |
| W7 Projekt-Wiki | Seite je Code-Bereich, nur bei Änderung neu; Ansicht im Office; Vorschlag nach `docs/` per PR | Die Seiten erscheinen als Treffer, und der Owner kann sie lesen |

**Doku im selben Pull Request** (`AGENTS.md`): eine neue ADR „Wissenssystem Stufe 3“, die ADR 0037 und ADR 0056 (G1) ergänzt, dazu `apps/api/README.md` und der Abschnitt Wissen im Masterplan. Jede neue D1-Migration zieht das Postgres-Schema nach (`pnpm --filter @ugur/node-host pg:schema`).

**Korrektur gegenüber dem Entwurf vom 04.12.2026:** Der Entwurf nannte als Lücke des Indexers „Start nur per Knopf“ und plante in W2 die Neuindexierung beim Push. Die gibt es schon: `github/events/push.ts` startet den Indexer bei jedem Push auf den Integrationsbranch. Der Punkt entfällt in W2; W3 nutzt denselben Auslöser für den Code-Graphen.

**W2, wie gebaut (04.12.2026):** Schalter je Projekt in KV (Reranker an, Kontext aus). `search()` holt je 30 Kandidaten, fusioniert per RRF und ordnet mit `@cf/baai/bge-reranker-base` neu; fällt er aus, bleibt RRF. Kontext je Abschnitt schreibt `worker-cheap` beim Indexieren, ein Aufruf je Dokument, unveränderte Abschnitte behalten ihren. Umschalten startet einen vollen Indexlauf, ein Push nur für Geändertes. ADRs sind Knoten `decision` mit Kanten `supersedes`, `partly_supersedes`, `amends` aus ihren Köpfen; Treffer aus ersetzten ADRs tragen den Hinweis. Eine Messung zeigt die Zahlen mit und ohne Reranker. Migration `0078`. Einzelheiten in ADR 0069.

**W1, wie gebaut (04.12.2026):** Tabellen `retrieval_cases` und `retrieval_rounds` (Migration `0077`), Modul `apps/api/src/evaluation/retrieval.ts`, Routen unter `/api/retrieval`. Vorschläge liest der Wartungslauf einmal am Tag aus `tool_calls`, der Owner kann sie per Klick für 30 Tage holen. Die Regressionsrunde zeigt Werkzeugaufrufe und gelesene Dateien je Ticket, außer bei Umsetzungen auf einem Rechner. Im Office unter *Einstellungen → Qualität*. Einzelheiten in ADR 0069.

## 12. Entscheidungen

Sechs Fragen hat der Owner vor W1 entschieden. Am 04.12.2026 hat er alle Empfehlungen übernommen ([ADR 0069](../architecture/decisions/0069-knowledge-system-stage-3.md)).

| # | Frage | Entscheidung | Warum |
| --- | --- | --- | --- |
| E1 | Vertex AI einbinden? | Nein. Cloudflare bleibt Kern, pgvector als zweiter Adapter. | Dauerkosten der Spanner-Instanz, zweiter Anbieter, kein Qualitätsgewinn |
| E2 | Graphdatenbank (Neo4j, FalkorDB)? | Nein, Graph in D1 und SQLite. | Audit vom 02.12.2026; Abfragetiefe 1 bis 3 reicht; Codebase-Memory zeigt, dass SQLite trägt |
| E3 | Code-Graph mit TypeScript-Compiler oder nur Tree-Sitter? | Beides: TypeScript-Compiler für TS-Projekte wie dieses Monorepo, Tree-Sitter für den Rest | Genaue Auflösung von Importen und Aufrufen nur mit dem Compiler |
| E4 | Wie bekommen CLIs auf den Rechnern das Wissen? | Erst `.platform/context.md` (W4), MCP aus dem Container später | Der Container darf heute nur die Hosts seines CLI erreichen (ADR 0052); eine Datei braucht keine neue Freigabe im Netz |
| E5 | Dürfen Agenten Fakten selbst festlegen? | Ja, aber markiert als abgeleitet; Aussagen des Owners gelten vorrangig | Ohne automatische Fakten bleibt das Gedächtnis leer; die Markierung hält es prüfbar |
| E6 | Fremde Doku (W6) bauen? | Erst nach W3 und nur, wenn Agenten in den Regressionsrunden an veraltetem Framework-Wissen scheitern | Next.js bringt heute schon passende Doku in `node_modules` mit (`AGENTS.md`) |

**Bewusst nicht:**

- Keine Vollextraktion aller Dokumente zu Entitäten per LLM nach Microsoft GraphRAG. Teuer, und für Code trägt der Syntaxbaum mehr.
- Kein RAG-Block, der automatisch vor jeden Prompt gesetzt wird. Abruf bleibt ein Werkzeug.
- Kein Framework (LangChain, LlamaIndex, Mastra Memory) als Laufzeit. Begründung wie in ADR 0037.

## 13. Quellen

- Repository `devUgur/uguroezdamar.com`, Branch `dev`: `docs/architecture/decisions/0037-agent-memory-and-knowledge.md`, `apps/api/src/knowledge/` (`store.ts`, `chunk.ts`, `graph.ts`, `indexer.ts`, `memory.ts`), `apps/api/src/tools/knowledge.ts`, `apps/api/src/github/events/push.ts`, Migration `0044_graph_edges.sql`, `apps/api/src/evaluation/regression.ts`, `apps/api/src/node/storage.ts`, `docs/architecture/agent-platform-audit-2026-12.md`
- [Anthropic: Contextual Retrieval](https://www.anthropic.com/news/contextual-retrieval)
- Cloudflare: AI Search allgemein verfügbar (01.10.2026); [Workers AI: bge-reranker-base](https://developers.cloudflare.com/workers-ai/models/bge-reranker-base/)
- Vertex AI RAG Engine: Abrechnung; Vertex AI Search: Preise
- [Codebase-Memory (arXiv 2603.27277)](https://arxiv.org/abs/2603.27277), CodeGraph, StakGraph
- [Graphiti](https://github.com/getzep/graphiti), [Zep-Paper (arXiv 2501.13956)](https://arxiv.org/abs/2501.13956)
- [RAG vs. GraphRAG, KDD 2026 (arXiv 2502.11371)](https://arxiv.org/abs/2502.11371), [When to use Graphs in RAG, ICLR 2026 (arXiv 2506.05690)](https://arxiv.org/abs/2506.05690)
- GraphRAG-Frameworks im Überblick, Stand 10.11.2026
- DeepWiki-Open, [CodeWiki (arXiv 2510.24428)](https://arxiv.org/abs/2510.24428)
- Reranker-Preis: cloudprice; Eingabelänge: LLM Reference
