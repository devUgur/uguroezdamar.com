# ADR 0048: Ein Arbeitsplatz ist ein Rechner

- Status: angenommen
- Datum: 2026-11-30
- Beteiligte: Projektverantwortlicher
- Ergänzt: [ADR 0042](0042-hybrid-execution-nodes.md), [Masterplan Office](../../product/office-master-plan.md), Schritt S2

## Kontext

Der Owner will sehen, wo gearbeitet wird: Koppelt er einen Rechner, soll im Office ein Arbeitsbereich mit eigenem Entwickler erscheinen, und mehrere Rechner sollen mehrere Tickets gleichzeitig umsetzen. Bis dahin gab es einen einzigen Entwickler, die Rolle `developer`. Welcher Rechner gerade arbeitet, stand nur in einem Ereignis, und ein zweiter Rechner bekam nie einen Auftrag, solange der erste online war.

## Entscheidung

1. **Ein Arbeitsplatz (Seat) ist ein Ort, an dem ein Ticket zur Zeit umgesetzt wird.** Jeder gekoppelte, nicht widerrufene Rechner ist ein Arbeitsplatz. Die Cloud ist ein weiterer.
2. **Keine eigene Tabelle.** Der Arbeitsplatz eines Rechners ist seine Zeile in `execution_nodes`. So gibt es eine Wahrheit darüber, welche Rechner es gibt. Die Kennung ist `node:<node id>`, die der Cloud `cloud`.
3. **Ein Lauf nennt seinen Arbeitsplatz.** `runs.seat_id` (Migration `0036`) trägt `node:<node id>`; leer heißt Cloud. Daraus entstehen „arbeitet gerade an“ und „zuletzt erledigt“ je Platz.
4. **Ein Ticket je Rechner.** Bei der Wahl des Rechners wird einer übersprungen, der einen offenen Auftrag hat. Der nächste freie Rechner bekommt das Ticket, sonst der Cloud-Entwickler.
5. **Ein Entwickler je Arbeitsplatz.** `GET /api/seats` liefert je Platz einen `occupant` mit eigener Kennung (`developer@node:<id>`, `developer@cloud`) und eigenem Namen. Die Rolle, ihr Prompt und ihre Werkzeuge bleiben eine: `developer`.

## Alternativen

- **Eigene Tabelle `seats` und eigene Zeilen je Mitarbeiter in `agents`.** Das trennt Rolle und Mitarbeiter vollständig, verlangt aber, die Kennung des Agenten in Gesprächen, Ereignissen, Aufgaben, Einstellungen und Budgets umzustellen. Der sichtbare Nutzen, ein Platz je Rechner, entsteht auch ohne diesen Umbau. Er bleibt möglich, sobald ein Entwickler eigene Einstellungen je Platz braucht, etwa ein anderes Modell.
- **Mehrere Aufträge je Rechner.** Verworfen: Ein Platz mit einem Ticket ist im Office eindeutig darstellbar, und mehr Durchsatz entsteht durch mehr Rechner.

## Konsequenzen

- Zwei Rechner und die Cloud setzen drei Tickets gleichzeitig um, begrenzt durch die Limits je Projekt und gesamt (`work/limits.ts`).
- Die Cloud ist ein Platz ohne Obergrenze eigener Art. Wie viele Tickets dort gleichzeitig laufen, bestimmen nur die Limits. Eine Schlange mit Vorrang je Projekt ist Schritt S3.
- Einstellungen und das Tagesbudget gelten weiter für die Rolle `developer`, nicht je Platz.
- Der Verbrauch je Platz lässt sich aus `runs.seat_id` auswerten. Läufe über das Abo kosten dort 0 $.

## Verifikation und Rückprüfung

- `tests/scenario-two-machines.test.ts`: zwei Rechner, drei Projekte, Zuteilung, Anzeige je Platz, Limits.
- Auf dev: Ein zweiter gekoppelter Rechner erscheint unter `GET /api/seats` und im Office als zweiter Arbeitsbereich. Noch nicht geprüft.
- Rückprüfung, sobald ein Platz eigene Einstellungen braucht oder die Cloud eine feste Zahl von Plätzen bekommen soll.
