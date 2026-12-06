# Cloudflare-Verbrauch der Agenten-API

**Zweck:** Wofür `apps/api` Cloudflare-Kontingent verbraucht, je Funktion geschätzt, und wovon die API bei Cloudflare abhängt. Entscheidungen: [ADR 0024](../architecture/decisions/0024-agent-platform-on-cloudflare.md), [ADR 0025, Nachträge](../architecture/decisions/0025-synchronisierte-agentenpraesenz.md), [ADR 0040](../architecture/decisions/0040-platform-core-and-providers.md).

Cloudflare ist hier ein Anbieter, nicht die Architektur. Der Kern spricht nur mit den Ports in `apps/api/src/platform/ports.ts`. Die Tabelle unten zeigt, welcher Port heute auf welchem Cloudflare-Dienst läuft und was ein Wechsel bedeuten würde.

## Abhängigkeiten

| Port | Cloudflare-Dienst heute | Wofür | Kontingent (Workers Free) | Austauschbar durch |
| --- | --- | --- | --- | --- |
| `SqlPort` | D1 `agents` | Threads, Aufgaben, Ereignisse, Workflows, Freigaben, `live_presence` | 5 Mio. Lesezeilen, 100.000 Schreibzeilen am Tag | SQLite, libSQL, Postgres (Dialekt prüfen) |
| `KeyValuePort` | KV | Einmal-Tickets (Office-Anmeldung), Caches | 100.000 Lesungen, 1.000 Schreibungen am Tag | Redis, SQL-Tabelle |
| `BlobPort` | R2 | Anhänge, Artefakte | 10 GB, 1 Mio. Class-A-Operationen im Monat | S3-kompatibel |
| `ActorStatePort` / `ActorDirectory` | Durable Objects (`AgentRuntime`, `LiveHub`, `OfficePresence`, `KnowledgeIndexer`, `Workstation`, `NodeSession`) | ein Gespräch, Live-Verbindungen, Büro-Zustand, Indexierung | **100.000 Requests am Tag**, der knappste Wert | Prozess je Actor plus Queue, z. B. Node mit SQLite |
| `VectorIndexPort` | Vectorize | Wissenssuche | 30 Mio. abgefragte Dimensionen im Monat | pgvector, Qdrant |
| `InferencePort` | Workers AI (Embeddings) | Vektoren fürs Wissen | 10.000 Neurons am Tag | jeder Embedding-Anbieter |

Sprachmodelle (Gemini, DeepSeek, Modal) laufen über die Anbieter-Gateways und zählen nicht zum Cloudflare-Kontingent. Ihre Kosten stehen in `model_calls` und als Tagessummen in `usage_daily`.

## Verbrauchsmodell: Durable-Objects-Requests

Jeder Aufruf eines Durable Objects zählt als ein Request: RPC, `fetch`, Alarm und jede eingehende WebSocket-Nachricht, die das Objekt weckt. Ein Ping, den `setWebSocketAutoResponse` beantwortet, zählt nicht.

| Vorgang | Requests seit Nachtrag 2 | Vorher |
| --- | --- | --- |
| Office öffnen (Raum laden, Ticket, WebSocket) | 3 (`configure`, `issueTicket`, `fetch`) | 4 und mehr, dazu ein `setViewers` |
| Office offen, niemand arbeitet | 0 pro Minute | bis zu 40 pro Minute (Bewegungsalarme und Broadcasts) |
| Gespräch ansehen | 0, aus D1 (R6a); einmal 1 für ein Gespräch, das noch nicht umgezogen ist | 2 (`history` und `status`) |
| Gespräch ändern (PATCH) | 0, Status aus D1 (R6a) | 2 |
| Nachricht an einen Agenten, eine Stufe | 1 (`chat`) plus 1 Alarm je Stufe | gleich |
| Ereignis, niemand verbunden | 0 | 1 Hub und 1 Office je Ereignis |
| Ereignis, Browser verbunden | gebündelt: ein Hub-Request je Sekunde und Gespräch, Office nur bei offenem Office (Nachtrag 3) | 1 Hub und 1 Office je Ereignis |
| Gestreamter Text, niemand verbunden | 0 | 1 pro Sekunde |
| Gestreamter Text, Browser verbunden | 1 pro Sekunde | 4 pro Sekunde (vor Nachtrag 1) |

