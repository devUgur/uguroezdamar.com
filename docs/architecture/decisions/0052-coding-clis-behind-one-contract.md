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

## Verworfen

- **Desktop-Anmeldung in den Container einhängen** (`~/.claude`, `~/.codex`): gibt dem Container Verlauf, Einstellungen und Plugins, und zwei Nutzer einer Codex-Anmeldung melden sich gegenseitig ab.
- **CLI direkt auf dem Rechner starten:** ohne Container läge die ganze Maschine offen, denn die CLIs laufen hier ohne Rückfragen.
- **Neue Pakete `agent-core`, `model-routing`, `provider-*`, `runtime-*`** (Vorschlag aus einer externen Ausarbeitung): Diese Trennung gibt es schon als Ports in `apps/api` und Adapter in der CLI. Acht Pakete ohne zweiten Nutzer brächten nur Umbau.
- **Anthropic Cloud Sessions als Ausführungsort:** kein dokumentierter Weg, ihr Ergebnis unter unsere Freigaben und Prüfungen zu stellen.

## Verifikation

- `tests/node-coders.test.ts`, `tests/node-implement.test.ts`.
- Am 01.12.2026 mit echten Containern und erfundener Anmeldung geprüft: Änderungen, Löschung, Umlaute im Pfad, Erneuerung und Rücknahme der Anmeldung, untergeschobene Git-Konfiguration, Link, Anmeldung im Ergebnis, leeres Kontingent. Codex 0.172.0 erreicht die API und meldet die erfundene Anmeldung als ungültig.
- **Offen:** je ein Lauf mit echter Codex- und Copilot-Anmeldung. Die Namen der Codex-Ereignisse für Dateiänderungen und MCP sowie die Texte für ein leeres Kontingent sind nicht live gesehen.
