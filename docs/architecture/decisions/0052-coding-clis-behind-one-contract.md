# ADR 0052: Mehrere Coding-CLIs und ihre Abos hinter einem Vertrag

- **Status:** angenommen
- **Datum:** 01.12.2026
- **Bezug:** [ADR 0033](0033-model-providers-and-tenant-keys.md), [ADR 0042](0042-hybrid-execution-nodes.md), [ADR 0043](0043-task-intelligence-and-deterministic-model-routing.md), [ADR 0048](0048-seats-are-machines.md), [ADR 0049](0049-live-transcript-of-agent-runs.md)

## Anlass

Der Owner will alle seine Abos nutzen, nicht nur Claude. Auf den Rechnern lief bisher nur Claude Code; Codex war zurückgestellt, weil sich seine Anmeldung selbst erneuert. Dazu kam die Frage, wie ein Container überhaupt an ein Abo kommt, wenn Docker vom Rechner getrennt ist.

## Entscheidung

1. **Anbieter und Ausführungsort bleiben getrennt.** Alles, was ein CLI vom anderen unterscheidet (Paket, Version, Anmeldung, Befehl, Ausgabe), steht in einem Adapter unter `tooling/cli/src/coders/`. Container, Checkout, Prüfung und Rückgabe sind für alle gleich (`node-implement.ts`). Ein weiteres CLI ist eine Datei und ein Eintrag in zwei Listen; ein Test hält sie gleich.
2. **Der Container bleibt getrennt, nur die Anmeldung kommt hinein.** Kein Ordner des Rechners, kein Docker-Socket, keine Desktop-Anmeldung. Jeder Node hat je CLI eine eigene Anmeldung, verschlüsselt mit seiner Passphrase, geöffnet für genau einen Lauf. Das CLI selbst steckt mit fester Version im Image; auf dem Rechner muss es nicht installiert sein.

   | CLI | Abo | Anmeldung des Nodes | Befehl |
   | --- | --- | --- | --- |
   | Claude Code | Claude Pro, Max, Ultra | Token aus `claude setup-token`, als Variable | `pnpm ugur node coder login claude` |
   | Codex | ChatGPT | Gerätecode im Container; eigene `auth.json` in einem Wegwerf-Ordner | `pnpm ugur node coder login codex` |
   | GitHub Copilot | Copilot | feingranularer Token, nur „Copilot Requests“, ohne Repositories | `pnpm ugur node coder login copilot` |

3. **Codex erneuert nur seine eigene Anmeldung.** Nach dem Lauf übernimmt der Node die Datei, wenn Konto und Art gleich sind und nur mit den bekannten Feldern. Alles andere im Ordner wird gelöscht, auch eine vom Container gelegte Konfiguration. Stirbt der Prozess, übernimmt der nächste Start die Erneuerung.
4. **Der Rechner wird durchsucht, aber nicht geöffnet.** `node inspect`, `node coder list` und der Heartbeat nennen gefundene CLIs und ob eine Anmeldedatei existiert. Es wird nichts gestartet und keine Anmeldung gelesen. Entscheidend ist nur die Anmeldung des Nodes.
5. **Wahl des CLI:** Die Wahl des Projekts (`projects.coder`) ist fest: kein anderer Anbieter bekommt den Code. Ohne Wahl bleibt ein Projekt mit strenger Datenrichtlinie bei Claude Code, ein offenes nimmt das erste angemeldete CLI mit Kontingent (Reihenfolge: Claude Code, Codex, Copilot). Sonst übernimmt der Cloud-Entwickler.
6. **Wahl des Modells:** Die Plattform nennt nur eine Stufe aus der Modellklasse des Tickets (T0/T1 klein, T2 normal, T3/T4 groß). Claude Code macht daraus `haiku`, `sonnet`, `opus`, Codex die Denktiefe seines Standardmodells, Copilot nutzt seinen Standard.
7. **Kontingent leer oder Anmeldung ungültig** ist kein Fehler der Arbeit: Das CLI setzt auf diesem Rechner 30 Minuten aus, der Schritt läuft einmal neu. Beim zweiten Verlust entscheidet wie bisher der Owner.