**Faustregel für einen Arbeitstag:** Ein Agent mit 20 Stufen und 15 Ereignissen pro Stufe braucht ohne Zuschauer etwa 20 Alarme, 1 `chat` und die Office-Aufrufe der Tätigkeitswechsel, zusammen unter 100 Requests. Mit offenem Office kommen die Hub-Broadcasts dazu: rund 300 Ereignisse und eine Minute gestreamter Text je Stufe, zusammen etwa 1.500 Requests. Das Kontingent reicht damit für deutlich über 50 solcher Agenten-Tage. Vor Nachtrag 1 hat ein einziges offenes Office über den Tag mehr als 50.000 Requests verbraucht.

**D1 statt Durable Objects (R6a):** Jede Nachricht eines Gesprächs ist jetzt eine geschriebene Zeile in D1 (Grenze 100.000 am Tag), dazu je Stufe ein paar Zeilen für den Laufzustand. Ein Agenten-Tag mit 20 Stufen schreibt etwa 300 Zeilen; die Grenze trägt damit über 300 solcher Tage.

## Gelesene Zeilen in D1

D1 zählt jede Zeile, die eine Abfrage ansieht, nicht die Zeilen der Antwort. Am 30.11.2026 waren es 5,6 Mio. von 5 Mio. Ursache war der Index `events(tenant_id, id)`: Ohne Statistik wählte SQLite ihn für fast jede Abfrage mit Mandant und `ORDER BY id` und ging dafür alle Ereignisse des Mandanten durch. Migration `0040_event_indexes.sql` und die angepassten Abfragen beheben das.

Gemessen lokal mit Miniflare-D1 (`meta.rows_read`) und einem erfundenen Bestand: 3.000 Ereignisse, 600 Modellaufrufe, 60 Aufgaben, 5 offene Schritte.

| Abfrage | vorher | nachher |
| --- | --- | --- |
| Tafel neu laden (sieben Routen nach einem Live-Ereignis) | 13.241 | 1.663 |
| `/api/agents` | 24.356 | 22 |
| `/api/office/state` | 12.037 | 21 |
| Gespräch öffnen (`/api/threads/:id`) | 3.003 | 54 |
| Cron (`runMaintenance`) | 15.099 | 88 |
| `team_status` | 13.883 | 340 |

- **Regel:** Was bei jeder Aktualisierung des Büros oder je Agentenschritt läuft, findet seine Zeilen über einen Index. `tests/rows-read.test.ts` prüft das an den Plänen der echten Abfragen.
- **`ORDER BY +id`:** Das Plus verhindert, dass SQLite den Index nach der Sortierung statt nach dem Filter wählt.
- **Bewusst offen:** Die Datenbank-Ansicht (`/settings/data`) zählt alle Tabellen und liest dafür jede Zeile einmal. Die Agenten-Details zählen alle Ereignisse des Agenten. Die Tafel liest seit ADR 0053 nur noch die Tagessummen.

## Cron: hängende Schritte beenden

Ein Cron-Trigger ruft den Worker alle 5 Minuten auf (`triggers.crons` in `apps/api/wrangler.jsonc`, Handler `scheduled` in `src/cloudflare/worker.ts`, `clockWork` in `src/maintenance.ts`). Zur vollen Viertelstunde läuft die ganze Wartung: Sie beendet Ablaufschritte, die 40 Minuten lang nichts gemeldet haben ([Masterplan Office](../product/office-master-plan.md), Phase 1), und gleicht Git, Modelllisten und Sprints ab. Dazwischen läuft nur der Autopilot ([ADR 0067](../architecture/decisions/0067-autopilot.md)), damit die Kette Ziel → Plan → Sprint nicht je Glied eine Viertelstunde wartet.

- **Kosten ohne Arbeit:** 288 Worker-Requests am Tag je Umgebung. Zwischen den Viertelstunden zwei D1-Abfragen (Tickets ohne Ablauf in QA, Projekte mit Autopilot); zur Viertelstunde wie bisher die Wartung. Kein Durable-Objects-Request.
- **Kosten bei einem Treffer:** ein Durable-Objects-Request zum Stoppen des Gesprächs und, wenn der Schritt neu startet, die Requests eines normalen Schrittstarts.

## Wer zuhört: `live_presence`

Der `LiveHub` schreibt beim Verbinden und beim Schließen jedes Sockets, wie viele Verbindungen offen sind und wie viele davon Office-Ansichten sind (Migration `0029_live_presence.sql`). Sender lesen das in D1, bevor sie den Hub aufrufen.

- `emit()` liest den Wert in derselben Anweisung, die das Ereignis speichert (`RETURNING … (SELECT sockets …)`). Das kostet keinen zusätzlichen D1-Aufruf.
- Gestreamter Text fragt einmal je Stufe nach.
- `OfficePresence` veröffentlicht nur, wenn ein Office offen ist.

