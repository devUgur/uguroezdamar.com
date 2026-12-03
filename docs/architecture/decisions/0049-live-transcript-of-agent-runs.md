# ADR 0049: Jeder Lauf als Live-Protokoll

- Status: angenommen
- Datum: 2026-11-30
- Beteiligte: Projektverantwortlicher
- Ergänzt: [ADR 0025](0025-synchronisierte-agentenpraesenz.md) (Live-Hub), [ADR 0042](0042-hybrid-execution-nodes.md) (Nodes), [ADR 0048](0048-seats-are-machines.md) (Arbeitsplätze)

## Kontext

Der Owner will jeden Lauf so verfolgen, wie er ein Gespräch mit Claude Code oder ChatGPT verfolgt: jeden Schritt, den Text, die Werkzeuge mit ihren Ergebnissen und die verbrauchten Tokens, live und danach nachlesbar, in der Cloud wie auf einem gekoppelten Rechner.

Bis dahin gab es zwei Lücken:

1. **Cloud:** Die Schleife (`runtime/loop.ts`) speicherte schon `thinking`, `model_result` (mit Tokens und Kosten), `tool_call` und `tool_result` als Ereignisse und schickte den Antworttext live als `delta`. Das Office zeigte davon nur während des Laufs eine kurze Liste und verwarf sie danach; Tokens sah man nur im Verbrauch. Text, den das Modell neben Werkzeugaufrufen schrieb, ging nach dem Lauf verloren.
2. **Lokal:** Claude Code lief auf dem Rechner mit `--output-format json`. Die Plattform erfuhr nur drei Phasen (`source`, `coding`, `verify`) und am Ende das Ergebnis. Was der Coder 25 Minuten lang tat, war unsichtbar.

## Entscheidung

1. **Das Protokoll sind die Ereignisse.** Kein neuer Speicher: Die Tabelle `events` ist schon die Wahrheit über einen Lauf. Das Office liest die Ereignisse eines Gesprächs als Protokoll (`apps/office/.../ui/transcript/transcript.ts`): Schritt mit Modell und Tokens, Text, Werkzeug mit Argumenten und Ergebnis, Hinweise zu Freigaben, Prüfungen und Fehlern.
2. **Cloud-Schritte tragen, was dafür fehlte.** `model_result` bekommt den Text neben Werkzeugaufrufen (`text`, höchstens 4 000 Zeichen) und `cacheReadTokens`; `tool_call` und `tool_result` bekommen die `callId`, damit Aufruf und Ergebnis sicher zusammenfinden. Eine abschließende Antwort bleibt das Ereignis `message` und wird nicht doppelt gespeichert.
3. **Der Coder auf dem Rechner streamt.** Der Node startet Claude Code mit `--output-format stream-json --verbose --include-partial-messages` und liest jede Zeile (`tooling/cli/src/commands/coder-stream.ts`). Daraus werden kurze Einträge: `text`, `thinking`, `tool_call`, `tool_result`, `usage` je Modellzug und `result`. Vorschauen werden auf dem Rechner gekürzt (600 bzw. 4 000 Zeichen) und geschwärzt, bevor sie ihn verlassen.
4. **Zwei neue Nachrichten im Node-Vertrag.** `job_transcript` (bis zu 40 Einträge, höchstens einmal je Sekunde) und `job_delta` (Live-Text, höchstens alle 300 ms). Die API nennt sie in `authenticated` unter `features: ["transcript"]`; ein Node schickt sie nur einer API, die sie kennt, weil ältere APIs die Verbindung bei unbekannten Nachrichten schließen.
5. **Die Plattform prüft und speichert.** `localImplementationTranscript` nimmt nur Einträge des offenen Auftrags genau dieses Rechners an, prüft Form und Grenzen erneut (`coderItems` in `nodes/port.ts`) und speichert jeden als Ereignis `coder_step` im Gespräch des Schritts; die Sendungen eines Pakets gehen gebündelt an den Hub. `job_delta` geht nur live hinaus und nur, wenn jemand zusieht. Offener Auftrag und Zuschauer werden je Rechner 15 Sekunden zwischengespeichert.
6. **Tokens zählen einmal.** Nur `usage`-Einträge tragen `tokens_in`/`tokens_out`; `result` wiederholt die Summen nur zur Anzeige. Läufe über das Abo kosten 0 $, der Preis, den die CLI nennt, steht als `notionalUsd` im Eintrag und fließt in kein Budget.
7. **Im Office:** Jedes Gespräch hat die Ansichten **Chat** und **Protokoll**; Gespräche eines Tickets öffnen im Protokoll. Der Kopf zeigt die Tokens (gelesen/geschrieben) und Kosten aller geladenen Schritte. Ältere Schritte lädt `GET /api/events?thread=…&before=<id>` seitenweise nach. „Läuft gerade“, der Arbeitsplatz eines Rechners und der Lieferfortschritt eines Tickets führen direkt zum Live-Protokoll.
8. **Nebenbei behoben:** Der Live-Text eines Cloud-Laufs ging immer an den Hub `main` (den des Owners) statt an den Hub des Mandanten. Er geht jetzt an `hubObjectName(tenantId)`.

## Alternativen

