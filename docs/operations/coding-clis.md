# Coding-CLIs und Abos auf einem Rechner

Ein gekoppelter Rechner setzt Tickets mit Claude Code, Codex oder GitHub Copilot um, jeweils über dein Abo. Claude Code arbeitet außerdem mit Z.ais GLM Coding Plan und mit einem Modell auf dem Rechner selbst (Ollama, LM Studio). Warum das so gebaut ist: [ADR 0052](../architecture/decisions/0052-coding-clis-behind-one-contract.md), für die weiteren Pläne der Nachtrag 3.

## Ein Rechner wird Arbeitsplatz

Ein Befehl, am ersten Tag und an jedem danach:

```bash
pnpm ugur node up        # dev; für Produktion --stage prod
pnpm ugur node status    # nur ansehen: Docker, Kopplung, Abos, Verbindung
```

`node up` geht diese Schritte durch und überspringt, was schon stimmt:

| Schritt | Was passiert |
| --- | --- |
| 1. Docker | läuft es nicht, wird Docker Desktop gestartet. Jedes Ticket läuft in einem Container |
| 2. Arbeitsplatz | Die Plattform wird gefragt, ob die Kopplung dieses Rechners noch gilt. Gibt es keine, oder wurde der Arbeitsplatz im Office entfernt: Passphrase festlegen, der Browser öffnet sich, Code vergleichen und freigeben |
| 3. Abo | Ist kein Coding-CLI angemeldet, fragt der Befehl, welches Abo. Die Anmeldung läuft im Browser, wird im Container geprüft und verschlüsselt gespeichert |
| 4. Verbindung | Der Rechner bleibt verbunden, bis du mit Ctrl+C beendest |

- Nach einem Neustart fragt derselbe Befehl nur die Passphrase.
- Einen im Office entfernten Arbeitsplatz koppelt er neu und löscht die alten Dateien. Nimmst du dieselbe Passphrase wie vorher, bleiben die Anmeldungen der CLIs erhalten.
- Läuft der Agent schon in einem anderen Terminal, sagt er das und endet.
- `pnpm ugur setup` (Werkzeuge und Anmeldungen zum Entwickeln) bietet am Ende `node up` an; `pnpm ugur doctor` zeigt beides. `node join` und `node start` sind ältere Namen von `node up`.

Der Agent sagt beim Start, ob der Rechner arbeitsbereit ist und was fehlt. Eine neue Anmeldung oder ein gestartetes Docker meldet er von selbst innerhalb einer Minute; das Office zeigt den Platz dann als arbeitsbereit. Antwortet Docker auf einem ausgelasteten Rechner zu langsam, gilt der letzte bekannte Stand; erst nach drei Fragen ohne Antwort (je 15 Sekunden) meldet der Agent, dass Docker nicht läuft.

Ein `git pull` ändert den laufenden Agenten nicht. Er und `node coder login` sagen, wenn der Checkout neuer ist als der Agent: im Terminal des Agenten Ctrl+C, dann `pnpm ugur node up`.

## Anmelden

```bash
pnpm ugur node coder login --stage dev          # geführt: fragt, welches Abo oder lokale Modell
pnpm ugur node coder list --stage dev           # was dieser Rechner hat und was für den Node angemeldet ist
pnpm ugur node coder login claude --stage dev   # direkt ein bestimmtes: claude, codex, copilot, zai, ollama, lmstudio
pnpm ugur node coder test codex --stage dev     # eine Frage im Container mit der gespeicherten Anmeldung
pnpm ugur node coder test claude --record --stage dev   # dazu Art und Felder dessen, was das CLI meldet (ohne Text)
pnpm ugur node coder logout codex --stage dev   # löscht sie hier; beim Anbieter zusätzlich widerrufen
pnpm ugur node coder name claude --stage dev    # dem Konto einen Namen geben, ohne neue Anmeldung
pnpm ugur node coder login claude --api-key --stage dev   # statt des Abos ein API-Schlüssel (je Token berechnet)
```

