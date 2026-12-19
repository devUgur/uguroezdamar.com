# Effizienz, Protokolle, Skills und Workflows: Audit und Plan

- **Stand:** 12.12.2026, gegen den Code auf `dev` und die Laufdaten von `api-dev` der letzten 14 Tage (Tabellen `runs`, `model_calls`, `tool_calls`, `workflow_runs`, `workflow_steps`, `task_reviews`, nur gelesen)
- **Zweck:** Wo die Agenten Tokens, Zeit und Läufe verlieren, was sich nicht nachverfolgen lässt, was an Skills, Werkzeugen und Workflows fehlt, und in welcher Reihenfolge das behoben wird
- **Einordnung:** Ergänzt [Autonomie härten](autonomy-hardening-plan.md) (H1 bis H11) und die Phasen 2 und 3 des [Masterplans](platform-masterplan.md) (A3, A4, P5) sowie [ADR 0068](../architecture/decisions/0068-installed-skills.md) (O7c bis O7e). Kein neuer Baustein und keine neue Bibliothek, solange hier keiner benannt ist

## 1. Kurzurteil

Die Plattform misst fast alles, aber sie nutzt die Zahlen noch nicht, um sich zu steuern. Die Laufdaten zeigen drei Dinge, die schwerer wiegen als jede Feinarbeit am Prompt:

1. **Fast jeder zweite Umsetzungsschritt scheitert** (116 von 240), und ein gescheiterter Lauf kostet im Schnitt mehr als das Doppelte eines gelungenen. Die Gründe sind selten die Aufgabe und meist die Umgebung: kein Modell erreichbar, der Rechner belegt, die Zeitgrenze erreicht.
2. **Fast die Hälfte aller QA-Urteile geht an Ugur** (23 von 50 „needs_human“). Das Team arbeitet, aber es schließt nicht allein ab.
3. **Skills und Workflows sind als Gerüst da, aber dünn belegt:** 17 kurze Skills, von denen der Assistent keinen bekommt; installierte Skills erreichen nie einen Lauf; fünf Abläufe, keiner davon für Release, rote CI oder wiederkehrende Pflege.

Der feste Teil der Prompts ist dagegen schon klein, das Caching greift (bei den meistgenutzten Modellen kommen rund 90 % der Eingabe aus dem Cache), und Kosten werden je Aufruf mit dem damaligen Preis festgehalten.

## 2. Befunde aus den Laufdaten (14 Tage, dev)

| Befund | Zahl | Folge |
| --- | --- | --- |
| Umsetzungsschritte | 124 fertig, 116 gescheitert; gescheiterte dauern im Schnitt rund 3 Stunden | Tickets hängen, Wiederholungen kosten erneut |
| Läufe des Entwicklers | 175 fertig, 72 gescheitert; gescheiterte im Schnitt 664.000 Eingabe-Tokens, fertige 271.000 | Der teuerste Lauf ist der, der nichts liefert |
| Gründe des Scheiterns | „Alle Modelle für … ausgefallen“ über 60-mal (alle am 07.12.); Zeitgrenze von 25 Minuten ohne Commit 12-mal, meist mit über 1 Mio. Tokens; „40 Minuten ohne Meldung“ 17-mal; Rechner belegt oder getrennt 13-mal | Kein Fehler der Aufgabe, sondern der Zuteilung |
| Entwurfsschritt | 13 fertig, 51 gescheitert | Die Kette für `planner-strong` fiel bis auf Modelle mit 5.000 Tokens Kontext durch |
| QA-Urteile | 13 bestanden, 14 Nacharbeit, 23 an Ugur; davon 7-mal „nicht ausreichend belegt“, 4-mal „Ergebnis fehlt oder ungültig“, mehrfach „kein Pull Request“ und „keine Abnahmekriterien“ | QA wird für Tickets gestartet, die nichts Prüfbares haben |
| Lieferungen | 11 fertig, 33 abgebrochen, 6 warten auf einen Rechner | Zwei von drei Lieferungen enden ohne Ergebnis |
| Kosten | 22 $ von rund 30 $ an einem Tag stammen aus einem Schätzpreis (5 $/25 $ je Mio.) für OpenRouter-Modelle ohne Katalogpreis | Das Tagesbudget von 3 $ galt als aufgebraucht (22,91 $) und stoppte Designer, DevOps und Assistent |
| Werkzeugfehler | `repo_commit_files` 71 von 200 (41-mal fehlte `files`), `repo_open_pull_request` 37 von 83, `ask_owner` 29 von 44, `plan_submit` 20 von 32 | Schwache Modelle treffen das Schema nicht und wiederholen den Aufruf bis zur Sperre |
| Vergebliche Lesezugriffe | über 100-mal `AGENTS.md` oder `PRODUCT.md` in Repositories, die sie nicht haben | Jeder Lauf probiert dieselben Pfade neu |
| Läufe ohne Ende | 5 Läufe standen als „läuft“ im Protokoll, einer seit dem 30.11. | Aktivität und Zahlen zeigten Läufe, die es nicht mehr gab (behoben, Abschnitt 5) |

