# ADR 0057: Konten, Modellwahl je Coding-CLI und der Aktivitätsbereich

- **Status:** angenommen
- **Datum:** 01.12.2026
- **Bezug:** [ADR 0033](0033-model-providers-and-tenant-keys.md) (Anbieter und Schlüssel), [ADR 0048](0048-seats-are-machines.md) (Arbeitsplätze), [ADR 0049](0049-live-transcript-of-agent-runs.md) (Protokoll), [ADR 0052](0052-coding-clis-behind-one-contract.md) (Coding-CLIs), [ADR 0053](0053-usage-costs-quotas-and-limits.md) (Verbrauch), [ADR 0055](0055-conversations-on-machines-and-placement.md) (Gespräche auf Rechnern), [ADR 0056](0056-agent-building-blocks-like-mastra.md) (Bausteine)
- **Ändert:** in ADR 0052 die Punkte „Wahl des Modells“ (das Modell je Klasse ist jetzt einstellbar), „`ANTHROPIC_API_KEY` kommt nie in den Container“ (jetzt: nie neben dem Abo) und aus Nachtrag 1 die verworfene „eigene Einstellung für die Modellwahl“; in ADR 0053 den Satz, Abo-Läufe erschienen nicht im Verbrauch

## Anlass

Zwei Rechner des Owners sind gekoppelt, beide mit Claude Code. Daraus kamen vier Fragen:

1. Was bedeutet „Claude Code“ an einem Rechner: ein Abo für alle, oder je Rechner ein eigenes? Die Plattform wusste nur „Claude Code ist angemeldet“, nicht über welches Konto.
2. Welches Modell arbeitet für welche Aufgabe, und wo stellt man das ein? Für die Cloud gab es die Modellwahl je Rolle; für die Rechner stand die Zuordnung fest im Agenten.
3. Wie arbeitet ein CLI außerhalb eines Abos, mit einem API-Schlüssel, und wo liegen die Schlüssel?
4. Der Verbrauch zeigt Kosten. Es fehlte ein Ort, der zeigt, was gerade passiert, und Abo-Läufe standen in keiner Summe.

## Einordnung: zwei Wege zu einem Modell

| | Cloud | Rechner |
| --- | --- | --- |
| Wer arbeitet | die Laufzeit der Plattform, direkt gegen die API eines Anbieters | ein Coding-CLI im Container auf dem Rechner |
| Zugang | API-Schlüssel je Anbieter, verschlüsselt in der Agenten-API (ADR 0033) | Anmeldung des CLI auf diesem Rechner: Abo, oder ein API-Schlüssel nur dort |
| Abrechnung | je Token, Listenpreis im Katalog | Abo: pauschal, Kontingent des Abos; API-Schlüssel: je Token |
| Modellwahl | Standardmodell je Rolle (`chef-smart`, `coder`, `worker-cheap`) | Modell je Klasse des Tickets (klein, Standard, groß) je CLI |
| Live-Text, Schritte, Tokens | ja | ja, gleich aufgebaut (ADR 0049) |
| Dollar je Lauf | ja | Abo: nein, 0 $; API-Schlüssel: ja |

Beide Wege stehen auf derselben Seite (*Einstellungen → Modelle*), mit derselben Form: eine eingebaute Wahl und die des Owners. Eine gemeinsame Schicht darüber gibt es nicht und braucht es nicht: `ModelPort` ist der Vertrag der Cloud, `CoderAdapter` der Vertrag der Rechner, und der Verbrauch schreibt beide in dieselben Tabellen.

## Entscheidung

### 1. Ein Konto hat einen Namen

- Eine Anmeldung gehört weiter zu genau einem Rechner (ADR 0052): Jeder Rechner meldet sich einmal an. **Derselbe Vorgang deckt beide Fälle ab:** Meldet man auf zwei Rechnern dasselbe Abo an, teilen sie sein Kontingent; meldet man zwei verschiedene an, hat jeder sein eigenes.
- Damit die Plattform das unterscheiden kann, fragt die Anmeldung nach einem Namen für das Konto („Max privat“, „Pro Arbeit“). Er liegt als Klartext neben der verschlüsselten Anmeldung (`~/.ugur/nodes/<id>.<cli>.account.json`), zusammen mit der Art: `subscription` oder `api`. Der Rechner meldet beides mit dem Lebenszeichen (`capabilities.accounts`). Ein Name ist kein Geheimnis und keine Kennung beim Anbieter; die Plattform kürzt ihn auf Buchstaben, Ziffern und wenige Zeichen.
- Gleicher Name auf zwei Rechnern heißt für die Plattform: dasselbe Konto. Das ist eine Aussage des Owners, keine Prüfung. Anmeldungen von früher heißen „Abo“; `pnpm ugur node coder name <cli>` benennt sie ohne neue Anmeldung.
- Ein Lauf auf einem Rechner trägt CLI, Konto und Art (`runs.coder`, `runs.account`, `runs.account_mode`, Migration 0046).