| Plan | Abo | So läuft die Anmeldung |
| --- | --- | --- |
| Claude Code | Claude Pro, Max, Team oder Enterprise | Der Befehl startet `claude setup-token` (ist Claude Code nicht installiert, dieselbe Version über `npx`). Im Browser bestätigen, den angezeigten Token kopieren, Enter. Der Token gilt ein Jahr und ist von deiner Desktop-Anmeldung getrennt. Der laufende Agent kann dabei weiterlaufen |
| Codex | ChatGPT Plus oder Pro | Codex zeigt im Terminal eine Adresse und einen Code. Den Agenten vorher beenden: Codex erneuert seine Anmeldung selbst, und das darf nur einer zur Zeit |
| GitHub Copilot | Copilot | Feingranularer Token ohne Repositories, einzige Berechtigung „Copilot Requests“; kopieren, Enter |
| Z.ai GLM (`zai`) | GLM Coding Plan | Der Befehl nennt zuerst, was Z.ais Bedingungen offenlassen, und fragt, ob du fortfährst. Dann im Z.ai-Konto einen API-Schlüssel anlegen, kopieren, Enter. Läuft mit Claude Code |
| Ollama (`ollama`), LM Studio (`lmstudio`) | keines | Der Server muss auf dem Rechner laufen. Der Befehl listet seine Modelle, du wählst eines, es wird im Container geprüft. Läuft mit Claude Code |

### Ein Abo für alle Rechner, oder je Rechner ein eigenes

Beides ist derselbe Vorgang ([ADR 0057](../architecture/decisions/0057-accounts-models-and-activity.md)): Jeder Rechner meldet sich einmal an, und die Anmeldung fragt am Ende nach einem Namen für das Konto.

- **Dasselbe Abo auf zwei Rechnern:** auf beiden mit demselben Konto anmelden und denselben Namen vergeben (z. B. „Max privat“). Beide teilen sich das Kontingent; das Office zählt sie unter *Aktivität* als ein Konto.
- **Zwei Abos:** je Rechner mit dem jeweiligen Konto anmelden und zwei Namen vergeben. Jedes Abo hat sein eigenes Kontingent.
- **Außerhalb eines Abos:** `login claude --api-key` speichert einen Anthropic-Schlüssel nur für diesen Rechner. Er ersetzt dort die Abo-Anmeldung von Claude Code; die Läufe stehen mit Dollarbetrag im Verbrauch. Zurück zum Abo: `login claude`.
- Anmeldungen von früher heißen „Abo“. `node coder name <cli>` benennt sie; der laufende Agent meldet den Namen innerhalb einer halben Minute.

- Docker Engine 28 oder neuer ist nötig: Jeder Lauf bekommt ein eigenes Netz und erreicht nur die Hosts seines CLI (`hosts` im Adapter) und die Paketregistries ([ADR 0042](../architecture/decisions/0042-hybrid-execution-nodes.md), Nachtrag „Netz der Container“). Meldet der Node „Vom Netz des Containers abgelehnt“, fehlt ein Host oder etwas wollte woandershin.
- Das CLI selbst muss auf dem Rechner nicht installiert sein; der Node bringt es in einem eigenen Container mit.
- Im Container gibt es Node, Python 3 und Go; Pakete kommen aus npm, PyPI und dem Go-Proxy (ADR 0042, Nachtrag „Toolchains“). Das Image `ugur-tools` baut der Rechner beim ersten Auftrag einmal (einige Minuten, knapp 900 MB).
- Jede Anmeldung liegt verschlüsselt unter `~/.ugur/nodes/<id>.<cli>.json`. Deine Desktop-Anmeldungen bleiben unberührt.
- Nie eine Anmeldedatei von einem Rechner auf einen anderen kopieren: Beide würden sich gegenseitig abmelden. Auf jedem Rechner einmal `login`.
- Ein Abo arbeitet nur für seinen Inhaber, auf dessen eigenen Rechnern (ADR 0052, „Was die Anbieter erlauben“). Im Container liegt nie ein `ANTHROPIC_API_KEY` neben dem Abo: Er hätte Vorrang.
- Ein Container bekommt genau eine Anmeldung. Der Schlüssel von Z.ai geht nur an Z.ai, der Token deines Claude-Abos nur an Anthropic.
- Lehnt ein Anbieter die Anmeldung ab (HTTP 401), endet der Lauf nach Sekunden; Claude Code würde es sonst minutenlang wiederholen.

## Z.ai GLM

