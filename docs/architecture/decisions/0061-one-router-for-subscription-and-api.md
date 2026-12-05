# ADR 0061: Ein Verteiler für Abo und API

- **Status:** angenommen (03.12.2026); die Entscheidungen E1 bis E5 sind offen
- **Datum:** 02.12.2026
- **Bezug:** [ADR 0033](0033-model-providers-and-tenant-keys.md) (Anbieter und Schlüssel), [ADR 0043](0043-task-intelligence-and-deterministic-model-routing.md) (Einstufung T0–T4), [ADR 0052](0052-coding-clis-behind-one-contract.md) (Coding-CLIs), [ADR 0053](0053-usage-costs-quotas-and-limits.md) (Budgets), [ADR 0055](0055-conversations-on-machines-and-placement.md) (Gespräch auf dem Rechner, Vorrang je Projekt), [ADR 0057](0057-accounts-models-and-activity.md) (Konten), [ADR 0058](0058-agent-operating-model.md) (MCP-Server), [ADR 0059](0059-product-cycle-from-goal-to-merge.md) (Kontingent, Klassen P0–P3)

## Anlass

Der Owner will:

1. sein Claude-Abo überall nutzen, wo es erlaubt ist und etwas bringt, nicht nur bei Tickets und Gesprächen mit dem Entwickler;
2. Abo und API gleichzeitig, als Hybrid mit Ausgleich: das Abo nicht leer laufen lassen, die API nicht teuer werden lassen, und trotzdem die beste Qualität;
3. sehen, welches Abo ein Konto hat und wie viel davon noch übrig ist;
4. auch ohne eigenen eingeschalteten Rechner mit dem Abo arbeiten;
5. sich bequemer anmelden, ohne Token von Hand zu kopieren.

## Was es schon gibt

| Schicht | Entscheidet | Wo |
| --- | --- | --- |
| Einstufung | Klasse T0–T4 je Ticket, eine höher nach QA-Rückgabe | ADR 0043, `intelligence/task-intelligence.ts` |
| Modell in der Cloud | Alias der Rolle (`planner-strong`, `chef-smart`, `coder`, `worker-cheap`) → Kette von Anbietern, Schlüssel je Mandant, Datenrichtlinie, Wahl je Gespräch und je Mitarbeiter | `models/router.ts`, `models/config.ts` |
| Modell auf dem Rechner | Stufe klein, Standard, groß → Modell je CLI, Wahl des Owners | ADR 0057, `nodes/port.ts` |
| Ort je Projekt | `local-first`, `local-only`, `cloud-only` | ADR 0055, `projects.placement` |
| Kontingent des Abos | geschätzt aus Tokens, Decke aus Treffern gelernt, Pause bis Reset | ADR 0059 Z1, `usage/coder-quota.ts` |
| Klassen der Arbeit | P0 Gespräch, P1 Ticket, P2 Planung, P3 Hintergrund; Schwellen, Reserve 30 %, Betriebsfenster | ADR 0059 Z2, `usage/plan-gate.ts` |
| Geld | Tagesbudgets und Limits je Projekt | ADR 0053 |

## Die Lücke

1. **Ob ein Schritt aufs Abo darf, steht an vier Stellen fest im Code:** `askMachine` (nur der Entwickler mit Platz), `planOnMachine` (nur Plan, Ziel, Rückblick), `placeImplementation` (Tickets), der Wartungslauf. Chef, Reviewer, Product Owner, Tech Lead, Scrum Master und DevOps arbeiten immer über die API und kosten Dollar.
2. **Die Kostenleiter für P2 und P3** (erst Abo, dann günstige API) ist beschlossen, aber nicht gebaut (ADR 0059, Stand Z2, „Offen“).
3. **Das Kontingent ist nur geschätzt.** Die Plattform sieht nicht, was der Owner im Chat verbraucht, und kennt die Art des Abos nicht.
4. **Auf dem Rechner hat das CLI keine Werkzeuge der Plattform.** Ein Ticket aus dem Gespräch entsteht über einen festen Textblock am Ende der Antwort (ADR 0055, 3).
5. **Jede Frage an den Rechner startet kalt:** Container, Checkout, Lesen (ADR 0055, „Offen“).

## Entscheidung

### 1. Zwei Achsen, ein Verteiler

Jeder Modellschritt der Plattform beantwortet zwei Fragen, und nur eine Funktion beantwortet sie:

