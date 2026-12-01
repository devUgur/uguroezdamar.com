# ADR 0055: Das Gespräch läuft auf dem Rechner, und ein Projekt sagt, wo es umgesetzt wird

- **Status:** angenommen
- **Datum:** 01.12.2026
- **Bezug:** [ADR 0042](0042-hybrid-execution-nodes.md) (Rechner), [ADR 0048](0048-seats-are-machines.md) (Arbeitsplätze), [ADR 0049](0049-live-transcript-of-agent-runs.md) (Protokoll), [ADR 0051](0051-every-developer-is-a-person-and-agents-know-the-team.md) (Entwickler als Personen), [ADR 0052](0052-coding-clis-behind-one-contract.md) (Coding-CLIs), [ADR 0054](0054-permissions-per-employee-and-ready-seats.md) (arbeitsbereite Plätze)
- **Ersetzt:** in ADR 0051 den Punkt 2 („Das Gespräch führt die Cloud, auch für einen Rechner“) und den Abschnitt „Nicht entschieden“

## Anlass

Der Owner will im Office ein Projekt wählen und dort arbeiten wie am eigenen Rechner, mit seinen Abos statt mit API-Modellen. Drei Dinge standen dem entgegen:

1. Das Gespräch mit dem Entwickler eines Rechners führte die Cloud mit einem API-Modell. Es kostete Dollar, las das Repository nur über GitHub und sagte selbst, dass es den Rechner nicht erreicht.
2. Aus so einem Gespräch ließ sich nichts für diesen Rechner in Auftrag geben. Ein Ticket ging an den Rechner, der sich zuletzt gemeldet hatte, oder in die Cloud.
3. War kein Rechner frei oder stand das Projekt unter der Stufe, ab der Rechner umsetzen, übernahm still die Cloud. Wo ein Projekt umgesetzt wird, war nirgends einstellbar, das Coding-CLI des Projekts nur über die API.

## Entscheidung

### 1. Ein zweiter Auftrag im Vertrag: `ask`

Neben `implement` gibt es `ask` (`apps/api/src/nodes/port.ts`, Gegenseite `tooling/cli/src/commands/node-implement.ts`). Beide sind Version 1 und teilen ihre Felder; sie unterscheiden sich in `kind` und im Ergebnis.

| | `implement` | `ask` |
| --- | --- | --- |
| Stand | frischer Checkout des Commits im Container | derselbe |
| Prompt | Ticket, Kriterien, Übergaben, Regeln | Regeln, Verlauf des Gesprächs, neue Nachricht |
| Ergebnis | geänderte Dateien und eigene Prüfung | Text; `discarded` nennt nur die Zahl geänderter Dateien |
| Danach | Plattform committet unter der Policy | Antwort wird die Nachricht des Gesprächs |
| Zeitgrenze | 25 Minuten | 10 Minuten |

- **Nichts verlässt den Container außer Text.** Der Rechner zählt, was das CLI gegen die Regel geändert hat, und löscht den Ordner wie nach jedem Auftrag. Die Antwort wird geschwärzt wie jede Ausgabe; steht die Anmeldung des CLI darin, gilt der Lauf als gescheitert.
- **Protokoll und Live-Text** laufen über die vorhandenen Nachrichten `job_progress`, `job_transcript` und `job_delta`. Ein Rechner hat einen Auftrag; die Plattform ordnet sie dem zu, der für ihn offen ist.
- **Ein Rechner bekommt nur, was er nennt.** Ein Agent schließt die Verbindung bei einer Nachricht, die er nicht kennt. Deshalb meldet er mit jedem Lebenszeichen `capabilities.jobs` (`implement`, `ask`), und die Plattform schickt eine Art nur dorthin, wo sie genannt ist. Ein Agent ohne diese Liste setzt weiter Tickets um und beantwortet keine Gespräche; die Antwort aus der Cloud sagt dann, dass der Agent neu gestartet werden muss.
- **Ein Auftrag je Rechner bleibt.** Eine Frage belegt denselben Platz wie eine Umsetzung. Wer umsetzt, beantwortet nichts; wer antwortet, bekommt kein Ticket. `GET /api/seats` zeigt den Rechner währenddessen als arbeitend (`answering`).