Verworfen: die Anmeldung zentral ablegen und an jeden Rechner verteilen. Dann läge ein Abo-Token in der Plattform und reiste über das Netz; ADR 0052 hält ihn bewusst auf dem Rechner. Ein Token je Rechner kostet einmal zwei Minuten.

### 2. Das Modell je Klasse ist die Wahl des Owners

- Die Plattform stuft ein Ticket weiter in eine Klasse ein (`coderTier`). Neu ist, was die Klasse bedeutet: `CODER_MODELS` (`apps/api/src/nodes/port.ts`) nennt je CLI die wählbaren Modelle und die eingebaute Zuordnung; der Owner ersetzt sie je CLI und Klasse (`PUT /api/models/coders/:cli/:klasse`, *Einstellungen → Modelle*).
- Gespeichert wird in `tenant_model_defaults` unter einem eigenen Alias (`cli-<cli>-<klasse>`), also dort, wo auch das Standardmodell je Rolle liegt. Keine neue Tabelle.
- Der Auftrag nennt das Modell (`job.model`, optional). Der Agent prüft nur die Form, die sein Adapter annimmt (`accepts`): für Claude Code ein Alias oder ein Name `claude-…`, für Codex die Denktiefe. **Ein neues Modell braucht deshalb kein Release des Agenten**, nur einen Eintrag in `CODER_MODELS`. Ein Agent von vorher liest das Feld nicht und nimmt die Klasse wie bisher.
- Claude Code: Aliasse (`haiku`, `sonnet`, `opus`: das neueste Modell der Familie, das das Abo anbietet) oder eine feste Version. Codex: wenig, mittleres oder viel Nachdenken auf seinem Standardmodell. Copilot: nichts zu wählen.

### 3. Ein CLI kann mit einem API-Schlüssel statt mit dem Abo arbeiten

- `pnpm ugur node coder login claude --api-key` meldet Claude Code auf diesem Rechner mit einem Anthropic-Schlüssel an. Er wird wie ein Token aus der Zwischenablage gelesen, im Container geprüft und verschlüsselt gespeichert. Er ersetzt die Abo-Anmeldung dieses CLI auf diesem Rechner: **Ein Container bekommt genau eine der beiden Variablen**, denn `ANTHROPIC_API_KEY` hätte Vorrang vor dem Abo.
- Die Plattform bucht solche Läufe zum Listenpreis von Anthropic aus dem Katalog; ein unbekanntes Modell zählt mit der hohen Sicherheitsschätzung, wie in der Cloud.
- Der Schlüssel liegt nur auf dem Rechner. Die Schlüssel der Cloud (ADR 0033) werden nicht an Rechner verteilt: Der Container liest seine Anmeldung, und Code aus einem Repository läuft neben ihr. Sein Netz ist auf die Hosts des CLI und die Paketregistries begrenzt (ADR 0042, Nachtrag „Netz der Container“); fließt trotzdem etwas ab, soll es nur dieser eine Schlüssel sein.
- Nur Claude Code. Codex mit `OPENAI_API_KEY` und andere Anbieter über eine Anthropic-kompatible Adresse sind nicht gebaut; siehe „Nicht entschieden“.

### 4. Abo-Läufe stehen im Verbrauch

Jede Modellrunde, die ein CLI meldet (`usage` im Protokoll, ADR 0049), wird eine Zeile in `model_calls` (`apps/api/src/nodes/coder-usage.ts`): Anbieter ist das Programm (`claude-code`, `codex`, `copilot`), das Modell das, das tatsächlich antwortete, `key_source` ist `subscription` oder `node-api-key`. Ein Abo steht mit 0 $ und `price_source = subscription`. Damit erscheinen die Rechner in Läufen, Aufrufen, Tagessummen und der Aufteilung nach Modell, ohne dass ein Budget sie mitzählt.

### 5. Aktivität ist ein eigener Bereich

*Einstellungen → Aktivität* (`/settings/activity`) beantwortet „was passiert gerade“ und „was ist passiert“, der Verbrauch „was hat es gekostet“:

| Teil | Zeigt | Quelle |
| --- | --- | --- |
| Jetzt | je Arbeitsplatz: Zustand, CLI und Konto, laufendes Ticket mit Projekt, Phase, Dauer, Modell und Tokens des Laufs | `GET /api/seats`, laufende Läufe |
| Konten heute | je Konto: Arbeitsplätze, Läufe, Arbeitszeit, Tokens, Kosten (Abo: „im Abo“) | Läufe seit Mitternacht UTC |
| Verlauf | jeder Lauf einzeln: Beginn, was, wer und wo, womit, Stand, Verbrauch; Sprung zum Gespräch und zu den Schritten | `GET /api/usage/runs` |

`GET /api/usage/runs` nennt dafür Platz, CLI, Konto, Titel des Tickets und das letzte Modell und filtert nach Platz (`seat=cloud` oder `seat=node:<id>`). Kein neuer Endpunkt. Die Seite lädt alle 15 Sekunden neu, solange sie sichtbar ist; der Live-Text eines Laufs bleibt im Gespräch (ADR 0049).

## Wo Schlüssel liegen

| Art | Ort | Warum |
| --- | --- | --- |
| Secrets dieses Repositories (Datenbank, Auth, Deploy) | Infisical, bzw. GitHub-Actions-Secrets für `apps/api` | Betrieb der Plattform; unverändert |
| API-Schlüssel der Modellanbieter für die Cloud | Agenten-API, je Mandant verschlüsselt, eingetragen im Office unter *Modelle* (ADR 0033) | zur Laufzeit änderbar, je Mandant, nie wieder lesbar |
| Abo-Anmeldung oder API-Schlüssel eines CLI | auf dem Rechner, mit der Passphrase des Nodes verschlüsselt | verlässt den Rechner nie |
| Umgebungsvariablen der Projekte, an denen die Agenten arbeiten | **gibt es nicht** | siehe unten |

## Nicht entschieden

- **Umgebungsvariablen je Projekt.** *Entschieden am 03.12.2026 in [ADR 0065](0065-project-variables-vault.md): eigener Tresor je Projekt und Stufe; die Umsetzung sieht keine Werte, der Prüfschritt nur Testwerte der Stufe `development`.* Ursprünglich: Sinnvoll, sobald die Prüfung eines Projekts ohne sie nicht läuft (eine Datenbank-URL für Tests). Der Code im Container der Umsetzung kommt aber aus einem Repository und seinen Abhängigkeiten, und er erreicht den Anbieter des CLI und die Paketregistries (ADR 0042, Nachtrag „Netz der Container“): Jede Variable, die er sieht, kann dorthin abfließen. Vor einer solchen Ablage braucht es eine Trennung in „nur Prüfschritt ohne Netz“ und „Umsetzung“, und die Regel, dass dort nur Testwerte liegen. Das ist eine eigene Entscheidung des Owners.
- **Codex mit API-Schlüssel, andere Anbieter im CLI.** Der Vertrag trägt es (`apiKey` am Adapter); gebaut wird es, wenn ein Schlüssel dafür da ist und geprüft werden kann.
- **Kontingent eines Abos.** Kein Anbieter nennt es über eine Schnittstelle, die der Container nutzen darf. Die Plattform zählt Läufe, Zeit und Tokens je Konto und merkt ein leeres Kontingent erst am Fehler des CLI (30 Minuten Pause, ADR 0052).
- **Werkzeugaufrufe der CLIs im Verbrauch.** Sie stehen im Protokoll des Gesprächs, nicht in `tool_calls`.

## Verifikation