Die Daten stammen aus der Entwicklungsumgebung und enthalten Probeläufe. Die Verhältnisse sind trotzdem eindeutig genug, um die Reihenfolge in Abschnitt 6 zu bestimmen.

## 3. Befunde aus dem Code

### 3.1 Tokens

- **Der Kontext eines Laufs wächst ohne Grenze.** Der laufende Lauf geht vollständig in jeden Schritt (`runtime/context.ts`), jedes Werkzeugergebnis mit bis zu 20.000 Zeichen, bis zu 24 Schritte. Alte Ergebnisse werden innerhalb eines Laufs nie geräumt.
- **Werkzeugergebnisse wurden stumm abgeschnitten**, auch mitten im JSON; `repo_read_file` meldete dabei `truncated: false` (behoben, Abschnitt 5).
- **Der erste Schritt eines Gesprächs wird doppelt bezahlt**, sobald ein Werkzeug nötig ist: Das günstige Modell bekommt alles, seine Antwort wird verworfen, das starke Modell beginnt neu (`runtime/thread-runtime.ts`).
- **Eskalation wirkt nur auf Rechnern.** `tasks.escalated` wird nach Nacharbeit gesetzt, der Lauf in der Cloud nimmt aber dasselbe Modell wieder.
- **Budgets werden einmal je Etappe geprüft**, und es gibt keine Grenze je Lauf (`maxCostUsd` ist immer leer).
- **Projektnotizen stehen vorn im Prompt, die neueste zuerst:** Jede neue Notiz bricht den Cache aller Agenten des Projekts. `memory_save` hatte keine Längengrenze (behoben).
- **Alle Werkzeuge einer Rolle gehen in jeden Schritt** (8 bis 25, dazu bis zu 30 von MCP-Servern). Kein Nachladen bei Bedarf.
- **Der Größentest schützt zwei von acht Rollen** und keine der Zugaben im Gespräch (Team-Werkzeuge, Vollmacht, Sprache).

### 3.2 Protokolle

- **Es gibt keine Kennung vom Auftrag bis zum Merge.** `events` hat keine Lauf-Kennung, eine Übergabe kennt nur den Ausgangs-Thread, ein vom Assistenten angelegtes oder gestartetes Ticket weder Thread noch Lauf. Mehrere Aufträge in einem Gespräch trennt nur die Uhrzeit.
- **Freigegebene Aktionen laufen am Protokoll vorbei:** Sie schreiben weder `tool_calls` noch `policy_decisions`; wer entschieden hat, steht nur im Ereignis.
- **Werkzeugaufrufe auf Rechnern** stehen nur als Ereignisse da, nicht im Protokoll der Läufe.
- **Ein Lauf an der Schrittgrenze heißt „gescheitert“;** `step_limit` wird nie geschrieben, der Ablauf erkennt es an einem Textmuster.
- **Aufgezeichnet, aber ohne Ansicht:** Regelentscheidungen, Statuswechsel der Tickets (`task_transitions`), Verknüpfungen zu Commits, Lieferungen älter als 14 Tage.
- **Nichts wird je gelöscht** (behoben mit E19) (`events`, `thread_messages`, `model_calls`, `tool_calls`), die Datenbank von dev hat 115 MB. Ausgaben von Cloud-Werkzeugen werden nicht auf Geheimnisse gefiltert, nur die der Rechner.
- **Kein Standard für Spuren:** kein OpenTelemetry, kein Export.

### 3.3 Skills, Werkzeuge, Workflows

- **Skills:** 17 eingebaute, jeder 450 bis 1.300 Zeichen Regelliste. Die Plattform wählt sie nach Rolle und Schritt und setzt sie ganz in den Auftrag; der Assistent bekommt im Gespräch keinen. Installierte Skills (ADR 0068) liegen geprüft im Speicher und werden von keinem Lauf gelesen (O7c offen). Kein Skill hat einen Test seiner Wirkung.
- **Unstimmigkeiten:** `question-design` und `verification-bootstrap` verlangen vom Entwickler `ask_owner`, das er nicht hat. `sandbox_run` gehört keiner Rolle. Tech-Lead und Scrum-Master stehen in keinem Ablauf.
- **Werkzeuge:** 37, fast alle für GitHub und die eigene Planung. Es fehlen: Log einer roten CI, Suche und Diff auf dem Ticket-Branch, Teiländerung statt ganzer Datei, Kommentar am Pull Request, Websuche und Doku, Browser.
- **Workflows:** fünf Abläufe als Dateien (`definitions/flows`), aber nur zwei Arten (Ticket, Vorhaben) und Start nur aus Code. GitHub-Ereignisse (CI rot, Deployment gescheitert) werden gespiegelt und starten nichts. Wiederkehrendes gibt es nur als fester Wartungslauf.