### 2. Die Laufzeit leitet das Gespräch

Hat ein Gespräch einen Platz (`threads.seat_id`) und ein Projekt, fragt die Laufzeit vor jeder Runde, ob der Rechner sie übernehmen kann (`runtime/thread-runtime.ts`, `nodes/ask.ts`). Die Bedingungen sind die der Arbeitsbereitschaft aus ADR 0054 (`blockersOf`), dazu: Der Rechner dient diesem Projekt, hat das CLI des Projekts, kennt `ask` und ist frei.

- **Kann er:** Die Runde wartet auf seine Antwort. Kein API-Modell wird gefragt. Der Lauf steht mit `seat_id` im Verbrauch, mit den Tokens aus dem Protokoll und ohne Dollarbetrag.
- **Kann er nicht:** Die Cloud antwortet wie bisher, und ihre Antwort beginnt mit einem Satz: „Aus der Cloud beantwortet: Der Rechner „Desktop“ ist offline.“ Den Satz setzt die Plattform, nicht das Modell; er steht in der gespeicherten Nachricht und im Ereignis. Gründe sind unter anderem: offline, kein Docker, kein angemeldetes CLI, beschäftigt, kein Projekt gewählt, Projekt auf „nur Cloud“, älterer Agent.
- **Scheitert er mittendrin** (Kontingent leer, Anmeldung ungültig, Rechner weg, keine Antwort in der Zeit), übernimmt die Cloud dieselbe Runde mit diesem Grund. Ein leeres Kontingent setzt das CLI wie bei einem Ticket 30 Minuten aus.
- **Autonomie spielt für eine Frage keine Rolle.** Sie ändert nichts; die Schwelle der Umsetzung auf Rechnern (seit E12 ab „Ausgewogen“, ADR 0054, Nachtrag 2) gilt weiter nur für Tickets. Die Datenrichtlinie gilt: Ein strenges Projekt und ein Gespräch, das schon private Inhalte gesehen hat, gehen nur an Claude Code.

### 3. Aus dem Gespräch wird Arbeit an diesem Platz

Ein Ticket hat ein optionales Feld `tasks.seat_id` (Migration 0043). Ist es gesetzt, setzt nur dieser Rechner das Ticket um.

- **Vom Rechner aus:** Will der Owner etwas gebaut haben, beschreibt das CLI ein Ticket in einem festen Block am Ende seiner Antwort. Die Plattform legt es mit `task_create` an, unter der Policy des Projekts wie bei jedem Agenten, im Backlog. Der Platz kommt aus dem Gespräch, nie aus dem Text des Modells.
- **Aus der Cloud:** Antwortet die Cloud für den Rechner, hat ihr Entwickler in diesem Gespräch `task_create`; das Ticket gehört ebenfalls dem Rechner.
- **Gestartet wird wie immer vom Owner** auf der Tafel oder über einen Sprint. Anlegen startet nichts (wie bisher: `tools/work.ts`).
- **Der Owner kann ein Ticket lösen:** `PATCH /api/tasks/:id` mit `seatId: null`, zum Beispiel wenn der Rechner wegbleibt.

### 4. Vorrang je Projekt statt stillem Rückfall

`projects.placement` (Migration 0043), einstellbar auf der Projektseite im Office zusammen mit dem Coding-CLI (`PATCH /api/projects/:id` mit `placement` oder `coder`):