## Sicherheit

Beim Umbau gefunden und behoben:

- **Git lief auf dem Host in einem Ordner, den der Container beschreiben konnte.** Eine Git-Konfiguration im Arbeitsordner (`core.fsmonitor`, Filter) hätte ein Programm auf dem Rechner starten können. Git läuft jetzt in einem Container ohne Netz, sein Verzeichnis liegt außerhalb dessen, was das CLI sieht.
- **Symbolische Links wurden verfolgt.** Ein Link im Ergebnis hätte eine Datei des Rechners in einen Commit bringen können. Übernommen werden nur normale Dateien.
- **Anmeldungen in Ausgaben:** Claude-, OpenAI- und JWT-Muster werden geschwärzt. Steht die Anmeldung in einer geänderten Datei, wird nichts übernommen.

**Bekannte Grenze:** Das CLI muss seine Anmeldung lesen können, und Schadcode im Container kann das auch; mit Codex betrifft es eine volle ChatGPT-Anmeldung. Der Container erreicht nur noch die Hosts seines CLI (Feld `hosts` im Adapter) und die Paketregistries, über einen Proxy ohne TLS-Aufbrechung ([ADR 0042](0042-hybrid-execution-nodes.md), Nachtrag „Netz der Container“). Ein erlaubter Host bleibt ein Weg nach außen: eine Veröffentlichung bei npm mit fremdem Konto, der Modellanbieter selbst, bei Copilot `api.github.com`. Auf Windows ist das mit echten Containern belegt, auch dass jedes CLI den Proxy beachtet; was offen ist, steht dort. Für eigene Repositories ist der Rest vertretbar; vor fremden bleibt Gate 6 offen.

## Was die Anbieter erlauben (Stand 01.12.2026)

