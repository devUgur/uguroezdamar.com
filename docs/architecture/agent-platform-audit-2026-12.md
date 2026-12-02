# Audit der Agentenplattform (02.12.2026)

Gelesen wurden `apps/api/src` (Agenten, Laufzeit, Werkzeuge, Workflows, Gedächtnis, Verbrauch), die Agentenansicht im Office und der Stand der Technik aus den Dokumentationen von Anthropic, Cloudflare, OpenTelemetry, dem MCP-Projekt und anderen. Befunde aus dem Code sind mit Datei belegt; die schärfsten habe ich selbst nachgeprüft (mit ✔ markiert), der Rest stammt aus einer Lesung von einem Tag und ist vor einem Umbau gegenzulesen. Aussagen über fremde Produkte stammen aus deren Doku und sind nicht ausprobiert.

## Urteil

Das Fundament ist gut und an den richtigen Stellen streng: Ports zwischen Kern und Host, eine Policy vor jedem schreibenden Werkzeug, ein Verbrauchsbuch, durch das jeder Modellaufruf geht, Workflows als gewöhnlicher Code, die Arbeit am Code bei den Coding-CLIs auf den Rechnern. Das entspricht dem, was Anthropic für solche Systeme empfiehlt: die einfachste Lösung, feste Abläufe als Code, Agenten nur dort, wo Beweglichkeit nötig ist.

Was fehlt, ist nicht mehr Technik, sondern drei Dinge in dieser Reihenfolge: **messen, ob die Agenten gute Arbeit liefern**, **Rollen und Regeln als Daten statt als Code**, **ein Gedächtnis, das man lesen und pflegen kann**. Graphdatenbank, Agent-zu-Agent-Protokoll und mehr Rollen lohnen erst danach.

## Befunde

### 1. Rollen, Skills, Werkzeuge: statisch

| Stand | Beleg |
| --- | --- |
| Sieben Rollen mit Prompt, Werkzeugliste und Modell-Alias stehen im Code | `agents/registry.ts`, `core/agent.ts` („A role is code“) |
| Die Tabellen `agents.tools` und `agents.model_alias` gibt es doppelt zum Code und sie werden nicht gelesen | `migrations/0023`, `agents/describe.ts` |
| Sechs Skills im Code; die Plattform gibt sie nur in Workflow-Schritten mit, nie im freien Gespräch ✔ | `skills/catalog.ts`, `workflow/steps.ts:125` |
| Tech Lead, Scrum Master und DevOps sind definiert, haben aber keinen Workflow-Schritt | `workflow/flows.ts`, `docs/architecture/agents-operating-model.md` |
| `memory_save` und `sandbox_run` gehören keiner Rolle ✔ | `agents/registry.ts` |
| Policy-Klasse je Werkzeug ist ein `switch` über den Namen | `policy/catalog.ts` |

**Empfehlung.** Rollen und Skills als Dateien im Format, das sich durchgesetzt hat: je Rolle eine Markdown-Datei mit Kopf (Beschreibung, Werkzeuge, Modell, Skills) und dem Prompt als Text, je Skill ein Ordner mit `SKILL.md`. Das ist das Format der Agent Skills und der Subagenten von Claude Code; dieselben Dateien können die Coding-CLIs auf den Rechnern direkt lesen. Geladen aus dem Repository (Git bleibt die Quelle, wie bei den Inhalten), nicht aus einer Bearbeitungsmaske. Eine neue Rolle ist dann eine Datei, kein Release. Die drei Rollen ohne Schritt werden Skills des Planers (teils schon geschehen, ADR 0058) oder entfallen.

**Risiko:** Verhalten wandert vom Code in Text. Ohne Messung (Punkt 5) merkt niemand, wenn eine geänderte Regel die Arbeit verschlechtert.

### 2. Werkzeuge und Protokolle

| Stand | Beleg |
| --- | --- |
| 29 Werkzeuge, fest je Rolle zugeteilt | `tools/names.ts`, `tools/registry.ts` |
| Die Plattform ist MCP-Server (7 Werkzeuge, Token je Gerät), aber kein MCP-Client ✔ | `mcp/server.ts` |
| Werkzeugergebnisse werden bei 20.000 Zeichen abgeschnitten, ältere auf 600 | `runtime/loop.ts`, `runtime/context.ts` |