| Wert | Tickets | Gespräche mit einem Rechner |
| --- | --- | --- |
| `local-first` (Vorgabe) | Rechner, der arbeitsbereit und frei ist; sonst Cloud, mit dem Grund im Gespräch des Schritts (`implementation_placed`) | auf dem Rechner, sonst Cloud mit Grund |
| `local-only` | nur Rechner; sonst wartet das Ticket und nennt den Grund | wie oben |
| `cloud-only` | nur Cloud | nur Cloud; Tickets aus dem Gespräch bekommen keinen Platz |

**Warten** ist kein neuer Zustand von Abläufen und Schritten. Ein Schritt, der auf einen Rechner warten muss, wird nicht begonnen (`SeatWait`): Der Ablauf bleibt `running`, seine Notiz nennt den Grund, und die Tabelle `workflow_waits` hält fest, was der Schritt zum Start braucht. Er startet, sobald ein Rechner einen Auftrag beendet oder sich arbeitsbereit meldet, wenn der Owner Vorrang oder Platz ändert, und als Fangnetz mit der Uhr des Hosts (`resumeWaitingSteps`). Ein Ticket, das einem Rechner gehört, wartet genauso auf genau diesen Rechner.

`cloud-first` aus dem Masterplan gibt es nicht: Es wäre `cloud-only` mit einem Rückfall, den niemand braucht.

## Verworfen

- **Ein eigener Zustand `waiting_seat` an Schritt oder Ablauf.** Beide Spalten haben eine CHECK-Liste; D1 und Postgres müssten die Tabellen neu aufbauen. Ein nicht begonnener Schritt braucht keinen Zustand.
- **Das Modell den Grund sagen lassen.** Ein Satz, den der Owner jedes Mal braucht, darf nicht davon abhängen, ob ein Modell sich an seinen Prompt hält.
- **Ein Ticket aus dem Gespräch sofort starten.** Agenten legen Tickets an, der Owner startet sie. Das bleibt eine Regel für alle.
- **Den Checkout nur lesbar einhängen.** Manche Fragen brauchen einen Lauf im Baum (Tests, Build). Der Baum ist ein Wegwerf-Ordner; verworfen wird, was sich geändert hat.
- **Die Frage an einen anderen Rechner geben, wenn der gewählte nicht kann.** Der Owner hat einen bestimmten Entwickler angesprochen (ADR 0054).

## Folgen

- Der Vertrag der Rechner hat eine zweite Art von Auftrag. Agenten vor diesem Stand arbeiten weiter; für Gespräche müssen sie einmal neu gestartet werden.
- Ein Gespräch auf dem Rechner dauert länger als eines mit einem API-Modell: Quellstand laden, Container starten, lesen. Das Office zeigt die Phasen und den Text, während er entsteht.
- Ein wartendes Ticket belegt einen Platz in der Grenze „Tickets gleichzeitig je Projekt“ (Vorgabe eins). Bei `local-only` ohne Rechner steht ein Projekt, bis einer kommt oder der Owner den Vorrang ändert. Das ist die Absicht der Einstellung.
- Die Antwort des CLI ist Text eines Modells. Ein Ticket daraus ist ein Backlog-Eintrag unter der Policy, mehr kann der Block nicht auslösen.

## Offen

- Stoppt der Owner ein Gespräch, arbeitet der Rechner seine Frage zu Ende; der Vertrag kennt kein Abbrechen. Seine späte Antwort wird verworfen.
- Jede Frage lädt den Quellstand neu. Ein Checkout, der zwischen den Runden eines Gesprächs bestehen bleibt, wäre schneller und bräuchte eine eigene Entscheidung zur Lebensdauer von Ordnern auf dem Rechner.
- Eine Wartezeit, nach der ein Ticket bei `local-first` erst in die Cloud geht (Masterplan, Abschnitt 6), gibt es nicht: Der Rückfall ist sofort.
- Das Office zeigt den Platz eines Tickets noch nicht an der Karte; die API liefert ihn (`seatId`).
- Beweis: `tests/scenario-conversation-on-a-machine.test.ts`. Die Bestätigung auf dev mit einem echten Rechner steht aus.