- **Anthropic:** Die Anmeldung ist für die eigene, gewöhnliche Nutzung von Claude Code gedacht; `setup-token` ist für Skripte und CI dokumentiert. Verboten ist, Zugangsdaten anderer zu sammeln oder Anfragen Dritter über ein Abo zu leiten. Ob ein dauerhaft unbeaufsichtigter Betrieb noch „gewöhnlich“ ist, sagt die Seite nicht. `ANTHROPIC_API_KEY` hätte Vorrang vor dem Abo und kommt deshalb nie in den Container. ([Rechtliches](https://code.claude.com/docs/en/legal-and-compliance), [Anmeldung](https://code.claude.com/docs/en/authentication))
- **OpenAI:** empfiehlt für Automatisierung API-Schlüssel und beschreibt die ChatGPT-Anmeldung für vertrauenswürdige private Runner: eine `auth.json` je Runner, nacheinander genutzt. ([CI/CD](https://learn.chatgpt.com/docs/auth/ci-cd-auth))
- **GitHub:** dokumentiert Copilot CLI ohne Dialog mit Token. ([Anmeldung](https://docs.github.com/en/copilot/how-tos/copilot-cli/set-up-copilot-cli/authenticate-copilot-cli))
- **Google:** untersagt fremder Software die Dienste hinter der Gemini CLI. Deshalb kein Adapter; Gemini läuft über einen API-Schlüssel. ([Bedingungen](https://github.com/google-gemini/gemini-cli/blob/main/docs/resources/tos-privacy.md))

Daraus folgt: **Ein Abo arbeitet nur für seinen Inhaber.** Vor anderen Mandanten melden diese sich auf ihren eigenen Rechnern mit ihren eigenen Abos an; ein gemeinsamer Abo-Pool entsteht nie.

## Nachtrag 1 (01.12.2026): geführte Anmeldung, Standardmodell als Regel

Anlass: Der zweite Computer des Owners war gekoppelt und verbunden, nahm aber kein Ticket. Nichts im Ablauf führte zur Anmeldung eines CLI, und die Modellwahl schickte fast jede Umsetzung an das größte Modell.

1. **Koppeln, anmelden, verbinden ist ein Ablauf.** `pnpm ugur node join` fragt nach dem Koppeln, mit welchem Abo der Rechner programmiert, und verbindet erst danach; `pnpm ugur setup` führt denselben Weg. `pnpm ugur node coder login` ohne Namen fragt, welches CLI. Für Claude Code startet der Befehl `claude setup-token` selbst (ohne installiertes Claude Code dieselbe Version über `npx`); gelesen wird der Token weiter nur aus der Zwischenablage, nie aus der Ausgabe.
2. **Der Rechner sagt, ob er arbeitsbereit ist.** Der Agent nennt beim Start, was fehlt (Docker, Anmeldung), mit dem Befehl. Zwischen den Lebenszeichen sieht er alle 20 Sekunden nach, ob eine Anmeldung dazukam oder Docker sich änderte, und meldet es sofort; das Office wartet nicht mehr bis zu vier Minuten. Während eines Auftrags ruht diese Prüfung.
3. **Die Klasse „Standard“ ist die Regel** (`coderTier` in `apps/api/src/nodes/port.ts`): T0 und T1 werden „klein“, T4 „groß“, alles andere „Standard“. Vorher lagen T3 und T4 beide auf „groß“, und T3 bekommt jedes Ticket, in dem „implementier“, „Backend“ oder „Datenbank“ steht. Für Claude Code heißt das Sonnet statt Opus; das schont das Kontingent des Abos, das für Opus am engsten ist.
4. **Nach einer Rückgabe der QA eine Klasse höher.** `tasks.escalated` setzt die QA schon für die Cloud (ADR 0043); die Rechner lesen dasselbe Feld. Ein verlorener Auftrag oder eine Runde ohne grüne Prüfung hebt die Klasse nicht: Das sagt nichts über das Modell.
5. Das Ereignis `local_implementation` (`started`) nennt CLI und Klasse; welches Modell antwortete, steht wie bisher an jedem Schritt des Verlaufs.

Verworfen: feste Modellversionen im Adapter (ein neues Modell bräuchte ein Release des Agenten; die Aliasse folgen dem Abo), eine eigene Einstellung für die Modellwahl je Projekt (die Einstufung am Ticket lässt sich schon überschreiben), der Parameter `--effort` (ohne Messung, welcher Wert sich lohnt, bleibt es beim Standard des Modells).

Belegt durch `tests/node-coders.test.ts`, `tests/node-implement.test.ts`, `tests/node-cli-connection.test.ts`, `tests/office-settings.test.ts`. **Nicht belegt:** die geführte Anmeldung in einem echten Terminal (sie braucht den Browser und das Abo des Owners) und ein Ticket mit dem Standardmodell auf einem Rechner.

## Nachtrag 2 (01.12.2026): Konto, Modellwahl, API-Schlüssel

[ADR 0057](0057-accounts-models-and-activity.md) ändert drei Punkte dieser ADR: Das Modell je Klasse ist die Wahl des Owners (Punkt 6 nennt nur noch die eingebaute Zuordnung), ein CLI kann statt mit dem Abo mit einem API-Schlüssel angemeldet sein (ein Container bekommt weiter nie beides), und jede Anmeldung trägt den Namen ihres Kontos.

## Nachtrag 3 (01.12.2026): mehrere Pläne je CLI, lokale Modelle, Z.ai

Anlass: Der Owner will mehr Arbeit über vorhandene Abos und über Modelle auf den eigenen Rechnern laufen lassen. Dafür braucht es kein weiteres CLI: Claude Code spricht jeden Endpunkt, der das Anthropic-Format versteht. Offen war, wie die Plattform solche Wege unterscheidet, wenn das Programm dasselbe bleibt.

### Entscheidung

1. **Ein Plan ist eine eigene Coder-ID, kein Schalter an einem CLI.** Die ID sagt, wer den Code bekommt. An ihr hängen schon die Wahl des Projekts (`projects.coder`), die Pause bei leerem Kontingent, die Datei der Anmeldung, die Liste im Heartbeat und jedes Ereignis. Ein zweites Feld „Profil“ müsste durch Vertrag, Datenbank und Ereignisse laufen, und `coder = claude` würde nicht mehr sagen, wohin der Code geht. Das Programm ist eine Eigenschaft des Adapters (`cli`); Pläne eines CLI teilen sich sein Image und unterscheiden sich nur in Variablen (`tooling/cli/src/coders/claude-plans.ts`).

   | ID | Name im Office | Programm | Der Code geht an | Anmeldung des Nodes |
   | --- | --- | --- | --- | --- |
   | `claude` | Claude Code | Claude Code | Anthropic (Abo) | Token aus `claude setup-token` |
   | `codex` | Codex | Codex | OpenAI (ChatGPT-Abo) | Gerätecode |
   | `copilot` | GitHub Copilot | Copilot CLI | GitHub (Copilot-Abo) | feingranularer Token |
   | `zai` | Z.ai GLM | Claude Code | Z.ai (GLM Coding Plan) | API-Schlüssel des Plans |
   | `ollama` | Ollama (lokal) | Claude Code | niemanden: Modell auf dem Rechner | keine; gewählt wird ein Modell |
   | `lmstudio` | LM Studio (lokal) | Claude Code | niemanden: Modell auf dem Rechner | keine; gewählt wird ein Modell |

2. **Drei Orte, eine Regel je Ort** (`CODER_PLACES` in `apps/api/src/nodes/port.ts`):
   - **Abo** (`claude`, `codex`, `copilot`): wie bisher.
   - **Offener Anbieter** (`zai`): darf Inhalte auswerten (ADR 0033). Ein Projekt mit strenger Datenrichtlinie geht nie dorthin, **auch nicht, wenn es ihn gewählt hat**. Dann nimmt kein Rechner das Projekt, und der Schritt nennt den Grund. Das ist neu: Für die drei Abos schlägt die Wahl des Projekts weiter die Richtlinie.
   - **Lokal** (`ollama`, `lmstudio`): Das Modell läuft auf dem Rechner selbst, kein Anbieter sieht den Code. Das ist der strengste Ort, den es gibt; jede Datenrichtlinie erlaubt ihn. Genommen wird er **nur, wenn das Projekt ihn gewählt hat**: Ob ein lokales Modell ein Ticket schafft, ist nicht gemessen, und ein stiller Standard, der Tickets scheitern lässt, spart nichts.
   - Ohne Wahl gilt: streng → Claude Code; offen → das erste angemeldete Abo mit Kontingent in der Reihenfolge Claude Code, Codex, Copilot, Z.ai.
3. **Ein lokales Modell hat kein Konto.** Wo bei einem Abo der Name des Kontos steht (ADR 0057), steht der Name des gewählten Modells; seine Läufe stehen mit 0 $ im Verbrauch, unter dem Anbieter `ollama` oder `lmstudio`. Z.ai bekommt wie jedes Abo einen Kontonamen und steht als `zai-coding-plan` im Verbrauch.
4. **Ein lokales Modell wird nur angeboten, solange sein Server antwortet.** Der Node nennt den Plan im Heartbeat nur dann, die Plattform prüft es beim Empfang gegen `localModelServices` noch einmal. Vor jedem Lauf fragt der Node den Server, ob das gewählte Modell da ist: Ohne Server versucht Claude Code es zehnmal über vier Minuten, bevor es etwas sagt. Fehlt Server oder Modell, ruht der Plan 30 Minuten wie ein Abo ohne Anmeldung.
5. **Der Container erreicht den Rechner nicht, nur seine Modellaufrufe tun es.** Seit dem Netz je Container ([ADR 0042](0042-hybrid-execution-nodes.md), Nachtrag „Netz der Container“) hat ein Lauf keine Adresse des Rechners. Der Proxy des Laufs bekommt für einen lokalen Plan eine einzige Ausnahme: `POST /v1/messages` (und `/count_tokens`) reicht er an den Port des Modellservers weiter, 11434 für Ollama, 1234 für LM Studio. Die Modellliste, das Laden und Löschen von Modellen und alles andere auf dem Rechner bleiben zu. Claude Code fragt dafür den Proxy selbst (`ANTHROPIC_BASE_URL=http://egress:3128`). Hosts eines Anbieters hat ein lokaler Plan keine; sein Container erreicht sonst nur die Paketregistries. Port und Pfade stehen fest im Code; weder ein Auftrag noch die Plattform kann sie ändern. Unter Docker Desktop reicht ein Server, der nur auf `127.0.0.1` hört (am 01.12.2026 unter Windows gemessen). Unter Linux erreicht der Proxy den Rechner über die Docker-Brücke: Der Server muss dort hören (`OLLAMA_HOST=0.0.0.0:11434`, `lms server start --bind 0.0.0.0`) und ist dann auch im lokalen Netz erreichbar.
6. **Eine Sitzung trägt genau eine Anmeldung.** Z.ai bekommt seinen Schlüssel als `ANTHROPIC_AUTH_TOKEN`, ein lokaler Server den Platzhalter aus seiner Anleitung. Der Container von Z.ai erreicht `api.z.ai` und die Registries, sonst nichts. Weder der Token des Anthropic-Abos noch ein Anthropic-Schlüssel (ADR 0057) reist mit; ein Test hält beides. Die Anmeldung übernimmt keinen Schlüssel, der wie der eines anderen Anbieters aussieht.
7. **Schlüssel ohne bekannte Form werden nach Wert geschwärzt.** Die Muster kannten Claude, OpenAI und GitHub. Der Schlüssel eines Laufs wird jetzt aus allem entfernt, was das CLI schreibt, bevor es den Rechner verlässt.
8. **Eine abgelehnte Anmeldung beendet den Lauf sofort.** Claude Code wiederholt ein HTTP 401 zehnmal; der Leser bricht bei der zweiten Ablehnung ab und meldet „Anmeldung ungültig“. Das gilt für alle Pläne von Claude Code.
9. **Modellwahl:**

   | Klasse | Claude Code | Z.ai GLM | Ollama, LM Studio | Codex | Copilot |
   | --- | --- | --- | --- | --- | --- |
   | klein | `haiku` | `glm-5.3-flash[1m]` | das gewählte Modell | wenig Nachdenken | Standard des Abos |
   | Standard | `sonnet` | `glm-5.4[1m]` | das gewählte Modell | mittleres Nachdenken | Standard des Abos |
   | groß | `opus` | `glm-5.4[1m]` | das gewählte Modell | viel Nachdenken | Standard des Abos |

   Das ist die eingebaute Zuordnung. Seit ADR 0057 wählt der Owner je Klasse; für Z.ai stehen die beiden Modelle zur Wahl, für ein lokales Modell gibt es auf der Plattform nichts zu wählen. Z.ai löst die Aliasse von Claude Code über `ANTHROPIC_DEFAULT_*_MODEL` auf; die Namen sind die der „Manual configuration“ auf Z.ais Seite. Dieselbe Seite nennt an anderer Stelle GLM-5.3-Flash für alle drei; welches Modell ein Plan tatsächlich bedient, zeigt erst ein Lauf. Lokal gibt es ein Modell für alle Klassen: Ein Rechner hält meist eines im Speicher, ein Wechsel kostet Minuten. Claude Code bekommt lokal 64 000 Token als Kontextgröße genannt; das Fenster selbst stellt der Owner am Server ein.

### Was die Anbieter erlauben (gelesen am 01.12.2026)

Wörtlich steht jeweils nur die entscheidende Stelle; der Rest ist zusammengefasst.

- **Anthropic** dokumentiert `ANTHROPIC_BASE_URL` und `ANTHROPIC_AUTH_TOKEN` und schreibt, es „doesn't support routing Claude Code to non-Claude models through any gateway“. Das heißt: keine Unterstützung, wenn es dort nicht läuft. Ein Verbot steht auf der Seite nicht; ob die Nutzungsbedingungen es anders sehen, sagt sie nicht. ([Gateways](https://code.claude.com/docs/en/llm-gateway), [Variablen](https://code.claude.com/docs/en/env-vars))
- **Z.ai, Werkzeuge:** Der Plan gilt nur „within officially supported tools and products“; Claude Code steht in der Liste. ([Nutzungsrichtlinie](https://docs.z.ai/devpack/usage-policy), [Werkzeuge](https://docs.z.ai/devpack/tool/others), [Einrichtung](https://docs.z.ai/devpack/tool/claude))
- **Z.ai, Automatisierung:** Die Abo-Bedingungen (§ 4) untersagen allgemeinen API-Zugriff aus eigenen Anwendungen, Zugriff über nicht unterstützte Werkzeuge (genannt wird „SDK-based access“) und „bulk or automated usage on behalf of others“. **Zu unbeaufsichtigten Läufen eines unterstützten Werkzeugs für den Inhaber selbst sagen sie nichts**, und ob `claude -p` als „SDK-based access“ zählt, ist nicht definiert. Folgen laut § 4: gekürztes Kontingent, Sperre, Kündigung ohne Erstattung. Dieses Risiko trägt der Owner; die Anmeldung nennt es, bevor sie den Schlüssel nimmt. ([Abo-Bedingungen](https://docs.z.ai/legal-agreement/subscription-terms))
- **Z.ai, Daten:** Für „individual users“ behält sich Z.ai vor, Inhalte zur Verbesserung seiner Dienste zu verarbeiten; für API-Kunden gilt das nur mit Zustimmung. Unter welche Regel der Coding Plan fällt, steht nirgends. Er ist an eine natürliche Person lizenziert, also wird er hier wie ein Privatkonto behandelt: nur offene Projekte. Verarbeitet wird laut Datenschutzerklärung in der Regel in Singapur. ([Nutzungsbedingungen](https://docs.z.ai/legal-agreement/terms-of-use), [Datenschutz](https://docs.z.ai/legal-agreement/privacy-policy))
- **Ollama und LM Studio** beschreiben Claude Code gegen ihren Server selbst, mit `ANTHROPIC_BASE_URL` und einem Platzhalter als Token. Ollama verlangt ein Kontextfenster von „64k or higher“ (Standard: 4096), LM Studio mehr als etwa 25k. Es sind Programme auf dem eigenen Rechner; eine Regel zu Automatisierung gibt es nicht. ([Ollama](https://docs.ollama.com/integrations/claude-code), [Ollama FAQ](https://docs.ollama.com/faq), [LM Studio](https://lmstudio.ai/docs/integrations/claude-code))
- **Moonshot (Kimi Code):** Das Abo ist „for interactive use only“; Skripte und Stapelläufe nennt die Richtlinie ausdrücklich als nicht gedeckt. **Deshalb kein Adapter**, weder für den Anthropic-Endpunkt des Abos noch für das eigene CLI. Technisch liefe es: `kimi -p` arbeitet laut Dokumentation ohne Rückfragen und gibt `stream-json` aus. Kimi bleibt ein API-Modell (ADR 0033). ([Richtlinie](https://www.kimi.com/code/docs/en/kimi-code/community-guidelines.html))
- **Google (Gemini CLI):** unverändert, der Satz steht noch dort. Kein Adapter. ([Bedingungen](https://github.com/google-gemini/gemini-cli/blob/main/docs/resources/tos-privacy.md))

Die Regel bleibt: **Ein Abo arbeitet nur für seinen Inhaber, auf dessen eigenen Rechnern.** Z.ai lizenziert den Plan an eine Person und verbietet geteilte Konten; ein Mandant meldet sein eigenes Abo auf seinem eigenen Rechner an.

### Verworfen

- **Plan als Variante einer ID** (`claude` plus Profil): siehe 1.
- **Lokale Modelle über Codex `--oss`:** Die Schalter sind dokumentiert, aber der eingebaute Anbieter zeigt auf `localhost`, und das ist im Container nicht der Rechner. Die Adresse lässt sich nur über Variablen ändern, die im Quelltext als experimentell stehen und in der Dokumentation fehlen. Claude Code hat dafür eine dokumentierte Variable, und sein Leser ist der einzige, der schon mit echter Anmeldung lief.
- **Lokale Modelle als stiller Standard** (etwa kleine Tickets zuerst lokal): erst, wenn gemessen ist, wie oft ein lokales Modell ein Ticket grün abgibt.
- **OpenCode als Adapter:** `opencode run` ist dokumentiert, das Format von `--format json` nicht, und der Schalter gegen Rückfragen ist versteckt. Es vermittelt außerdem nur Anmeldungen, die hier direkt angebunden sind. ([CLI](https://opencode.ai/docs/cli/commands/))
- **DeepSeek und MiniMax über Claude Code:** Beide bieten den Endpunkt. DeepSeek rechnet je Token über einen API-Schlüssel ab und gehört damit zu den API-Modellen; die Bedingungen von MiniMax' Plan sind nicht gelesen.
- **Den Container eines lokalen Plans direkt zum Rechner lassen** (`host.docker.internal`, so die erste Fassung dieses Nachtrags): Das hätte das Netz je Container für genau diese Läufe aufgehoben, und der ganze Modellserver samt Laden und Löschen wäre für Code aus dem Repository offen gewesen.
- **Ein Netz ganz ohne Internet für lokale Läufe:** Die Abhängigkeiten eines Repositories kommen aus den Registries. „Strengster Ort“ heißt: Kein Modellanbieter sieht den Code, und der Container erreicht keinen Host eines Anbieters. Eine Registry bleibt ein Weg nach außen (ADR 0042, „Was bleibt“).

### Belegt und nicht belegt

Belegt am 01.12.2026, Docker Engine 28.3.2 unter Windows, Image `ugur-coder:claude-2.1.332`, im Netz je Container:

- `tests/node-coder-plans.test.ts`, `tests/node-coders.test.ts`, `tests/node-egress.test.ts`: Listen auf Node, Plattform, Office und Portal gleich; strenges Projekt nie an Z.ai; lokales Modell nur mit Wahl und nur mit Server; getrennte Anmeldungen; Schwärzung nach Wert; früher Abbruch; der Proxy reicht nur Modellaufrufe weiter.
- **Claude Code im Container:** `claude --version` (2.1.332) und die Schalter des Befehls in `claude --help`.
- **Z.ai, abgelehnter Aufruf** auf dem Weg von `node coder test`, mit erfundenem Schlüssel: Z.ai antwortet mit HTTP 401, Claude Code meldet `authentication_failed`, der Lauf endet nach 6 Sekunden als „Anmeldung ungültig“. Der Endpunkt, der Weg des Schlüssels durch den Proxy und die Erkennung stimmen also. Dasselbe in `tests/node-egress.docker.test.ts` („the CLIs through the proxy“, vier von vier).
- **Lokal, mit echten Containern** (`tests/node-egress.docker.test.ts`, 16 von 16): Der Container eines lokalen Plans bekommt auf `POST /v1/messages` die Antwort eines Servers, der nur auf `127.0.0.1` hört; `/api/tags`, `/api/pull`, `/api/delete` und `/` lehnt der Proxy ab; den Rechner selbst erreicht der Container nicht.
- **Lokal, Claude Code selbst:** Ein Protokollserver auf `127.0.0.1:11434` sah auf dem Weg von `node coder test` `POST /v1/messages` mit `Authorization: Bearer ollama`, ohne `x-api-key`, mit dem gewählten Modellnamen. Auf seine Ablehnung endete der Lauf nach 4 Sekunden mit „There's an issue with the selected model“. Ohne Server meldet der Node vor dem Start „Ollama antwortet auf diesem Rechner nicht“; ohne diese Prüfung brauchte Claude Code vier Minuten bis zu „Connection refused“. Beide Texte erkennt der Adapter als „Plan ruht“.

**Nicht belegt**, jeweils mit dem Befehl des Owners:

| Plan | Was fehlt | Befehl |
| --- | --- | --- |
| Z.ai GLM | Ein Lauf mit echtem Schlüssel: ob der Plan `glm-5.3-flash[1m]` und `glm-5.4[1m]` bedient, wie ein leeres Kontingent bei Claude Code ankommt, ob Z.ai unbeaufsichtigte Läufe hinnimmt | `pnpm ugur node coder login zai`, danach `pnpm ugur node coder test zai` |
| Ollama (lokal) | Jede echte Antwort: Auf diesem Rechner läuft kein Ollama. Offen ist, ob Ollama die Felder annimmt, die Claude Code 2.1.332 mitschickt (`thinking`, `context_management`, Beta-Kopfzeilen), und ob ein Modell ein Ticket schafft | Ollama starten, Modell laden, `OLLAMA_CONTEXT_LENGTH=64000`; dann `pnpm ugur node coder login ollama` |
| LM Studio (lokal) | dasselbe, dazu der Weg mit eingeschalteter Anmeldung am Server (nicht gebaut) | Server starten, Modell laden; dann `pnpm ugur node coder login lmstudio` |
| Linux | der Weg des Proxys über `host-gateway` zu einem Server, der auf der Docker-Brücke hört | wie oben, auf einem Linux-Rechner |

Lehnt ein lokaler Server die Zusatzfelder ab, ist `CLAUDE_CODE_DISABLE_EXPERIMENTAL_BETAS=1` Anthropics dokumentierter Schalter dafür; er ist nicht gesetzt, weil ihn keine der beiden Anleitungen verlangt.

Weiter offen aus der ersten Fassung: je ein Lauf mit echter Codex- und Copilot-Anmeldung, und ein echtes Ticket auf einem Rechner.

## Verworfen

- **Desktop-Anmeldung in den Container einhängen** (`~/.claude`, `~/.codex`): gibt dem Container Verlauf, Einstellungen und Plugins, und zwei Nutzer einer Codex-Anmeldung melden sich gegenseitig ab.
- **CLI direkt auf dem Rechner starten:** ohne Container läge die ganze Maschine offen, denn die CLIs laufen hier ohne Rückfragen.
- **Neue Pakete `agent-core`, `model-routing`, `provider-*`, `runtime-*`** (Vorschlag aus einer externen Ausarbeitung): Diese Trennung gibt es schon als Ports in `apps/api` und Adapter in der CLI. Acht Pakete ohne zweiten Nutzer brächten nur Umbau.
- **Anthropic Cloud Sessions als Ausführungsort:** kein dokumentierter Weg, ihr Ergebnis unter unsere Freigaben und Prüfungen zu stellen.

## Verifikation

- `tests/node-coders.test.ts`, `tests/node-implement.test.ts`.
- Am 01.12.2026 mit echten Containern und erfundener Anmeldung geprüft: Änderungen, Löschung, Umlaute im Pfad, Erneuerung und Rücknahme der Anmeldung, untergeschobene Git-Konfiguration, Link, Anmeldung im Ergebnis, leeres Kontingent. Codex 0.172.0 erreicht die API und meldet die erfundene Anmeldung als ungültig.
- **Offen:** je ein Lauf mit echter Codex- und Copilot-Anmeldung. Die Namen der Codex-Ereignisse für Dateiänderungen und MCP sowie die Texte für ein leeres Kontingent sind nicht live gesehen.
