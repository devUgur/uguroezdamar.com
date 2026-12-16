# ADR 0081: Abläufe, die von selbst starten

- **Status:** gebaut am 16.12.2026 (API, Office, Tests); noch in keinem echten Lauf erprobt
- **Datum:** 16.12.2026
- **Beteiligte:** Projektverantwortlicher
- **Ergänzt:** [ADR 0041](0041-initiatives-and-planning-lifecycle.md) (Abläufe), [ADR 0067](0067-autopilot.md) (Autopilot)
- **Umsetzung:** E18 in [Effizienz und Workflows](../../product/efficiency-and-workflows-plan.md), Abschnitt 9

## Anlass

Ein Ablauf begann bisher nur durch einen Menschen, den Assistenten oder den Autopiloten. Eine rote CI auf dem Zielbranch sah niemand, solange kein Ticket daran hing, und für Pflege gab es keinen Anlass. Die einzige Ausnahme, das Reparatur-Ticket nach einem gescheiterten Dev-Deployment, steht fest im Code (`work/dev-health.ts`).

## Entscheidung

1. **Der Auslöser steht in der `FLOW.md`.** `start: check_failed` oder `start: schedule` (mit `every-days`), dazu `max-per-day` und `switch` (`autopilot`: folgt der Betriebsart; `off`: aus, bis der Owner ihn einschaltet). Das Feld heißt `start`, weil `on` schon sagt, worauf ein Ablauf läuft (Ticket oder Vorhaben).
2. **Was von selbst startet, endet mit einem Bericht.** Der Compiler der Definitionen lehnt anderes ab. Ein solcher Ablauf hat genau einen Schritt mit der Ergebnisart `report`.
3. **Der Bericht ändert nichts, und zwar ohne Vertrauen in die Anweisung.** Der Schritt bekommt nur Werkzeuge, die in der Policy keine Handlungsklasse haben, und keine Werkzeuge von außen (MCP).
4. **Tickets legt die Plattform an.** Der Bericht endet mit einem Block `tickets` (JSON). Passt seine Form nicht, wird der Schritt wie jedes unvollständige Ergebnis wiederholt. Ein Befund, zu dem schon ein ähnliches Ticket offen ist, wird nicht noch einmal angelegt. Anzahl, Status und Priorität stehen in der `FLOW.md`.
5. **Verglichen wird der Zustand, nicht das Ereignis.** `startDueFlows` fragt, was ist und was sein soll. Der Webhook ruft es sofort, die Uhr alle 15 Minuten; ein verlorenes Ereignis wird so nachgeholt. Jeder Start ist eine Zeile in `flow_starts`, eindeutig je Anlass (`ci:<commit>`, `day:<datum>`). Solange der letzte Bericht oder ein daraus bereitgestelltes Ticket offen ist, startet nichts Neues.
6. **Berichte belegen keinen Platz des Teams** und warten auf keinen. Ausgabengrenzen gelten für jeden Modellaufruf wie sonst.

## Die ersten zwei Abläufe

| Ablauf | Startet | Voreinstellung | Ergebnis |
| --- | --- | --- | --- |
| `ci-failure` (CI rot) | CI des Zielbranches rot, gezählt wie in den Regeln des Projekts; höchstens zweimal am Tag | folgt der Betriebsart | Bericht, höchstens ein dringendes Ticket, bereit zur Umsetzung |
| `upkeep` (Pflege) | alle 7 Tage im Betriebsfenster, nicht bei ausgeschöpfter Ausgabengrenze | aus | Bericht, höchstens fünf Tickets im Backlog |

Für die Pflege sammelt die Plattform die Fakten vorher selbst: alte Branches, liegende Pull Requests und Tickets aus der Datenbank, Sicherheitsmeldungen mit einer Anfrage an GitHub. Titel und Texte von außen gehen nicht in den Auftrag, nur Namen und Zahlen.

## Grenzen

- **Nur der Zielbranch.** Rote Checks auf `agent/…` behandelt die Lieferung selbst.
- **Kein doppelter Bericht nach einem gescheiterten Deployment:** Dafür gibt es schon den Vorfall mit seinem Reparatur-Ticket.
- **Sicherheitsmeldungen** kann die GitHub App nicht lesen: Ihr fehlt das Recht „Dependabot alerts: read“. Der Auftrag sagt dann „nicht lesbar“, nicht „keine“.
- **Neue Paketversionen** kann der Bericht nicht nachsehen; dafür fehlt ein Werkzeug (E17, `web_fetch`).

## Folgen

- Migration `0099_flow_starts.sql`: `flow_switches` (Schalter je Projekt und Ablauf) und `flow_starts` (Starts mit Bericht und Tickets).
- `GET /api/flow-starts`, `PUT /api/projects/:id/flow-starts/:flow`; im Office unter Einstellungen → Autonomie der Block „Abläufe, die von selbst starten“ mit Schalter und letztem Bericht.
- Wo „CI rot“ der Betriebsart folgt, verbraucht eine rote CI Modellaufrufe, und der Autopilot setzt das Reparatur-Ticket um.
- Nachtrag 16.12.2026 (Audit C1): Ein Bericht wird mit dem Werkzeug `report_submit` abgegeben, ein Rückblick (ADR 0059) mit `patch_submit`. Beide prüfen ihre Argumente mit dem Schema, und ein Fehler geht im selben Lauf an das Modell zurück. Der Block ```tickets bzw. ```patch am Ende der Antwort bleibt für eine Coding-CLI ohne Plattform-Werkzeuge.