## 4. Was andere machen

Quellen sind die jeweils verlinkten Seiten, gelesen am 12.12.2026.

- **Skills in drei Stufen** ([Agent Skills, Spezifikation](https://agentskills.io/specification.md)): Name und Beschreibung immer im Prompt (rund 100 Tokens), der Text erst bei Bedarf, Beilagen erst auf Zugriff. Die Beschreibung ist der Auslöser und wird mit rund 20 Beispielanfragen gemessen ([Beschreibungen optimieren](https://agentskills.io/skill-creation/optimizing-descriptions.md)).
- **Skills werden geprüft wie Code** ([Skills bewerten](https://agentskills.io/skill-creation/evaluating-skills.md)): dieselben Fälle mit und ohne Skill, Bestehensquote, Zeit und Tokens als Differenz; nach einem Modellwechsel erneut ([Anthropic, skill-creator](https://claude.com/blog/improving-skill-creator-test-measure-and-refine-agent-skills)).
- **Skills entstehen aus beobachteten Fehlern** ([Anthropic, Agent Skills](https://www.anthropic.com/engineering/equipping-agents-for-the-real-world-with-agent-skills)); selbst geschriebene Skills brauchen eine Prüfung beim Schreiben und beim Laden ([„Practice Makes Unsafe“](https://arxiv.org/abs/2608.12851)). Fremde Skills sind zu einem Viertel angreifbar ([„Agent Skills in the Wild“](https://arxiv.org/html/2601.10338)); die Prüfung aus ADR 0068 bleibt Pflicht.
- **Fertige Workflow-Kataloge:** [githubnext/agentics](https://github.com/githubnext/agentics) (CI Doctor, PR Fix, Issue Triage, Doku nach Push, täglicher Test- und Sicherheitslauf, Kostenbericht am Pull Request) und [OpenHands](https://docs.openhands.dev/openhands/usage/use-cases/overview.md) (wöchentliche Abhängigkeiten, Vorfall-Sichtung, QA als Nutzer). Neue Abläufe beginnen dort mit Bericht und Kommentar, erst später mit Pull Requests ([GitHub Agentic Workflows](https://blog.github.com/ai-and-ml/automate-repository-tasks-with-github-agentic-workflows/)).
- **Prüfer, der nie repariert, und Vertrag vor der Arbeit** ([Factory Missions](https://factory.com/news/missions-architecture)): entspricht H5 dieser Plattform; dort kommen 34 % der Umsetzungsarbeit aus den Befunden der Prüfer.
- **Kontext:** alte Werkzeugergebnisse räumen und Werkzeuge nachladen ([Kontext bearbeiten](https://platform.claude.com/docs/en/build-with-claude/context-editing), [Werkzeugsuche](https://www.anthropic.com/engineering/advanced-tool-use)); Reihenfolge Werkzeuge, System, Nachrichten, das Veränderliche zuletzt ([Prompt-Caching](https://platform.claude.com/docs/en/build-with-claude/prompt-caching)).
- **Messen:** 20 bis 50 Fälle aus echten Fehlschlägen als Regressionssammlung, bewertet am Endzustand, mit der Quote „alle k Versuche bestehen“ ([Anthropic, Evals für Agenten](https://www.anthropic.com/engineering/demystifying-evals-for-ai-agents)). Vergleichswerte für Agenten-Pull-Requests: 68 % gemergt, 30 % ohne Nacharbeit ([dotnet/runtime](https://devblogs.microsoft.com/dotnet/ten-months-with-cca-in-dotnet-runtime/)).
- **Spuren:** [OpenTelemetry für GenAI](https://github.com/open-telemetry/semantic-conventions-genai) benennt Spannen für Agent, Ablauf und Werkzeug; der Stand ist noch „Development“.

## 5. Heute gebaut

| Nr. | Was | Wo |
| --- | --- | --- |
| E1 | Ein zu langes Werkzeugergebnis wird gekürzt und sagt, wie viel fehlt | `runtime/loop.ts` (`clipResult`) |
| E2 | `repo_read_file` liefert Abschnitte bis 14.000 Zeichen, an einer Zeilengrenze geschnitten, mit `nextLine` zur Fortsetzung über `fromLine`; `truncated` stimmt | `tools/github.ts` (`fileSection`) |
| E3 | `memory_save` nimmt höchstens 1.000 Zeichen, wie die Route des Owners | `tools/workspace.ts` |
| E4 | Läufe, die einen Tag nach ihrem letzten Modellaufruf noch als „läuft“ im Protokoll stehen, enden mit Grund | `usage/ledger.ts` (`closeAbandonedRuns`), `maintenance.ts` |
| E5 | Ein Wartungsschritt, der einen Fehler wirft, kostet die übrigen nicht mehr ihren Durchgang | `maintenance.ts` |
| E6 | Eine Anfrage, die einem Modell zu groß ist (413, Tokens je Minute), gilt als „passt nicht“ statt als „abgelehnt“: das genannte Limit wird gelernt, das Modell bei größeren Aufträgen übersprungen. Zwei Ablehnungen beenden einen Schritt nur noch, wenn die Modelle schon einmal geantwortet haben. Ein Modell, das nie geantwortet und zweimal abgelehnt hat, wartet sechs Stunden. Extraktoren, Code-Vervollständiger und Kalibriermodelle stehen nicht mehr in der Liste | `models/health.ts`, `models/router.ts`, `models/discover.ts` |
| E7 | Was OpenRouter in der Antwort als Kosten nennt (`usage.cost`), wird gebucht, nicht der Listen- oder Schätzpreis; Preisquelle „vom Anbieter berechnet“ | `models/openai-compatible.ts`, `models/pricing.ts` (`billedCost`), `models/router.ts` |
| E8 | Wer ein Ticket von Hand an QA gibt (Ugur im Office, der Assistent per `delegate`), bekommt den Grund statt eines Laufs, wenn Abnahmekriterien und Prüfaussagen fehlen oder es keinen Pull Request gibt | `work/tasks.ts` (`reviewGap`) |
| E6b | Ein Lauf auf einem Rechner, den die Zeitgrenze beendet, übergibt, was er bis dahin geändert hat: Commit auf dem Ticket-Branch, Prüfung, Pull Request. Vorher wurde alles verworfen, ohne nachzusehen. Der Ablauf schickt so einen Stand zurück an die Umsetzung, auch bei grüner Prüfung; die nächste Runde setzt darauf auf. Ein CLI, das zehn Minuten nichts ausgibt, wird beendet statt bis zur Zeitgrenze zu laufen | `tooling/cli/src/commands/node-implement.ts` (`silenceWatch`, `cutOffSummary`), `nodes/executor.ts` (`CUT_OFF`), `workflow/engine.ts` |
| E8b | Ein Ticket ohne Abnahmekriterien und ohne Prüfaussagen bekommt beim Start der Lieferung den Auftrag selbst als Kriterien, gekennzeichnet als „aus dem Auftrag übernommen“. QA prüft dann gegen den Auftrag, statt „keine Kriterien“ zu melden | `workflow/engine.ts` (`criteriaFromOrder`) |
| E9 | Werkzeugfehler erklären sich selbst. Ursache der meisten Fehlaufrufe: Modelle schicken eine Liste als JSON-Text (`"files": "[…]"`), und die Antwort lautete fälschlich „fehlt“. Jetzt gilt solcher Text als die Liste, die gemeint war; ein falscher Typ heißt „erwartet array, bekommen Text“; jede Meldung zeigt die Form des Arguments als kleines Beispiel. Kommt derselbe unvollständige Aufruf zweimal, übernimmt für den Rest des Laufs die höchste Modellklasse | `core/tool.ts` (`unstringed`, `formOf`, `describeIssue`), `runtime/loop.ts` (`struggling`), `runtime/thread-runtime.ts` |
| E10 | Der Auftrag jedes Schritts nennt die Leitdateien des Repositories aus dem Wissensindex (AGENTS.md, README.md, Dokumente unter docs/, ADRs) und sagt, welche der üblichen Dateien es nicht gibt | `projects/map.ts`, `workflow/steps.ts` |
| E11 | Im laufenden Lauf bleiben die letzten acht Werkzeugergebnisse vollständig, ältere schrumpfen auf ihren Anfang, in Blöcken von vier, damit der Cache des Anbieters weiter greift. Jeder Lauf hat eine Grenze von 1,5 Mio. gelesenen Tokens und 5 $, geprüft vor jedem Schritt; an der Grenze folgt eine letzte Runde ohne Werkzeuge. Ein Ticket nach Nacharbeit läuft auch in der Cloud eine Modellklasse höher | `runtime/context.ts` (`settleOldResults`), `runtime/limits.ts` (`runLimitReason`), `runtime/loop.ts` (`overLimit`), `runtime/thread-runtime.ts` |
| E12 | Der Auftrag ist das Ereignis der Owner-Nachricht; seine Kennung steht am Lauf, der antwortet, an den Tickets, die dieser Lauf anlegt oder startet, an den Tickets darunter und an jedem Lauf auf diesen Tickets. Ereignisse tragen ihren Lauf. `GET /api/usage/orders/<id>` liefert die Spur: Läufe mit Tokens und Kosten, Tickets, Abläufe, Pull Requests. Eine freigegebene Aktion steht mit ihrem Ergebnis im Werkzeugprotokoll. Die Schrittgrenze ist ein eigener Status des Laufs | Migration `0092_order_trail.sql`, `work/order.ts`, `events.ts`, `usage/ledger.ts`, `approval-decision.ts` |

Tests: `tests/audit-efficiency.test.ts`, `tests/efficiency-e6-e8.test.ts`, `tests/api-model-routing.test.ts`, `tests/node-implement.test.ts`, `tests/delivery-workflow.test.ts`, `tests/efficiency-e9-e10.test.ts`, `tests/api-tool-contract.test.ts`, `tests/efficiency-e11-e12.test.ts`.

**Was E6 bis E8b nicht abdecken.** Die Untersuchung für E6 hat gezeigt, dass das Warten auf einen freien Rechner und auf ausgelastete Modelle schon gebaut war; die Ausfälle vom 07. und 08.12. kamen aus der automatischen Auswahl (Modelle, die keine Chat-Modelle sind; ein Minutenlimit kleiner als der Auftrag; zwei solche Ablehnungen beendeten den Schritt). Das ist behoben. E7 gilt für OpenRouter; ein unbekanntes Modell eines anderen bezahlten Anbieters zählt weiter mit dem Schätzpreis. E8 gilt für den Start von Hand. E8b war als Sperre geplant und ist anders gebaut: Ohne Kriterien sind genau die Tickets, die Ugur von Hand schreibt oder der Assistent aus seinen Worten macht, und eine Sperre hätte seine eigenen Aufträge angehalten. E6b wirkt erst, wenn die Rechner die neue CLI geladen haben; Schritte in der Cloud, die 40 Minuten schweigen, sind davon nicht berührt.

**Was E9 und E10 nicht abdecken.** Nachgezogen am 13.12.2026: Entwickler und DevOps haben `ask_owner`; fragt der Code-Schritt eines Tickets, wartet der Ablauf auf Ugur (Ticket blockiert, Karte im Eingang) und läuft mit seinen Antworten im Auftrag erneut, statt in die QA zu gehen oder sich zu wiederholen (`workflow/engine.ts`, `workflow/steps.ts` `ownerAnswers`). `sandbox_run` bleibt bewusst ohne Rolle: `code_verify` nutzt dieselbe Workstation und ist der eine Weg der Agenten zum Prüfen (ADR 0038); das Werkzeug bleibt für den Fall, dass eine Rolle freie Befehle der Allowlist braucht. Der Wechsel auf die höchste Klasse hebt nur die Qualitätsschwelle der Auswahl; steht kein stärkeres Modell bereit oder ist ein Modell fest gewählt, ändert er nichts. E10 steht im Auftrag, nicht im Projektprofil, und kennt nur, was der Wissensindex erfasst (Markdown im Wurzelverzeichnis und unter docs/); bei leerem Index sagt er nichts. Läufe auf einem Rechner bekommen denselben Auftrag.

**Was E11 und E12 nicht abdecken.** E11: Die Grenzen sind feste Werte im Code, nicht je Projekt einstellbar; gekürzt werden nur Ergebnisse, nicht die Argumente früherer Aufrufe (etwa der Inhalt committeter Dateien). Läufe eines CLI auf einem Rechner haben ihre eigene Zeitgrenze und sind nicht berührt. E12: Workflows und Pull Requests tragen die Kennung nicht selbst, sie hängen am Ticket. Tickets, die Ugur von Hand im Office anlegt, und Vorhaben des Autopiloten haben keinen Auftrag. Die Werkzeuge eines CLI auf einem Rechner stehen seit dem 13.12.2026 im Werkzeugprotokoll, mit dem Präfix `cli:` und ihrem Ausgang (`nodes/implement.ts`, `localImplementationTranscript`); die eines Fragelaufs (`nodes/ask.ts`) noch nicht. Im Chat steht seit dem 13.12.2026 unter jeder Nachricht des Owners, aus der Arbeit wurde, eine Zeile mit Tickets, Pull Requests, Läufen und Kosten; aufgeklappt zeigt sie die Tickets mit Status und die Pull Requests mit Stand (`work/order.ts` `ordersOfThread`, `apps/office/src/features/agents/ui/chat/OrderTrail.tsx`). Die Zeitleiste je Ticket fehlt weiter (E13).

## 6. Plan

Reihenfolge nach Wirkung auf „das Team schließt allein ab“. Jeder Schritt ist einzeln lieferbar.

| Nr. | Schritt | Behebt | Größe |
| --- | --- | --- | --- |
| ~~E13~~ | Gebaut am 13.12.2026: `GET /api/tasks/<id>/timeline` (`work/timeline.ts`) und „Verlauf des Tickets“ in der Ticket-Ansicht (`ui/board/TaskTimeline.tsx`). Offen daraus: der Weg vom Lauf zurück zum Ticket in der Lauf-Ansicht, und Regelentscheidungen stehen nur für Läufe mit Ticket darin. Ursprünglich: **Ticket-Zeitleiste im Office:** Statuswechsel, Schritte, Läufe mit Kosten, Urteile, Regelentscheidungen, Commits und Merge an einer Stelle; vom Lauf zurück zum Ticket | Aufgezeichnetes ohne Ansicht | mittel |
| ~~E14~~ | Gebaut am 13.12.2026 (ADR 0068, Abschnitt „Laufzeit in Stufen“): installierte Skills als Zeile im Auftrag und im Gespräch, Werkzeug `skill_read` für Text und Beilagen bei jeder Rolle. Abweichung: Eingebaute Skills eines Schritts bleiben ganz im Auftrag, bis E16 misst, ob Zeilen reichen. Offen: Rechner und MCP (O7d). Ursprünglich: **Skills in Stufen (O7c):** je Skill eine Zeile im Prompt, Werkzeug `skill_read` für den Text, auch im Gespräch des Assistenten; installierte Skills erreichen damit zum ersten Mal einen Lauf | Skills | mittel |
| ~~E15~~ | Gebaut am 13.12.2026: die neun Skills aus Abschnitt 7 als Dateien, sieben davon nur auf Abruf (`load: demand`), je Skill `cases.json` mit sieben bis acht Fällen. Die Fälle sind von Hand geschrieben, nicht aus echten Läufen; ob ein Modell den Skill darin liest und besser arbeitet, misst erst E16. Ursprünglich: **Eigene Skills aus den Befunden** (Abschnitt 7), jeder mit Prüffällen | Skills | mittel |
| ~~E16~~ | Gebaut am 13.12.2026: Eine Runde der Regressionssammlung kann ohne bis zu drei eingebaute Skills laufen (`withoutSkills`; im Office *Einstellungen → Qualität*, Feld „Ohne Skill“). Ihre Tickets bekommen den Skill weder ganz noch als Zeile, und `skill_read` verweigert ihn. Die Auswertung „Skill-Prüfung“ stellt je Skill die Runde ohne ihn der neuesten Runde mit ihm gegenüber, nur über Aufgaben, die in beiden entschieden sind: Bestehensquote im ersten Anlauf und am Ende, Tokens je Aufgabe, wie oft der Skill gelesen wurde. Jede Runde merkt sich den Stand aller Skills; ist ein Skill seitdem geändert oder liefen die Runden mit verschiedenen Modellen, steht das am Befund. Die Formatprüfung läuft wie bisher ohne Modell in `pnpm check`. **Offen:** Gemessen ist noch kein Skill, weil jede Runde Geld oder Kontingent kostet und nur der Owner sie startet. Die Pflicht „vor Änderung und nach Modellwechsel“ ist eine Anzeige, keine Sperre: Die CI kann ohne bezahlte Modellläufe nichts messen. Die handgeschriebenen Fälle aus E15 (`cases.json`) laufen nicht gegen Modelle; ob ein Skill gelesen wird, zeigt die Spalte „Gelesene Skills“ aus echten Runden, auf Rechnern nur, soweit das CLI dort `skill_read` aufruft. Ursprünglich: **Skill-Prüfung in der CI:** Formatprüfung, je Skill Fälle mit und ohne Skill aus der Regressionssammlung, Differenz in Bestehensquote und Tokens; Pflicht vor Änderung eines Skills und nach Modellwechsel | Skills | mittel |
| ~~E17~~ | Teilweise gebaut am 14.12.2026, vier der sieben Lücken aus Abschnitt 8: `ci_logs`, Teiländerungen (`edits` in `repo_commit_files`), Suche und Diff auf einem Branch (`ref` in `repo_search_code`, `repo_diff`), das QA-Urteil als Kommentar am Pull Request. **Offen:** `web_fetch`/`docs_search`, Befehle über `pnpm` hinaus, Browser mit Bildschirmfoto (H8). Kein Werkzeug ist gegen das echte GitHub oder in einem echten Lauf erprobt. Ursprünglich: **Werkzeuge für die Lücken** (Abschnitt 8) | Werkzeuge | je klein |
| ~~E18~~ | Gebaut am 16.12.2026 ([ADR 0081](../architecture/decisions/0081-self-starting-flows.md)): Auslöser in der `FLOW.md` (Feld `start`, weil `on` schon belegt war), Ergebnisart „Bericht“, die Abläufe „CI rot“ und „Pflege“, Schalter je Projekt im Office. **Offen:** die vier übrigen Abläufe aus Abschnitt 9; kein Ablauf ist in einem echten Lauf erprobt. Ursprünglich: **Abläufe aus Ereignissen und nach Uhr** (Abschnitt 9): Start eines Ablaufs als Angabe in `FLOW.md` (`on: check_failed`, `on: schedule`), nicht mehr im Code | Workflows | groß |
| ~~E19~~ | Gebaut am 16.12.2026 ([ADR 0082](../architecture/decisions/0082-log-retention-and-redaction.md)): Altersgrenzen von 90 bis 365 Tagen nur für das Feine eines Laufs, ein Geheimnis-Filter für alle Cloud-Werkzeuge vor Modell und Protokoll, und Versuchslisten gekürzt: Sie waren 38 der 126 MB auf Dev. **Offen:** Die Fristen stehen im Code, nicht je Mandant einstellbar. Ursprünglich: **Aufbewahrung und Filter:** Altersgrenzen je Protokolltabelle im Wartungslauf; der Geheimnis-Filter der Rechner auch für Cloud-Werkzeuge | Protokolle | klein |
| **E20** | **Spuren nach OpenTelemetry-Namen**, zuerst nur als Abbildung der eigenen Tabellen; Export erst, wenn ein Ziel gewählt ist | Protokolle | klein, später |

H1 (echter Lauf vom Handy) bleibt der Maßstab: E9 und E10 sind dafür gebaut. H10 (Zahlen je Projekt) und H11 (Risikostufe) laufen unverändert weiter; E13 und H10 teilen sich die Ansicht.

## 7. Eigene Skills

Jeder Skill nennt Rolle und Schritt, hat eine Beschreibung als Auslöser und mindestens fünf Prüffälle aus echten Läufen.

**Stand 13.12.2026 (E15):** Alle neun liegen unter `apps/api/definitions/skills/<name>/` als `SKILL.md` mit `cases.json`.

- **Ganz im Auftrag** stehen `claim-verification` (QA, nur bei Tickets mit Prüfaussagen) und `ci-and-preview` (DevOps): Sie gelten für jede Arbeit ihres Schritts.
- **Nur als Zeile** (`load: demand` im Kopf, Text über `skill_read`) stehen `rework-from-findings`, `root-cause-investigation`, `security-review`, `schema-migration`, `dependency-change` und `ui-implementation`: Sie gelten nur für einen Teil der Tickets. Die fünf des Entwicklers kosten seinen Auftrag zusammen unter 1.500 Zeichen statt rund 5.000.
- **`order-triage`** steht im Gespräch des Assistenten als Zeile, wie jeder Skill im Gespräch, und ist ebenfalls `load: demand`.
- **Prüffälle:** je Fall eine Lage, Rolle, Schritt und ob der Skill dann gelesen werden soll. Sie sind von Hand geschrieben. Die Messung mit und ohne Skill ist mit E16 gebaut (Regressionsrunde „Ohne Skill“); solange keine solche Runde gelaufen ist, ist die Wirkung keines Skills belegt.

| Skill | Rolle, Schritt | Anlass |
| --- | --- | --- |
| `claim-verification` | QA | QA muss jede Prüfaussage belegen (H5b); `review-checklist` hat drei Zeilen und kennt keine Aussagen |
| `rework-from-findings` | Entwickler, Umsetzung | Der Nachbesserungsauftrag nennt die Aussagen (H5c), aber nicht, wie man nur sie behebt und das Belegte grün hält |
| `root-cause-investigation` | Entwickler, Planung | Untersuchungen sollen mit Pfad, Zeile, Test oder Log belegt sein; das lehrt bisher nichts |
| `security-review` | QA | Auth, Migrationen, CI und Abhängigkeiten gelten als riskant (H11); Vorlage ist der lokale Skill `differential-review` |
| `schema-migration` | Entwickler, Planung | Das Playbook verlangt „läuft auf leerer und bestehender Datenbank“ ohne Anleitung |
| `dependency-change` | Entwickler, DevOps | Die Regelklasse `deps` gibt es, eine Regel zum Anheben und Prüfen nicht |
| `ci-and-preview` | DevOps | DevOps hat keinen eigenen Skill, besitzt aber CI, Vorschau und Release |
| `order-triage` | Assistent, Gespräch | Der Assistent bekommt keinen Skill; seine Arbeitsregeln stehen fest im Prompt und in `tools/team.ts` |
| `ui-implementation` | Entwickler | Nur der Designer hat Oberflächen-Skills; Vorlage sind `design-system` und `web-design-guidelines` |

## 8. Werkzeuge

| Werkzeug | Rolle | Anlass |
| --- | --- | --- |
| ~~`ci_logs`~~ | Entwickler, DevOps, QA | gebaut mit E17: je fehlgeschlagenem Check (höchstens drei) die Anmerkungen und der Teil des Logs bis zur letzten Fehlermarke, ohne Zeitstempel, höchstens 5.000 Zeichen. Das Log gibt es nur für Jobs von GitHub Actions. Das Log eines Pull Requests von außen gilt als Fremdtext (Vollmacht ruht) |
| ~~`repo_edit` (Teiländerung)~~ | Entwickler, DevOps | gebaut mit E17 als `edits` je Datei in `repo_commit_files`, kein eigenes Werkzeug: `old` muss genau einmal in der Datei auf dem Branch stehen und wird durch `new` ersetzt; fehlt es oder steht es mehrfach, entsteht kein Commit. Freigabe und Policy sehen den Commit wie bisher |
| ~~Suche und Diff auf einem Branch~~ | Entwickler, QA | gebaut mit E17: `repo_diff` (Branch gegen Zielbranch, höchstens 20 Dateien und 30.000 Zeichen, Lockfiles nur mit Namen). `repo_search_code` mit `ref` sucht zusätzlich in den Zeilen, die der Branch hinzugefügt hat, und lässt gelöschte Dateien weg. Das ist keine Volltextsuche auf dem Branch: GitHub indexiert nur den Standardbranch |
| ~~`pr_comment`~~ | QA | gebaut mit E17 ohne Werkzeug: Die Plattform schreibt das gespeicherte Urteil selbst als Kommentar (`work/review-comment.ts`), ohne Modellaufruf. Nur auf einen offenen Pull Request eines `agent/…`-Branches, den der Git-Spiegel des Projekts kennt; ohne Webhook oder Spiegel entsteht kein Kommentar |
| ~~`skill_read`~~ | alle | gebaut mit E14 |
| `web_fetch`, `docs_search` | Planung, Entwickler | Kein Blick nach außen; mit G1 gilt: Wer Fremdtext liest, verliert im Lauf die Vollmacht |
| Befehle über `pnpm` hinaus | Entwickler, QA | Sechs feste Befehle; kein einzelner Test, kein Audit, keine Migration auf leerer Datenbank |
| Browser mit Bildschirmfoto | QA | H8; braucht die Vorschau je Ticket |

## 9. Workflows

| Ablauf | Auslöser | Schritte | Erste Stufe |
| --- | --- | --- | --- |
| ~~CI rot~~ | gebaut mit E18: CI des Zielbranches rot (nicht `agent/…`, das prüft die Lieferung selbst) | DevOps liest das Log und benennt die Ursache; das Ticket daraus geht den normalen Weg über Entwickler und QA | Bericht und höchstens ein Ticket, bereit zur Umsetzung; folgt der Betriebsart |
| **Release** | Assistent auf Ugurs Wort oder alle Tickets eines Sprints fertig | DevOps schreibt Änderungsliste und Pull Request `dev` → `main`, Ugur gibt frei, Deployment wird geprüft | Pull Request ohne Merge (bleibt Owner-Sache) |
| **Untersuchung** | Ticket der Art „Analyse“ | Entwickler liefert einen Bericht mit Belegen statt Code; die Ergebnisart „Bericht“ gibt es seit E18 | Bericht |
| ~~Pflege nach Uhr~~ | gebaut mit E18: wöchentlich je Projekt, aus bis zum Einschalten | Abhängigkeiten und Sicherheitsmeldungen, verwaiste Branches, veraltete Doku; Ergebnis sind Tickets, keine Änderungen | Tickets im Backlog |
| **Skill-Pflege** | täglich (O7e) und nach jeder abgelehnten QA | Vergleich installierter Skills mit ihrer Quelle; aus wiederholten Befunden ein Vorschlag für einen Skill, nie automatisch aktiv | Vorschlag an Ugur |
| **QA am laufenden Produkt** | Schritt in der Lieferung (H8) | Vorschau des Pull Requests, QA prüft die Aussagen im Browser | nach Vorschau je Ticket |

## 10. Was bewusst nicht passiert

- Kein Framework für Orchestrierung und kein externer Dienst für Spuren, solange die eigenen Tabellen die Fragen beantworten.
- Kein Agent schreibt oder aktiviert einen Skill ohne Ugurs Freigabe; fremde Skills bleiben an einen Commit gebunden und geprüft (ADR 0068).
- Neue Abläufe ändern zuerst nichts: Bericht, dann Ticket, dann Pull Request. Ein Merge nach `main` bleibt Ugurs Entscheidung.
- Keine mehrfachen Agenten für eine Aufgabe, wo einer reicht: Mehr-Agenten-Läufe kosten ein Vielfaches an Tokens.

## 11. Verwandte Dokumente

- [Autonomie härten](autonomy-hardening-plan.md), [Plattform-Masterplan](platform-masterplan.md), [Dauerbetrieb](dauerbetrieb-plan.md), [Nachverfolgbarkeit](traceability-plan.md)
- [ADR 0068: Installierte Skills](../architecture/decisions/0068-installed-skills.md), [So arbeiten die Agenten](../architecture/agents-operating-model.md)