- Der Plan läuft über Claude Code gegen `https://api.z.ai/api/anthropic`. Die Adresse steht fest im Adapter; der Container erreicht außer `api.z.ai` nur die Paketregistries.
- Z.ai erlaubt den Plan nur in unterstützten Werkzeugen; Claude Code gehört dazu. Zu unbeaufsichtigten Läufen sagen die Bedingungen nichts. Im schlimmsten Fall kürzt Z.ai das Kontingent oder sperrt das Konto. Das ist deine Entscheidung; die Anmeldung fragt danach.
- Bei privaten Konten darf Z.ai Inhalte zur Verbesserung seiner Dienste verarbeiten. Ein Projekt mit strenger Datenrichtlinie geht deshalb nie an Z.ai, auch nicht, wenn es Z.ai gewählt hat.
- Bisher nur mit erfundenem Schlüssel geprüft. Nach der ersten Anmeldung: `pnpm ugur node coder test zai`, dann ein kleines Ticket in einem offenen Projekt, das Z.ai gewählt hat.

## Ein Modell auf dem Rechner

Kostet nichts und schickt den Code an niemanden: Der Container erreicht keinen Anbieter, nur die Paketregistries und, über den Proxy seines Laufs, die Modellaufrufe an den Server auf dem Rechner. Die Modellliste, Laden und Löschen bleiben für ihn zu. Bisher mit keinem echten Modell geprüft (ADR 0052, Nachtrag 3, „Nicht belegt“).

| | Ollama | LM Studio |
| --- | --- | --- |
| Version | ab 0.14 | ab 0.4.1 |
| Server | läuft mit der App; Port 11434 | `lms server start --port 1234` |
| Kontextfenster | `OLLAMA_CONTEXT_LENGTH=64000` setzen; der Standard von 4096 reicht nicht | am Modell mindestens 64k einstellen |
| Unter Linux zusätzlich | `OLLAMA_HOST=0.0.0.0:11434` | `lms server start --bind 0.0.0.0` |

- Das Modell muss Werkzeuge aufrufen können. Du wählst genau eines; es gilt für kleine wie für kritische Tickets. Unter *Einstellungen → Modelle* gibt es dafür nichts einzustellen, und wo sonst der Name eines Kontos steht, steht der des Modells.
- Der Rechner bietet den Plan nur an, solange der Server antwortet. Stoppst du ihn, sagt der Agent das innerhalb einer halben Minute, und das Office zeigt den Plan nicht mehr.
- Ein Projekt bekommt ein lokales Modell nur, wenn du es am Projekt wählst (Office → Projekt → „Umsetzung“). Das geht auch bei strenger Datenrichtlinie. Von selbst nimmt die Plattform es nie: Ob ein lokales Modell ein Ticket schafft, ist nicht gemessen.
- Fehlt beim Start eines Tickets der Server oder das Modell, ruht der Plan 30 Minuten, und das Ticket wartet oder geht in die Cloud, je nach Ort der Umsetzung. An einen anderen Anbieter geht es nicht.
- Unter Windows und macOS (Docker Desktop) reicht ein Server, der nur auf diesem Rechner hört. Unter Linux muss er für Docker erreichbar sein und ist es dann auch für dein lokales Netz.
- Ein lokales Modell ist langsam: Die Zeitgrenze eines Tickets bleibt 25 Minuten.

## Plattform-Modelle

Ist kein Abo des Rechners frei, arbeitet er mit den Modellen der Plattform weiter ([Dauerbetrieb](../product/dauerbetrieb-plan.md), D2). Nichts anzumelden: Jeder Agent ab dem 07.12.2026 bietet sie an, solange Docker läuft.

- Claude Code im Container spricht mit `POST /api/nodes/jobs/<id>/model/v1/messages` der Agenten-API statt mit Anthropic. Zugang ist das Einmal-Token des Jobs; der Container erreicht außer den Paketregistries nur den Host der Plattform. Die Plattform muss unter HTTPS laufen.
- Das Modell wählt der Router wie in der Cloud: Rolle, Stufe des Tickets, Mindestqualität, bei strenger Datenrichtlinie nur Anbieter ohne Training. Jeder Aufruf steht im Verbrauchsbuch.
- Abos gehen vor. Die Plattform-Modelle haben kein Kontingent und keine Reserve; reicht kein erreichbares Modell für die Rolle, wartet das Ticket oder geht in die Cloud.
- Sind alle Modelle ausgelastet, zählt der Lauf wie ein erreichtes Limit.

## Was es nicht gibt