- `tests/scenario-two-subscriptions.test.ts`: zwei Rechner mit zwei Konten setzen zwei Tickets gleichzeitig um; jeder Lauf nennt CLI, Modell und Konto; das Abo steht mit 0 $, der API-Schlüssel mit dem Listenpreis im Verbrauch; die Summen je Konto stimmen; die Modellwahl ändert den Auftrag und nimmt nur, was das CLI anbietet.
- `tests/node-coders.test.ts`: Jedes Modell der Plattform nimmt der Adapter an, die eingebaute Zuordnung ist auf beiden Seiten dieselbe, ein fremdes Modell erreicht die Befehlszeile nie; Abo und API-Schlüssel landen in je einer eigenen Variable; der Kontoname liegt neben der Anmeldung und enthält sie nicht.
- `tests/scenario-conversation-on-a-machine.test.ts`: Ein Gespräch auf einem Rechner steht mit Konto und 0 $ im Verbrauch.
- Grün auf SQLite und Postgres (`pnpm check`, `pnpm test:pg`). Die Seite *Aktivität* im Browser gegen `api-dev` gesehen.
- **Auf dev mit beiden Rechnern des Owners, 01.12.2026, 17:20:** je eine Lesefrage an den Entwickler jedes Rechners im Projekt Repoan-CLI, gleichzeitig gestellt. Beide liefen auf ihrem Rechner mit Claude Code über das Abo, 26 Sekunden davon gleichzeitig: `DESKTOP-UVFI0K0` 27 s, 2 Modellrunden, 36 444 Tokens ein und 280 aus; `Ugur` 32 s, 2 Modellrunden, 36 214 ein und 263 aus; Modell jeweils `claude-sonnet-5-5`, 0 $. *Aktivität* zeigt beide Läufe einzeln und zusammen als ein Konto „Abo“ mit 73 Tsd. Tokens. Beide Agenten liefen noch mit dem Stand von vorher: Sie nennen kein Konto (deshalb „Abo“) und lesen `job.model` nicht.
- **Nicht belegt:** eine Anmeldung mit echtem API-Schlüssel, ein Lauf mit einer festen Modellversion auf einem Rechner, zwei verschiedene Abos (beide Rechner nutzen derzeit dasselbe oder sind nicht benannt), und zwei Tickets statt zwei Gespräche nebeneinander.

## Nachtrag, 02.12.2026: Jede Antwort trägt ihre Herkunft

Anlass: Im Gespräch war hinterher nicht zu sehen, welches Modell auf welchem Rechner geantwortet hatte, und in der Chat-Liste nicht, zu welchem Projekt ein Gespräch gehört. Die Angaben gab es, aber verteilt: der Lauf mit seinem Arbeitsplatz in `runs`, das Modell in `model_calls`, die Antwort als Ereignis `message` ohne Bezug zu beidem.

1. **Die Herkunft wird mit der Antwort gespeichert.** `emit()` nimmt für ein `message` den Lauf entgegen (`runId`, keine eigene Spalte) und legt unter `data.by` ab, was `originOf` (`apps/api/src/origin.ts`) in diesem Moment aus dem Verbrauchsbuch liest: Arbeitsplatz mit Namen, Coding-CLI oder Anbieter, das Modell des letzten gelungenen Aufrufs, frühere Modelle desselben Laufs, Konto und ob Abo, Aufrufe, Tokens, Kosten, Dauer. Es ist eine Kopie zum Zeitpunkt der Antwort: Sie bleibt richtig, wenn ein Rechner umbenannt oder entfernt wird. Es gibt keine zweite Buchführung; die Quelle ist dieselbe wie für *Verbrauch* und *Aktivität*.
2. **Alle drei Wege schreiben sie:** die Antwort eines Laufs in der Cloud, die Antwort eines Rechners im Gespräch (`machineAnswer`) und der Abschluss eines Tickets auf einem Rechner. Ein Hinweis der Plattform ohne Lauf (Limit erreicht, Projekt entfernt) hat keine Herkunft. Lässt sie sich nicht lesen, wird die Antwort trotzdem gespeichert.
3. **Das Gespräch bekommt sie beim Lesen.** Der gespeicherte Verlauf ist das, was das Modell liest, und kennt keine Herkunft. `GET /api/threads/:id` ordnet jeder Antwort Zeit und Herkunft aus dem Ereignisprotokoll zu (`withOrigins`: gleicher Text, neueste zuerst, jeder Eintrag einmal). Verworfen: die Herkunft in den Verlauf schreiben. Der Verlauf liegt je nach Host an zwei Orten und geht an die Modelle; ein Feld dort wäre eine dritte Kopie mit eigenem Umzug.
4. **Das Office zeigt sie klein unter jeder Antwort**, im Gespräch wie im Protokoll: Uhrzeit, Arbeitsplatz, Programm, Modell. Ein Klick öffnet alles Gespeicherte. Eine Antwort über ein Abo zeigt „über das Abo, ohne Preis je Token“ statt 0 $. Ältere Antworten ohne gespeicherte Herkunft zeigen nur die Zeit; es wird nichts behauptet, was nicht festgehalten wurde.
5. **Das Projekt steht am Gespräch:** in der Chat-Liste unter jedem Titel, im Kopf jedes Gesprächs, und über der Liste ein Filter nach Projekt.

Belegt durch `tests/api-origin.test.ts` (SQLite und Postgres). **Nicht gebaut:** die Herkunft der Nachricht des Owners (welches Gerät, welche Oberfläche) und die Anzeige des Modells schon während eine Antwort entsteht.