**Empfehlung.** Die Plattform als MCP-Client: Dann ist ein neues Werkzeug (Sentry, Linear, eine Datenbank) eine Konfiguration und kein Code, und jede Zuteilung läuft weiter durch die Policy. Die aktuelle Spezifikation (28.07.2026) ist zustandslos über HTTP und passt zu Workers. Bei mehr als etwa 30 Werkzeugen je Rolle lohnt das verzögerte Laden von Werkzeugen (Tool Search), vorher nicht. A2A ist für Zusammenarbeit über Firmengrenzen gedacht und bringt einem System mit einem Owner nichts.

### 3. Abläufe

| Stand | Beleg |
| --- | --- |
| Zwei Workflows als Konstanten: Planung (Eingang, Plan) und Lieferung (Umsetzung, Prüfung) | `workflow/planning.ts`, `workflow/delivery.ts` |
| Eigene Haltbarkeit: Schritte in D1, Wecker, 40 Minuten Stille, ein Wiederanlauf | `workflow/engine.ts` |
| Toter Zweig: ein Planungsschritt „review“, der nach „architecture“ springt; beide Schritte gibt es nicht ✔ | `workflow/engine.ts:307` |
| Feste Grenzen an vielen Stellen: 24 Schritte, 6 Tickets je Durchgang, 2 Nacharbeiten, 0,5 $ Tagesbudget | `runtime/limits.ts`, `workflow/engine.ts`, `workflow/delivery.ts` |
| `max_cost_usd` und die Token-Grenzen je Ticket werden berechnet und gespeichert, aber von der Laufzeit nie gelesen ✔ | `intelligence/task-intelligence.ts`, `work/tasks.ts` |
| Tickets werden über Stichwörter eingestuft („implementier“, „Backend“) | `intelligence/task-intelligence.ts` |

**Empfehlung.** Die Abläufe als Code behalten; das ist richtig so. Drei Korrekturen: den toten Zweig entfernen; die berechneten Grenzen je Ticket entweder durchsetzen oder nicht mehr berechnen; die Einstufung über Stichwörter durch einen einzigen Aufruf eines kleinen Modells mit festem Schema ersetzen, sobald die Messung zeigt, dass sie oft danebenliegt. Die eigene Haltbarkeit gegen Cloudflare Workflows zu tauschen (Schritte mit Wiederholung, Warten auf eine Freigabe ohne Kosten) spart Code, bindet die Abläufe aber an Cloudflare und widerspricht dem Node-Host (ADR 0045). Empfehlung: nicht jetzt.

Mehr Agenten nebeneinander helfen beim Programmieren wenig. Anthropic schreibt aus eigener Messung, dass Mehr-Agenten-Systeme etwa das Fünfzehnfache an Tokens brauchen und dass Programmieraufgaben selten wirklich parallel sind. Die Skalierung liegt hier bei mehr Rechnern und sauber geschnittenen Tickets, nicht bei mehr Rollen.

### 4. Gedächtnis und Wissen

| Stand | Beleg |
| --- | --- |
| Im Gespräch: der laufende Lauf ganz, davor zehn Nachrichten und eine Zusammenfassung | `runtime/context.ts`, `runtime/thread-memory.ts` |
| Über Gespräche hinweg: eigene Notizen je Mitarbeiter und Projekt (`working_memory`, bis 4.000 Zeichen), in jedem Lauf dabei | `knowledge/store.ts` |
| Projekt-Notizen (`memories`) werden gelesen, aber ihr einziges Schreibwerkzeug hat keine Rolle: Dieses Gedächtnis füllt niemand ✔ | `tools/workspace.ts`, `agents/registry.ts` |
| Wissensindex mit Volltext und Vektoren läuft; auf dem Node-Host ohne Vektoren | `knowledge/store.ts`, `node/storage.ts` |
| Wissensgraph läuft (Tabelle `graph_edges`, Werkzeug `graph_neighbors`), im Office nur über einen Knopf auf der Projektseite erreichbar; gezeichnet wird ein Ring direkter Nachbarn | `knowledge/graph.ts`, `apps/office/src/features/graph` |
| Der Masterplan nennt den Wissensgraphen an einer Stelle „entfernt“, an anderer „läuft“ | `docs/product/office-master-plan.md` |