| CLI | Warum |
| --- | --- |
| Kimi Code | Moonshot erlaubt das Abo nur interaktiv. Kimi läuft über einen API-Schlüssel als Modell |
| Gemini CLI | Google untersagt fremder Software die Dienste hinter der Anmeldung |
| OpenCode | Das Format seiner Ausgabe ist nicht dokumentiert |

## Welches Modell ein Ticket bekommt

Die Plattform stuft das Ticket in eine Klasse ein. Welches Modell eine Klasse bekommt, steht im Office unter *Einstellungen → Modelle → Coding-CLIs auf deinen Rechnern* und ist je CLI einstellbar; die Tabelle zeigt die eingebaute Zuordnung.

| Klasse | Wann | Claude Code | Codex | Z.ai GLM | Ollama, LM Studio |
| --- | --- | --- | --- | --- | --- |
| klein | Ticket als mechanisch oder einfach eingestuft (Tippfehler, Umbenennen, Doku) | Haiku | wenig Nachdenken | GLM-5.3-Flash | das gewählte Modell |
| Standard | alles andere, auch gewöhnliche Umsetzung und Fehlersuche | Sonnet | mittleres Nachdenken | GLM-5.4 | das gewählte Modell |
| groß | als kritisch eingestuft (Sicherheit, Architektur, Produktion, Datenschutz) | Opus | viel Nachdenken | GLM-5.4 | das gewählte Modell |

GitHub Copilot nimmt immer das Standardmodell des Abos.

- Schickt die QA ein Ticket zurück, läuft die nächste Runde eine Klasse höher.
- Eingebaut bekommt Claude Code Aliasse (`haiku`, `sonnet`, `opus`): das neueste Modell der Familie, das dein Abo anbietet (im Dezember 2026 Sonnet 5.5). Wählbar sind auch feste Versionen. Die Wahl gilt ab dem nächsten Auftrag, ohne Neustart des Agenten; ein Agent von vor ADR 0057 nimmt weiter die eingebaute Zuordnung, bis er neu gestartet ist.
- Welches Modell tatsächlich lief, über welches Konto und mit wie vielen Tokens, steht unter *Einstellungen → Aktivität* an jedem Lauf und im Verlauf des Tickets an jedem Schritt.
- Die Einstufung eines Tickets lässt sich am Ticket überschreiben (`modelTier` T0 bis T4, ADR 0043).
- Claude Code meldet bei jedem Lauf den Stand seines Abos mit. Die Plattform zeigt ihn unter *Einstellungen → Aktivität* als „vom Abo gemeldet“, mit deinem eigenen Chat darin, und hält Planung und Hintergrundarbeit an, sobald das Abo warnt ([ADR 0061](../architecture/decisions/0061-one-router-for-subscription-and-api.md)). Ohne diese Meldung bleibt es bei der Schätzung.
- Ist das Kontingent eines CLI aufgebraucht oder seine Anmeldung abgelaufen, setzt es auf diesem Rechner 30 Minuten aus; das Ticket läuft mit einem anderen CLI, auf einem anderen Rechner oder in der Cloud weiter.
- Ohne Wahl am Projekt gilt: strenge Datenrichtlinie → Claude Code; offene → das erste angemeldete Abo mit Kontingent (Claude Code, Codex, GitHub Copilot, Z.ai GLM).

## Mehrere Rechner

- Ein Computer ist ein Arbeitsplatz und setzt ein Ticket zur Zeit um. Zwei Rechner arbeiten gleichzeitig an zwei Tickets.
- Wo ein Projekt umgesetzt wird (Rechner zuerst, nur Rechner, nur Cloud) und mit welchem CLI, steht im Office am Projekt unter „Umsetzung“ (ADR 0055). Ein Ticket kann einem bestimmten Rechner gehören.
- Je Projekt läuft standardmäßig ein Ticket zur Zeit. Sollen zwei Rechner am selben Projekt arbeiten: Einstellungen → Verbrauch, bei den Limits des Projekts „Tickets gleichzeitig“ auf 2.
- Die Rechner arbeiten ab Autonomie „Ausgewogen“ (ADR 0054, Nachtrag 2); darunter läuft die Umsetzung in der Cloud.

## Eine Version anheben

`version` im Adapter (`tooling/cli/src/coders/`) ändern, dann `pnpm ugur node coder test <cli>`. Die Pläne von Claude Code (`claude`, `zai`, `ollama`, `lmstudio`) teilen sich Version und Image.
