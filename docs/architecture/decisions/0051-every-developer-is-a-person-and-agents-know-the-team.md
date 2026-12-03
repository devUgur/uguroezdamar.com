# ADR 0051: Jeder Entwickler ist ansprechbar, Agenten kennen den Stand des Teams

- **Status:** angenommen; Punkt 2 und „Nicht entschieden“ ersetzt durch [ADR 0055](0055-conversations-on-machines-and-placement.md)
- **Datum:** 01.12.2026
- **Bezug:** [ADR 0047](0047-office-world-of-hex-rooms-and-browser-simulation.md), [ADR 0048](0048-seats-are-machines.md), [ADR 0049](0049-live-transcript-of-agent-runs.md)

## Anlass

Im Büro sitzt je Arbeitsplatz ein Entwickler (ADR 0048), hinter allen steht aber ein Agent mit einem Gespräch je Bereich. Daraus folgten drei Fehler, die der Owner am 30.11.2026 gesehen hat:

1. Die Empfängerliste des Eingabefelds kannte nur Agenten, also einen „Entwickler“ statt der Entwickler, die man sieht.
2. Auf „Was machst du gerade?“ antwortete der Entwickler „an nichts“, obwohl sein Ticket auf eine Freigabe wartete: Ein Gespräch ist ein eigener Thread und weiß nichts von den Läufen an Tickets.
3. Ein Schritt, der auf eine Freigabe wartet, zählte als Arbeit. Die Figur „arbeitete“ stundenlang. Im konkreten Fall ging es um einen Pull Request, den es schon gab.

## Entscheidung

1. **Ein Gespräch gehört zu einem Platz.** `threads.seat_id` nennt den Rechner (`node:<id>`); ohne Wert ist es die Cloud. Die Person im Office heißt wie in `GET /api/seats` (`developer@cloud`, `developer@node:<id>`).
2. **Das Gespräch führt die Cloud, auch für einen Rechner.** *(Ersetzt durch ADR 0055: Der Rechner antwortet selbst; die Cloud nur, wenn er nicht kann, und sagt dann warum. Die 409 für Läufe an Tickets gilt weiter.)* Auf dem Rechner läuft nur Arbeit an Tickets (Claude Code, ADR 0042). Prompt und Oberfläche sagen das. Ein Lauf eines Rechners nimmt keine Nachrichten an: `POST /threads/:id/chat` antwortet dort mit 409, weil ein Cloud-Lauf im selben Gespräch den Schritt beenden würde.
3. **Jeder Agent kann sagen, was läuft.** Das Werkzeug `team_status` nennt laufende und wartende Schritte mit Platz und letzten Handlungen. Es gibt es nur in Gesprächen; Läufe an Tickets zahlen dafür keine Tokens. Was aus privaten Repositories stammt, markiert das Gespräch nach ADR 0033.
4. **Warten ist nicht arbeiten.** `SeatJob.status` unterscheidet `running` und `waiting_approval`; wer eine offene Freigabe hat, steht im Office als wartend.
5. **Keine Freigabe für etwas, das schon da ist.** Ein Werkzeug kann mit `already` vor der Policy lesend prüfen, ob der Aufruf nichts ändern würde. `repo_open_pull_request` gibt so einen offenen Pull Request desselben Branches zurück, ohne den Owner zu fragen.
6. **Ein Live-Strom für alle Ansichten.** Das Office hat eine Verbindung; Sprechblasen, Stream über dem Eingabefeld und Verlauf hören darauf (`ui/stream/feed.ts`). `GET /api/events` filtert nach `agent`, `seat`, `project` und `agents=1` für die gespeicherten Seiten. Der Verlauf folgt dem Projekt des Office (Firmenebene: alle Projekte) und zeigt je Gespräch Projekt, Art und letzte Antwort; beantwortet und gewählt wird nur im Gespräch, der Verlauf verweist dorthin.

## Nicht entschieden

Ein Gespräch, das Claude Code auf dem Rechner selbst führt, und Tickets, die einem bestimmten Rechner zugewiesen werden. Beides ändert das Protokoll der Nodes (ADR 0042).

**Nachtrag 01.12.2026:** Beides ist mit [ADR 0055](0055-conversations-on-machines-and-placement.md) entschieden und gebaut.