**Empfehlung.** Das Gedächtnis als versionierte Markdown-Dateien je Projekt und Rolle, die der Agent über wenige Dateibefehle liest und schreibt (die Schnittstelle des Memory Tools von Anthropic) und die der Owner im Office lesen und korrigieren kann. Messungen von außen stützen das: Einfache Dateien schnitten in einem Vergleich besser ab als ein spezialisierter Gedächtnisdienst, und für Coding-Agenten gilt, dass kurze, von Menschen gepflegte Projektdateien leicht helfen, von Modellen erzeugte schaden und beide die Kosten erhöhen. Also wenig, kurz, gepflegt. Eine Graphdatenbank mit zeitlichen Kanten (Graphiti) braucht einen eigenen Dienst und mehrere Modellaufrufe je Eintrag; dafür gibt es hier noch keinen Bedarf, der gemessen wäre. `memory_save` einer Rolle geben oder die Projekt-Notizen streichen.

### 5. Messen und Nachvollziehen: die größte Lücke

| Stand | Beleg |
| --- | --- |
| Jedes Ereignis, jeder Lauf, jeder Modell- und Werkzeugaufruf wird gespeichert; seit dem 02.12. trägt jede Antwort ihre Herkunft | `events.ts`, `usage/ledger.ts`, `origin.ts` |
| Bewertung: vier regelbasierte Prüfer je Workflow-Schritt, keine Auswertung je Modell oder Rolle | `workflow/scorers.ts` |
| `task_outcomes` entsteht nur, wenn der Owner ein Ticket von Hand abschließt | `work/tasks.ts` |
| Kein Tracing nach einem Standard ✔ | kein OpenTelemetry im Code |

**Empfehlung.** Eine Regressionssammlung von 20 bis 50 Aufgaben aus echten Fehlschlägen dieser Plattform (ein Ticket, ein Ausgangsstand, eine Prüfung). Bewertet wird das Ergebnis, nicht der Weg: grüne Prüfung, Diff im Bereich, kein Regelbruch; ein Modell als Richter nur, wo es nicht anders geht. Sie läuft vor jeder Änderung an Prompt, Skill, Modell oder Einstufung. Ohne sie ist jede Verbesserung an den Agenten eine Vermutung. Zweitens die Läufe als Spans nach den GenAI-Konventionen von OpenTelemetry ausgeben; die Konventionen sind noch im Entwicklungsstatus, also Version festhalten. Ein eigenes Werkzeug dafür (Langfuse und andere) erst, wenn die eigene Ansicht nicht reicht.

### 6. Kontext und Kosten

Prompt-Caching mit stabilem Anfang (Lesen kostet ein Zehntel), das Löschen alter Werkzeugergebnisse aus dem Fenster und die Verdichtung durch den Anbieter sind bei Anthropic fertige Bausteine. Ob die Plattform sie in der Cloud schon ausschöpft, habe ich nicht gemessen; das Verbrauchsbuch kennt Cache-Tokens, die Auswertung dazu fehlt. Prüfen, bevor etwas gebaut wird.

### 7. Was der Owner am Mitarbeiter sieht

Vor diesem Audit zeigte das Profil Werkzeuge, Modellkette, Prompt und Grenzen. Es fehlten Skills, Workflows, Gedächtnis und die Läufe. **Gebaut am 02.12.2026:** Das Profil zeigt die Workflows mit dem eigenen Schritt, die Skills mit ihren Regeln, die eigenen Notizen je Projekt mit Verweis auf den Wissensgraphen und die letzten Läufe mit Verweis auf alle (`apps/api/src/agents/profile.ts`, `tests/api-agent-profile.test.ts`).

Offen: der Wissensgraph als eigener Punkt im Menü und als wirkliches Bild (heute ein Ring von Nachbarn); ein Ablaufbild eines Laufs (Zeitleiste der Schritte); Bearbeiten des Gedächtnisses.

## Reihenfolge

| Nr. | Schritt | Nutzen | Aufwand |
| --- | --- | --- | --- |
| 1 | Regressionssammlung aus echten Fehlschlägen, Auswertung je Rolle und Modell | macht jede weitere Änderung prüfbar | mittel |
| 2 | Aufräumen: toter Planungszweig, ungenutzte Spalten, Werkzeuge ohne Rolle, nicht durchgesetzte Grenzen, Widerspruch im Masterplan | weniger, was täuscht | klein |
| 3 | Rollen und Skills als Dateien im Repository | neue Rolle oder Regel ohne Release; dieselben Skills für die Coding-CLIs | mittel |
| 4 | Gedächtnis als lesbare, versionierte Dateien, im Office einseh- und korrigierbar | der Owner sieht und steuert, was ein Agent „weiß“ | mittel |
| 5 | Wissensgraph ins Menü und als Bild; Zeitleiste eines Laufs | Einsicht | mittel |
| 6 | Plattform als MCP-Client | neue Werkzeuge ohne Code | mittel |
| 7 | Einstufung der Tickets durch ein kleines Modell | bessere Modellwahl | klein, erst nach 1 |