- **Wie stark?** Die Stufe (klein, Standard, groß), aus der Einstufung des Tickets, der Mindeststufe der Rolle und der Eskalation.
- **Auf welchem Weg?** Abo-CLI auf einem Rechner, CLI mit API-Schlüssel auf einem Rechner, oder API aus der Cloud.

`route()` in `apps/api/src/routing/` ist rein und ohne Datenbank, wie `plan-gate.ts`. Sie bekommt:

- die Arbeit: Art, Klasse P0–P3, Stufe
- das Projekt: Vorrang, CLI, Datenrichtlinie
- den Mitarbeiter: gewähltes Modell, Mindeststufe
- die Lage: freie Plätze, Kontingent je Konto, Budgets

Sie liefert eine **Leiter**: geordnete Sprossen aus Weg und Modell, und zu jeder übersprungenen Sprosse den Grund. Der Aufrufer nimmt die erste Sprosse, die gelingt.

- `ModelRouter` bleibt der Vertrag der Cloud-Sprosse, `CoderAdapter` der der Rechner-Sprosse. Keine neue Bibliothek, kein Gateway-Dienst.
- Die vier Sonderfälle aus „Die Lücke“, Punkt 1, werden Aufrufe von `route()`. Der Satz „Aus der Cloud beantwortet: …“ kommt aus dem Grund der Leiter.

### 2. Welche Arbeit auf welchen Weg gehört

| Arbeit | Klasse | Weg nach Vorgabe (Hybrid) | Warum |
| --- | --- | --- | --- |
| Einordnen, Titel, Zusammenfassen des Verlaufs, Routing | – | nie Abo: Regeln, sonst `worker-cheap` | Ein Containerstart für drei Sätze kostet Zeit und Kontingent |
| Gespräch mit einem Mitarbeiter (Chef, Entwickler, Product Owner …) | P0 | Abo, wenn ein Rechner des Projekts frei ist; sonst API derselben Stufe | Der Owner wartet; ein Gespräch läuft immer |
| Umsetzung eines Tickets | P1 | Abo; sonst warten oder API nach dem Vorrang des Projekts | wie heute |
| QA-Review eines Pull Requests | P1 | Abo (neu) | prüft im Checkout statt nur über die GitHub-API |
| Planung, Ziel, Rückblick, Meilenstein | P2 | Abo; sonst API der Stufe groß, weil der Owner auf den Plan wartet | wie heute |
| Triage, Radar | P3 | Abo im Fenster; sonst Batch über günstige API, oder bis zum Reset warten | Kostenleiter aus ADR 0059 |

- **Keine neue Einstellung, wo eine reicht.** Der Vorrang des Projekts (`placement`) gilt künftig für alle Mitarbeiter des Projekts, nicht nur für den Entwickler. Hat der Owner einem Mitarbeiter ein API-Modell fest gewählt, nimmt dieser die API.
- **Ausgleich, in dieser Reihenfolge:**
  1. Die Stufe ist eine Untergrenze. Eine Sprosse mit schwächerem Modell wird nie still genommen; dann wartet die Arbeit oder fragt.
  2. Das Abo zuerst, solange `plan-gate` die Klasse zulässt (Schwellen, Reserve, Fenster).
  3. Danach die API mit derselben Modellfamilie (Abo `opus` ↔ `claude-opus-5-5`), damit ein Rückfall die Qualität nicht ändert. Andere Anbieter nur für die Stufe klein.
  4. Tagesbudgets in Dollar bleiben harte Grenzen. Kein automatischer Weg führt darüber hinaus.

### 3. Mitarbeiter mit Werkzeugen auf dem Rechner: Claude Code mit dem MCP-Server

Empfohlen, und nicht nur „falls nötig“:

- **Standardmuster:** Claude Code ist die Agentenschleife, die eigenen Werkzeuge kommen über MCP. Anthropic dokumentiert es so, und es ist die gewöhnliche Nutzung des unveränderten CLI.
- **Kosten:** Der Chef arbeitet dann über das Abo statt über Sonnet oder Opus zum API-Preis.
- **Eine Grundlage für alle Rollen:** Das CLI liest das Repository selbst, und der Textblock für Tickets fällt weg.

Wie:

- **Ein MCP-Token je Auftrag.** Es lebt so lange wie der Auftrag und gilt für einen Mandanten, einen Lauf und einen Mitarbeiter. Am Ende des Auftrags wird es widerrufen. Erreichbar sind nur die Werkzeuge der Rolle (`tools` der Rollendatei); jeder Aufruf geht durch denselben Handler und dieselbe Policy (`decide()`) wie in der Cloud. Eine Freigabe antwortet dem CLI „wartet auf Freigabe“, wie dem Cloud-Agenten.
- **Ins CLI** über `--mcp-config` mit `--strict-mcp-config` und `--allowedTools mcp__ugur__…`. Der Header nimmt eine eigene Variable, nicht den Namen einer Anmeldung.
- **Das Netz** des Containers erlaubt für solche Aufträge zusätzlich den Host der Agenten-API.
- **Grenze:** Code im Repository kann das Token lesen, solange der Auftrag läuft. Es ist kurzlebig und eng begrenzt, und die Repositories gehören dem Owner. Vor fremden Repositories bleibt Gate 6 offen (ADR 0052).

### 4. Warme Sitzung je Gespräch

- Ein Gespräch behält Container, Checkout und CLI-Sitzung, bis es 15 Minuten ruht.
- Die Sitzung trägt eine feste ID (`--session-id`, dann `--resume`), und ihr Verzeichnis liegt in einem Ordner des Gesprächs (`CLAUDE_CONFIG_DIR`).
- `--resume` übernimmt `--mcp-config` und `--allowedTools` nicht; sie werden bei jeder Runde neu gesetzt.
- Eine Sitzung nimmt nur einen Lauf zur Zeit.
- Erst das macht den Chef auf dem Rechner im Gespräch brauchbar. Es schließt auch den offenen Punkt aus ADR 0055.

### 5. Kontingent messen statt schätzen

- **Jeder Lauf misst mit.** Claude Code meldet im Strom `rate_limit_event` mit `status` (`allowed`, `allowed_warning`, `rejected`), `utilization` und `resetsAt` (Agent-SDK-Referenz). Heute verwirft `CoderStream` das Ereignis. Neu:
  - Ein Messwert ersetzt die Schätzung des Kontos.
  - `allowed_warning` drosselt P2 und P3 sofort.
  - `rejected` pausiert genau bis `resetsAt`.
  - Der Wert kommt vom Server und enthält deshalb auch den Chat des Owners.
- **Die Art des Abos:** Das Konto aus der Init-Nachricht (`subscriptionType`) oder aus `claude auth status` wird bei Anmeldung und Test gelesen und neben dem Namen gespeichert, etwa „Max privat · Max 20x“. Danach richtet sich der vorsichtige Startwert der Decke.
- **Zuerst belegen:** Die Doku nennt am Ereignis kein Fenster (5 Stunden oder Woche), und ob es im Strom von `-p` erscheint, ist nicht belegt. Schritt R1 zeichnet deshalb zuerst die Typen und Felder eines echten Laufs auf, ohne Inhalte.
- Die Schätzung aus Z1 bleibt als Rückfall für Codex und Copilot, und für den Fall, dass ein Ereignis fehlt.

### 6. Ein Rechner in der Cloud

Für Zeiten ohne eigenen Rechner: Eine kleine Linux-VM mit Docker führt denselben Node-Agenten aus, mit eigener Anmeldung aus `claude setup-token`.

- Neu ist nur ein Start ohne Abfrage: Die Passphrase kommt aus einem systemd-Credential statt aus dem Terminal.
- Dazu eine **Rangfolge der Plätze**, damit ein eigener Rechner vor der VM drankommt.
- Die VM zählt als eigener Platz. Mit demselben Konto teilen sich VM und Rechner das Kontingent (ADR 0057).

### 7. Bequemer anmelden

- Während `claude setup-token` läuft, beobachtet die CLI die Zwischenablage und übernimmt den Token, sobald er kopiert ist. Das Enter entfällt.
- Danach liest sie die Art des Abos (Abschnitt 5).
- Das Office zeigt den Stand und den Befehl, nimmt aber nie einen Token entgegen.

## Was Anthropic erlaubt (Stand 02.12.2026)