- **Eigene Tabelle für Protokolle oder Speichern jedes Deltas.** Verworfen: doppelte Wahrheit neben `events`, und gespeicherte Deltas wären tausende Zeilen je Lauf. Die Deltas sind eine Vorschau; was bleibt, ist der fertige Text des Schritts.
- **Die vollständige Ausgabe der CLI an die Plattform.** Verworfen: Dateiinhalte und Befehlsausgaben können Geheimnisse enthalten und sind groß. Gekürzte, geschwärzte Vorschauen genügen zum Verfolgen; die vollständige Prüfung steht weiter im Ergebnis des Auftrags.
- **Denkblöcke der Cloud-Modelle anzeigen.** Zurückgestellt: Sie liegen nur im Rohformat des Anbieters vor (`raw`). Der Coder auf dem Rechner liefert sie, und dort erscheinen sie eingeklappt als „Gedanken“.

## Konsequenzen

- Ein lokaler Lauf erzeugt je Modellzug einige Ereignisse mehr (Größenordnung: 80 Züge, einige hundert Zeilen). Das ist dieselbe Größenordnung wie ein Cloud-Lauf.
- Ohne offene Verbindung zum Rechner gehen Protokolleinträge dieser Zeit verloren; das Ergebnis des Auftrags kommt weiter über die Ausgangsliste des Nodes an.
- Ein Rechner braucht den neuen Stand der CLI (`pnpm ugur node start` aus einem aktuellen Checkout), damit er streamt. Ein alter Node arbeitet unverändert weiter, nur ohne Protokoll.
- Das Coder-Image bleibt gleich; `--include-partial-messages` braucht Claude Code ab 1.0.x, das Image hat 2.1.332.

## Nachtrag (03.12.2026): Browser verbinden sich mit dem Hub ihres Mandanten

Punkt 8 schickte den Live-Text schon an `hubObjectName(tenantId)`. Ticket und Verbindung (`POST /api/live-ticket`, `GET /api/live`) gingen aber weiter an den Hub `main`: Browser eines anderen Mandanten hätten nichts live gesehen. Auf dem Node-Host lieferte `HUB.get()` für jeden Namen denselben Hub, also hätte jeder Browser die Ereignisse aller Mandanten bekommen. Heute ist jeder Aufruf der Owner (`authorize`), die Lücke war deshalb nur angelegt.

- Das Ticket nennt seinen Mandanten: `<tenant>~<secret>` (`apps/api/src/live/ticket.ts`). `/api/live` hat weiter keine Anmeldung, fragt aber den Hub dieses Mandanten. Nur dieser Hub kennt das Geheimnis und löst es einmal ein; ein fremder Mandant im Ticket führt zu einem Hub, der es nie ausgegeben hat.
- Der Node-Host hält wie Cloudflare einen Hub je Name (`liveHub(name)`), samt eigener Zeile in `live_presence`.
- Office und Portal reichen das Ticket unverändert weiter und bleiben, wie sie sind. Tickets leben 60 Sekunden; ein Deploy unterbricht höchstens eine Verbindung, die sich gerade aufbaut.
- Belegt in `tests/api-live-ticket.test.ts`.

## Nachtrag (03.12.2026): Ein Gespräch, die Schritte unter jeder Antwort

Punkt 7 gab jedem Gespräch zwei Ansichten, **Chat** und **Protokoll**, umgeschaltet im Kopf. Der Owner fand das doppelt: Wer liest, will das Gespräch, und wer wissen will, wie eine Antwort entstand, will das an dieser Antwort sehen. Punkt 7 gilt deshalb so:

- **Eine Ansicht.** Über jeder Antwort steht eingeklappt, was zu ihr führte: „Arbeitsschritte · 3 Schritte · 2 Werkzeuge · 66k Tokens“. Aufgeklappt ist das das Protokoll dieser Strecke, Schritt für Schritt wie bisher. Zugeordnet wird über den Zeitpunkt der Antwort: Das Ereignis `message` und die gespeicherte Nachricht tragen dasselbe `at` (`withOrigins` in `apps/api/src/origin.ts`, `workOfAnswers` in `apps/office/.../ui/transcript/turns.ts`).
- Ein Lauf, der ohne Antwort endete, steht vor der nächsten Antwort, markiert mit „ohne Antwort beendet“. Was nach der letzten Antwort kommt (ein Lauf, ein Coder auf dem Rechner, ein Fehler), steht am Ende. **Gespräche eines Tickets** öffnen diese Schritte von selbst und zeigen sie live; der Live-Text kommt darunter.
- Ältere Schritte lädt „Ältere Arbeitsschritte laden“ oben im Gespräch nach. Ältere Antworten, deren Schritte nicht geladen sind, zeigen wie bisher die Werkzeugnamen als stille Zeile.
- **Der Kopf ist eine Zeile.** Im Chats-Menü stehen Titel, Verbrauch, ein Menü (Projekt wechseln, Archivieren) und Schließen in der Leiste des Menüs selbst; das Gespräch hat keinen zweiten Kopf. „live“ steht nur noch da, wenn die Verbindung fehlt, denn die Leiste des Büros zeigt sie schon. Im Inspector entfällt der Umschalter neben der Eingabe.
- Der Aktivitätsstrom zeigt weiter die Schritte eines Laufs als Liste (`RunTranscript`), mit denselben Einträgen (`WorkEntry`).