Bewusst nicht: A2A, Graphdatenbank, weitere Rollen, Tausch der Workflow-Maschine.

## Stand der Schritte

### Schritt 1, erster Teil: Auswertung aus echter Arbeit (gebaut 02.12.2026)

`GET /api/quality?days=` (`apps/api/src/evaluation/scorecard.ts`) und die Seite *Einstellungen → Qualität*:

- **Umsetzungen** je Mitarbeiter, Modell und Ort (Cloud oder Rechner): Anzahl, Anteil im ersten Anlauf bestanden, von der QA zurückgegeben, an den Owner übergeben, gescheitert, offen, Kosten je bestandener Umsetzung, mittlere Dauer. Eine Umsetzung zählt danach, was die QA im selben Lauf als Nächstes entschied; kein Modell bewertet.
- **Prüfungen der QA** je Modell: bestanden, Nacharbeit, an den Owner, ohne Ergebnis.
- **Regeln je Schritt:** die vier vorhandenen Prüfer (`workflow/scorers.ts`), die bisher niemand las.
- **Was nicht durchging:** die neuesten 30 mit Grund und Verweis ins Gespräch. Das ist das Material für die Regressionssammlung.

Belegt durch `tests/api-quality.test.ts`. Zahlen von dev habe ich nicht gesehen.

### Schritt 1, zweiter Teil: Regressionssammlung zum Wiederholen (offen, braucht eine Entscheidung)

Eine Aufgabe lässt sich nur wiederholen, wenn sie jedes Mal vom selben Stand beginnt. Heute startet eine Umsetzung vom aktuellen Zielbranch, und ein bestandenes Ticket wird gemergt; dieselbe Aufgabe ein zweites Mal wäre dann schon erledigt. Nötig sind deshalb:

1. Ein eigenes Repository nur für diese Aufgaben, dessen Pull Requests nie gemergt werden, und ein Projekt dafür mit eigenem Budget. Das legt der Owner an.
2. Ein fester Ausgangsstand je Aufgabe (Commit), von dem der Arbeitszweig abzweigt. Das ist eine Änderung am Start der Umsetzung (`nodes/implement.ts` und der Weg in der Cloud).
3. Eine Aufgabe als Datei im Repository der Plattform (Titel, Beschreibung, Abnahmekriterien, Ausgangsstand, erwartetes Ergebnis), entnommen aus „Was nicht durchging“.
4. Eine Runde: alle Aufgaben als Tickets starten, Ergebnis je Runde aus derselben Auswertung, nebeneinander je Modell und Stand der Prompts.

Eine Runde kostet echtes Geld oder Kontingent des Abos; deshalb nur auf Befehl, nie von selbst.

### Schritt 2: Aufräumen (gebaut 02.12.2026)

| Was | Getan |
| --- | --- |
| Toter Planungszweig „review“ → „architecture“ mit `conceptVerdict` und `MAX_CONCEPT_REWORK` | entfernt |
| Kosten- und Token-Grenzen je Ticket, berechnet und nie gelesen | werden nicht mehr berechnet; die Spalten bleiben leer. Was ein Ticket kosten darf, ist das Limit des Owners (`work/limits.ts`), das die Laufzeit durchsetzt |
| `memory_save` ohne Rolle: Projekt-Notizen wurden gelesen, konnten aber nicht entstehen | der Planer hat das Werkzeug: Entscheidungen und Konventionen fallen in der Planung, und der feste Prompt des Chefs hat ein Budget (`tests/api-prompt-budget.test.ts`) |
| Widerspruch im Masterplan zum Wissensgraphen | klargestellt: der erste (ADR 0044) ist entfernt, der heutige aus Bestandsdaten (ADR 0056, G1) läuft |

Nicht angefasst, mit Grund: die doppelten Spalten `agents.tools` und `agents.model_alias` (eine Migration, die Spalten löscht, gehört zu Schritt 3, wenn Rollen ohnehin Daten werden); `sandbox_run` ohne Rolle (das Werkzeug hängt am Prüfauftrag auf den Rechnern, `nodes/executor.ts`; ob es entfällt, entscheidet sich mit den Sandboxes).