| Weg | Urteil | Quelle |
| --- | --- | --- |
| Anmelden über das eigene Web, mit Rückleitung auf unsere Domain | **verboten:** Drittanbieter dürfen keine claude.ai-Anmeldung anbieten und keine Abo-Token sammeln, speichern oder vermitteln | [Rechtliches](https://code.claude.com/docs/en/legal-and-compliance) |
| Abo-Token als Backend der Plattform (Messages API, Agent SDK) | **verboten:** Produkte und das Agent SDK gehören auf einen API-Schlüssel | [Rechtliches](https://code.claude.com/docs/en/legal-and-compliance), [Agent SDK](https://code.claude.com/docs/en/agent-sdk/overview) |
| Unverändertes CLI mit `setup-token` auf eigenen Rechnern und eigener VM, für eigene Repositories | **erlaubt**, für Skripte und CI dokumentiert; Grauzone „Dauerbetrieb“ wie in ADR 0059, 8 | [Anmeldung](https://code.claude.com/docs/en/authentication) |
| Claude Code mit einem MCP-Server | gewöhnliche Nutzung | [MCP](https://code.claude.com/docs/en/mcp) |

Diese Einordnung ist keine Rechtsberatung. Bedient die Plattform andere Mandanten, nutzen diese nur ihre eigenen Abos auf ihren eigenen Rechnern (ADR 0052).

## Verworfen

- **Ein eigenes Anmelden mit Rückleitung oder der OAuth-Client von Claude Code:** siehe oben.
- **Cloudflare Containers als Rechner:** Darin läuft kein Docker, also bräuchte es einen zweiten Ausführungsweg. Dazu der bezahlte Plan, und die Container sind nicht aktiviert (ADR 0036). Die VM braucht keinen neuen Code.
- **Anthropics Cloud-Sitzungen über `/fire`:** Forschungsvorschau. Das Ergebnis läge außerhalb der Freigaben und Prüfungen der Plattform (wie ADR 0052).
- **Ein LLM-Gateway als Bibliothek oder Dienst (LiteLLM, OpenRouter als Pflicht):** `ModelRouter` leistet das schon, mit Datenrichtlinie und Schlüsseln je Mandant.
- **Ein lernender Router:** wie ADR 0043, erst mit genug Daten aus `task_outcomes`.
- **`/usage` als Prompt auswerten:** Text für Menschen, bricht bei jeder Änderung. Nur, wenn das Ereignis aus Abschnitt 5 fehlt.

## Reihenfolge

Jeder Schritt bekommt einen Szenario-Test mit simuliertem Rechner und eine Abnahme auf dev.

| Schritt | Inhalt | Abnahme | Hängt ab von |
| --- | --- | --- | --- |
| **R1 Messen** | `rate_limit_event` und das Konto aus dem Strom lesen, speichern, unter *Aktivität* zeigen; vorher ein echter Lauf mit Aufzeichnung der Ereignistypen | Ein Ticket läuft; *Aktivität* zeigt „gemessen“, die Auslastung und die Art des Abos | – |
| **R2 Verteiler** | `route()` rein und getestet; die vier Sonderfälle darauf umstellen, ohne geändertes Verhalten; danach die Kostenleiter für P2 und P3 | Dieselben Szenarien wie heute grün; ein P3-Lauf bei vollem Abo geht an Haiku | R1 für den Messwert, sonst die Schätzung |
| **R3 Warme Sitzung** | Container und CLI-Sitzung je Gespräch | Die zweite Frage im Gespräch beginnt ohne Checkout; die Zeit steht im Verlauf | – |
| **R4 MCP auf dem Rechner** | Token je Auftrag, Werkzeuge der Rolle, Netz; zuerst der Reviewer | Ein PR wird auf dem Rechner geprüft, das Urteil kommt über das Werkzeug | R2 |
| **R5 Alle Rollen** | Chef, Product Owner, Tech Lead im Gespräch über das Abo; der Textblock für Tickets fällt weg | Im Gespräch mit dem Chef legt das CLI über das Werkzeug ein Ticket an | R3, R4 |
| **R6 Cloud-Rechner** | Start ohne Abfrage, Rangfolge der Plätze, Anleitung | Eigener Rechner aus, die VM nimmt das Ticket | Entscheidung E1 |
| **R7 Anmeldung** | Zwischenablage beobachten, Art des Abos lesen | `node coder login claude` endet ohne Enter | – |

R1, R3, R6 und R7 sind voneinander unabhängig. R1 kommt zuerst, weil jeder Ausgleich einen Messwert braucht.

## Stand R1 (03.12.2026)

| Teil | Stand |
| --- | --- |
| Lesen | gebaut: `CoderStream` macht aus `rate_limit_event` je Fenster ein Element `limit` mit Status, Fenster, Anteil und Reset (`planLimits` in `tooling/cli/src/commands/coder-stream.ts`): die Fenster aus `unifiedWindows` (`five_hour` → 5 Stunden, `seven_day` → Woche), das Fenster aus `rateLimitType` zuletzt, weil die Plattform den letzten Bericht als jüngstes Wort des Abos hält. Ein Limit einer Modellfamilie (`seven_day_opus`) kommt als Bericht ohne Fenster. `utilization` ist ein Anteil (0.36 = 36 %), `resetsAt` kommt in Sekunden |
| Vertrag | gebaut: `limit` in `coderItems` (`nodes/port.ts`), auf beiden Wegen (Ticket und Gespräch) als Messung gespeichert, nicht als Schritt im Verlauf. Ein Agent von vorher schickt keins, eine API von vorher verwirft es |
| Speichern | gebaut: Migration 0058, `recordQuotaMeasure` (`usage/coder-quota.ts`). Ein Reset über acht Tage voraus oder eine Stunde zurück wird verworfen. Ein CLI mit API-Schlüssel wird nicht gemessen |
| Verwenden | gebaut: Ein Messwert ersetzt die Schätzung, solange sein Fenster offen ist; die Regel aus ADR 0059 Z2 liest ihn als Anteil von 100 (`gateQuota` in `usage/plan-policy.ts`). Ein Bericht ohne Fenster zählt für das 5-Stunden-Fenster. `allowed_warning` hält P2 und P3 sofort an. Nennt das CLI beim Limit keine Zeit, gilt der Reset aus dem letzten `rejected` der letzten 15 Minuten |
| Anzeige | gebaut: unter *Aktivität*, „vom Abo gemeldet“ statt API-Gegenwert, dazu ein Hinweis, wenn das Abo warnt oder die Grenze meldet |
| Aufzeichnung | gebaut: `pnpm ugur node coder test claude --record` zeigt Art und Felder jeder Zeile des Stroms und von `claude auth status`, ohne Text, Adressen oder Anmeldung (`shapeOf`) |
| Aufgezeichnet (03.12.2026) | Zwei Läufe `claude -p` mit Setup-Token, Haiku. Das Ereignis kommt im Hintergrundbetrieb, einmal je Modell-Turn. Oben stehen `status`, `resetsAt` (Sekunden) und `rateLimitType` (`five_hour`), ohne `utilization`, solange das Abo frei ist. `unifiedWindows` trägt `five_hour` und `seven_day` je mit `utilization`, `resetsAt` und `status` (im zweiten Lauf 36 % und 10 %). Dazu `overageStatus`, `overageDisabledReason` und `isUsingOverage` (Zusatzverbrauch über das Abo hinaus), noch nicht verwendet |
| Art des Abos | nicht lesbar: Die Init-Zeile trägt kein Konto, `claude auth status` meldet mit Setup-Token nur `authMethod: oauth_token` und `apiProvider: firstParty`, kein `subscriptionType`. Das Konto heißt weiter so, wie der Owner es bei der Anmeldung nennt |
| Beweis | `tests/plan-measured.test.ts` (SQLite und Postgres), `tests/office-plan-quota.test.tsx` |
| Offen | Die Anzeige ist nicht im Browser gesehen, weil das Office die Anmeldung des Owners braucht. Ein laufender Agent auf einem Rechner liest beide Fenster erst, wenn er mit diesem Stand neu gestartet ist |

## Entscheidungen des Owners

| Nr. | Frage | Empfehlung |
| --- | --- | --- |
| E1 | Eine VM als Cloud-Rechner mieten? | Ja, eine kleine VM in der EU; Anbieter und Preis legt der Owner fest |
| E2 | Hybrid mit „Abo zuerst“ als Vorgabe für alle Mitarbeiter? | Ja; je Projekt über den bestehenden Vorrang abschaltbar |
| E3 | Mindeststufe je Rolle | Planer groß; Chef, Reviewer, Tech Lead Standard; DevOps und Scrum Master klein |
| E4 | Der Chef auf dem Rechner antwortet beim ersten Satz langsamer als über die API. Annehmen? | Ja, mit warmer Sitzung (R3); messen und neu entscheiden, falls es stört |
| E5 | Ein kurzlebiges MCP-Token im Container eines Auftrags | Ja, für eigene Repositories |

## Rückprüfung

- Anthropic dokumentiert eine Schnittstelle für das Restkontingent oder eine Anmeldung für Drittanbieter, oder die Bedingungen ändern sich.
- R1 zeigt, dass `rate_limit_event` im Strom von `-p` fehlt.
- Die Wartezeit des Chefs auf dem Rechner ist trotz warmer Sitzung zu lang.
