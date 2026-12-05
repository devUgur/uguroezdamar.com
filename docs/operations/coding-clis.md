# Coding-CLIs und Abos auf einem Rechner

Ein gekoppelter Rechner setzt Tickets mit Claude Code, Codex oder GitHub Copilot um, jeweils über dein Abo. Warum das so gebaut ist: [ADR 0052](../architecture/decisions/0052-coding-clis-behind-one-contract.md).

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
pnpm ugur node coder login --stage dev          # geführt: fragt, welches Abo
pnpm ugur node coder list --stage dev           # was dieser Rechner hat und was für den Node angemeldet ist
pnpm ugur node coder login claude --stage dev   # direkt ein bestimmtes
pnpm ugur node coder test codex --stage dev     # eine Frage im Container mit der gespeicherten Anmeldung
pnpm ugur node coder test claude --record --stage dev   # dazu Art und Felder dessen, was das CLI meldet (ohne Text)
pnpm ugur node coder logout codex --stage dev   # löscht sie hier; beim Anbieter zusätzlich widerrufen
pnpm ugur node coder name claude --stage dev    # dem Konto einen Namen geben, ohne neue Anmeldung
pnpm ugur node coder login claude --api-key --stage dev   # statt des Abos ein API-Schlüssel (je Token berechnet)
```

| CLI | Abo | So läuft die Anmeldung |
| --- | --- | --- |
| Claude Code | Claude Pro, Max, Team oder Enterprise | Der Befehl startet `claude setup-token` (ist Claude Code nicht installiert, dieselbe Version über `npx`). Im Browser bestätigen, den angezeigten Token kopieren, Enter. Der Token gilt ein Jahr und ist von deiner Desktop-Anmeldung getrennt. Der laufende Agent kann dabei weiterlaufen |
| Codex | ChatGPT Plus oder Pro | Codex zeigt im Terminal eine Adresse und einen Code. Den Agenten vorher beenden: Codex erneuert seine Anmeldung selbst, und das darf nur einer zur Zeit |
| GitHub Copilot | Copilot | Feingranularer Token ohne Repositories, einzige Berechtigung „Copilot Requests“; kopieren, Enter |

### Ein Abo für alle Rechner, oder je Rechner ein eigenes

Beides ist derselbe Vorgang ([ADR 0057](../architecture/decisions/0057-accounts-models-and-activity.md)): Jeder Rechner meldet sich einmal an, und die Anmeldung fragt am Ende nach einem Namen für das Konto.

- **Dasselbe Abo auf zwei Rechnern:** auf beiden mit demselben Konto anmelden und denselben Namen vergeben (z. B. „Max privat“). Beide teilen sich das Kontingent; das Office zählt sie unter *Aktivität* als ein Konto.
- **Zwei Abos:** je Rechner mit dem jeweiligen Konto anmelden und zwei Namen vergeben. Jedes Abo hat sein eigenes Kontingent.
- **Außerhalb eines Abos:** `login claude --api-key` speichert einen Anthropic-Schlüssel nur für diesen Rechner. Er ersetzt dort die Abo-Anmeldung von Claude Code; die Läufe stehen mit Dollarbetrag im Verbrauch. Zurück zum Abo: `login claude`.
- Anmeldungen von früher heißen „Abo“. `node coder name <cli>` benennt sie; der laufende Agent meldet den Namen innerhalb einer halben Minute.

- Docker Engine 28 oder neuer ist nötig: Jeder Lauf bekommt ein eigenes Netz und erreicht nur die Hosts seines CLI (`hosts` im Adapter) und die Paketregistries ([ADR 0042](../architecture/decisions/0042-hybrid-execution-nodes.md), Nachtrag „Netz der Container“). Meldet der Node „Vom Netz des Containers abgelehnt“, fehlt ein Host oder etwas wollte woandershin.
- Das CLI selbst muss auf dem Rechner nicht installiert sein; der Node bringt es in einem eigenen Container mit.
- Jede Anmeldung liegt verschlüsselt unter `~/.ugur/nodes/<id>.<cli>.json`. Deine Desktop-Anmeldungen bleiben unberührt.
- Nie eine Anmeldedatei von einem Rechner auf einen anderen kopieren: Beide würden sich gegenseitig abmelden. Auf jedem Rechner einmal `login`.
- Ein Abo arbeitet nur für seinen Inhaber, auf dessen eigenen Rechnern (ADR 0052, „Was die Anbieter erlauben“). Im Container liegt nie ein `ANTHROPIC_API_KEY` neben dem Abo: Er hätte Vorrang.

## Welches Modell ein Ticket bekommt

Die Plattform stuft das Ticket in eine Klasse ein. Welches Modell eine Klasse bekommt, steht im Office unter *Einstellungen → Modelle → Coding-CLIs auf deinen Rechnern* und ist je CLI einstellbar; die Tabelle zeigt die eingebaute Zuordnung.

| Klasse | Wann | Claude Code | Codex |
| --- | --- | --- | --- |
| klein | Ticket als mechanisch oder einfach eingestuft (Tippfehler, Umbenennen, Doku) | Haiku | wenig Nachdenken |
| Standard | alles andere, auch gewöhnliche Umsetzung und Fehlersuche | Sonnet | mittleres Nachdenken |
| groß | als kritisch eingestuft (Sicherheit, Architektur, Produktion, Datenschutz) | Opus | viel Nachdenken |

- Schickt die QA ein Ticket zurück, läuft die nächste Runde eine Klasse höher.
- Eingebaut bekommt Claude Code Aliasse (`haiku`, `sonnet`, `opus`): das neueste Modell der Familie, das dein Abo anbietet (im Dezember 2026 Sonnet 5.5). Wählbar sind auch feste Versionen. Die Wahl gilt ab dem nächsten Auftrag, ohne Neustart des Agenten; ein Agent von vor ADR 0057 nimmt weiter die eingebaute Zuordnung, bis er neu gestartet ist.
- Welches Modell tatsächlich lief, über welches Konto und mit wie vielen Tokens, steht unter *Einstellungen → Aktivität* an jedem Lauf und im Verlauf des Tickets an jedem Schritt.
- Die Einstufung eines Tickets lässt sich am Ticket überschreiben (`modelTier` T0 bis T4, ADR 0043).
- Claude Code meldet bei jedem Lauf den Stand seines Abos mit. Die Plattform zeigt ihn unter *Einstellungen → Aktivität* als „vom Abo gemeldet“, mit deinem eigenen Chat darin, und hält Planung und Hintergrundarbeit an, sobald das Abo warnt ([ADR 0061](../architecture/decisions/0061-one-router-for-subscription-and-api.md)). Ohne diese Meldung bleibt es bei der Schätzung.
- Ist das Kontingent eines CLI aufgebraucht oder seine Anmeldung abgelaufen, setzt es auf diesem Rechner 30 Minuten aus; das Ticket läuft mit einem anderen CLI, auf einem anderen Rechner oder in der Cloud weiter.

## Mehrere Rechner

- Ein Computer ist ein Arbeitsplatz und setzt ein Ticket zur Zeit um. Zwei Rechner arbeiten gleichzeitig an zwei Tickets.
- Wo ein Projekt umgesetzt wird (Rechner zuerst, nur Rechner, nur Cloud) und mit welchem CLI, steht im Office am Projekt unter „Umsetzung“ (ADR 0055). Ein Ticket kann einem bestimmten Rechner gehören.
- Je Projekt läuft standardmäßig ein Ticket zur Zeit. Sollen zwei Rechner am selben Projekt arbeiten: Einstellungen → Verbrauch, bei den Limits des Projekts „Tickets gleichzeitig“ auf 2.
- Die Rechner arbeiten ab Autonomie „Ausgewogen“ (ADR 0054, Nachtrag 2); darunter läuft die Umsetzung in der Cloud.

## Eine Version anheben

`version` im Adapter (`tooling/cli/src/coders/`) ändern, dann `pnpm ugur node coder test <cli>`.