**Grenzfälle:**

- Bricht ein Deploy Verbindungen ab, ohne dass `webSocketClose` läuft, bleibt ein zu hoher Wert stehen. Dann wird wie früher gesendet, bis der nächste Socket schließt. Das ist harmlos.
- Der Wert fehlt nur vor der ersten Verbindung nach der Migration. Ein Browser lädt beim Verbinden ohnehin den aktuellen Stand (Snapshot und Ereignisse seit seiner letzten ID).

## Plan und Grenzen

Das Konto hat seit 30.11.2026 **Workers Paid** (5 $ im Monat, Abrechnungszeitraum ab dem 3.). Die Kontingente oben in der Tabelle sind die des kostenlosen Plans; was wirklich gilt, steht je Plan im Katalog `apps/api/src/usage/quotas.ts` und in den Einstellungen ([ADR 0053](../architecture/decisions/0053-usage-costs-quotas-and-limits.md)).

| Was | Kostenlos | Workers Paid | darüber |
| --- | --- | --- | --- |
| D1 gelesene Zeilen | 5 Mio. am Tag | 25 Mrd. im Monat | 0,001 $ je Mio. |
| D1 geschriebene Zeilen | 100.000 am Tag | 50 Mio. im Monat | 1 $ je Mio. |
| Durable-Objects-Anfragen | 100.000 am Tag | 1 Mio. im Monat | 0,15 $ je Mio. |
| Worker-Anfragen | 100.000 am Tag | 10 Mio. im Monat | 0,30 $ je Mio. |
| KV-Schreibungen | 1.000 am Tag | 1 Mio. im Monat | 5 $ je Mio. |
| Neurons (Workers AI) | 10.000 am Tag | 10.000 am Tag | 0,011 $ je 1.000 |

Der Plan wird abgeglichen, nicht geraten:

```bash
pnpm ugur cf usage          # Plan, Auslastung des Zeitraums, teuerste Abfragen
pnpm ugur cf sync           # Was die API von dev und prod als Plan kennt
pnpm ugur cf sync --apply   # Plan vom Konto lesen und im KV der API ablegen (--stage dev|prod)
```

`pnpm dev:office` gleicht dev bei jedem Start ab. Nach einem Planwechsel einmal `pnpm ugur cf sync --apply` für prod.

## Beobachten

- **In den Einstellungen des Office:** *Verbrauch & Limits → Infrastruktur* zeigt alle Dienste des Abrechnungszeitraums gegen die Mengen des Plans. Aufgeklappt stehen dort Tage, Verursacher, Hochrechnung und Preis. Ab 70 % warnt ein Wert. Darunter stehen die Abfragen mit den meisten gelesenen Zeilen; viele Zeilen je Aufruf heißen: Es fehlt ein Index.
  - Quelle: `GET /api/usage/infra`, nur für den Owner. Der Kern kennt nur den Port `InfraUsagePort`, den Katalog und den abgelegten Plan.
  - Auf Cloudflare beantwortet `cloudflare/usage.ts` den Port mit zwei GraphQL-Abfragen (Summen je Tag; Speicher und teuerste Abfragen). Dieselbe Datei nutzt die CLI.
  - Die Antwort bleibt fünf Minuten je Isolate gespeichert. Das kostet keinen Durable-Objects-Request und keinen KV-Schreibvorgang.
  - Voraussetzung ist `CF_ANALYTICS_TOKEN`, ein eigener, nur lesender API-Token. Den Token legt der Owner an: im Cloudflare-Dashboard *Custom token*, *Account · Account Analytics · Read*, nur dieses Konto. Er kommt in Infisical (prod), dann `pnpm ugur api secrets --apply`; der nächste API-Deploy setzt ihn als Worker-Secret. Ohne Token zeigt das Office einen Hinweis statt Zahlen.
- **Modellkosten:** *Verbrauch & Limits → Überblick*, aus den Tagessummen `usage_daily`; je Aufruf aus `model_calls`.

## Was bewusst nicht passiert

- **Kein Redis:** Die Last kommt aus unnötigen Aufrufen, nicht aus fehlender Geschwindigkeit. Ein weiterer Dienst wäre eine weitere Abhängigkeit ohne belegten Nutzen.
- **Keine Migration weg von D1:** Die Ports halten den Weg offen. Ein Wechsel lohnt erst, wenn D1-Grenzen gemessen erreicht werden.
- **Kein Verlass auf Workers Paid:** Die Tagesgrenzen sind weg, aber jede unnötige Zeile und jeder unnötige Request kostet dann Geld. Die Optimierungen bleiben richtig.
