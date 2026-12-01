# Coding-CLIs und Abos auf einem Rechner

Ein gekoppelter Rechner setzt Tickets mit Claude Code, Codex oder GitHub Copilot um, jeweils über dein Abo. Warum das so gebaut ist: [ADR 0052](../architecture/decisions/0052-coding-clis-behind-one-contract.md).

## Ein Rechner wird Arbeitsplatz

Drei Dinge, in dieser Reihenfolge. `pnpm ugur setup` und `pnpm ugur node join` führen durch alle drei; `pnpm ugur doctor` zeigt, welches fehlt.

| Schritt | Befehl | Was passiert |
| --- | --- | --- |
| 1. Docker läuft | Docker Desktop starten | Jedes Ticket läuft in einem Container; ohne Docker nimmt der Rechner keines |
| 2. Koppeln | `pnpm ugur node join --stage dev` | Der Browser öffnet sich, du bestätigst den Code und legst eine Passphrase für den Schlüssel des Rechners fest |
| 3. Abo anmelden | fragt derselbe Befehl direkt danach; später `pnpm ugur node coder login --stage dev` | Du wählst das Abo, meldest dich im Browser an, die Anmeldung wird im Container geprüft und verschlüsselt gespeichert |

Danach bleibt der Rechner verbunden, bis du mit Ctrl+C beendest. Nach einem Neustart: Docker starten, dann `pnpm ugur node start --stage dev` (fragt die Passphrase). Der Agent sagt beim Start, ob der Rechner arbeitsbereit ist und was fehlt. Eine neue Anmeldung oder ein gestartetes Docker meldet er von selbst innerhalb einer Minute; das Office zeigt den Platz dann als arbeitsbereit. Antwortet Docker auf einem ausgelasteten Rechner zu langsam, gilt der letzte bekannte Stand; erst nach drei Fragen ohne Antwort (je 15 Sekunden) meldet der Agent, dass Docker nicht läuft.

Ein `git pull` ändert den laufenden Agenten nicht. Er und `node coder login` sagen, wenn der Checkout neuer ist als der Agent: im Terminal des Agenten Ctrl+C, dann `pnpm ugur node start --stage dev`.

## Anmelden

```bash
pnpm ugur node coder login --stage dev          # geführt: fragt, welches Abo
pnpm ugur node coder list --stage dev           # was dieser Rechner hat und was für den Node angemeldet ist
pnpm ugur node coder login claude --stage dev   # direkt ein bestimmtes
pnpm ugur node coder test codex --stage dev     # eine Frage im Container mit der gespeicherten Anmeldung
pnpm ugur node coder logout codex --stage dev   # löscht sie hier; beim Anbieter zusätzlich widerrufen
```

| CLI | Abo | So läuft die Anmeldung |
| --- | --- | --- |
| Claude Code | Claude Pro, Max, Team oder Enterprise | Der Befehl startet `claude setup-token` (ist Claude Code nicht installiert, dieselbe Version über `npx`). Im Browser bestätigen, den angezeigten Token kopieren, Enter. Der Token gilt ein Jahr und ist von deiner Desktop-Anmeldung getrennt. Der laufende Agent kann dabei weiterlaufen |
| Codex | ChatGPT Plus oder Pro | Codex zeigt im Terminal eine Adresse und einen Code. Den Agenten vorher beenden: Codex erneuert seine Anmeldung selbst, und das darf nur einer zur Zeit |
| GitHub Copilot | Copilot | Feingranularer Token ohne Repositories, einzige Berechtigung „Copilot Requests“; kopieren, Enter |

- Das CLI selbst muss auf dem Rechner nicht installiert sein; der Node bringt es in einem eigenen Container mit.
- Jede Anmeldung liegt verschlüsselt unter `~/.ugur/nodes/<id>.<cli>.json`. Deine Desktop-Anmeldungen bleiben unberührt.
- Nie eine Anmeldedatei von einem Rechner auf einen anderen kopieren: Beide würden sich gegenseitig abmelden. Auf jedem Rechner einmal `login`.
- Ein Abo arbeitet nur für seinen Inhaber, auf dessen eigenen Rechnern (ADR 0052, „Was die Anbieter erlauben“). Im Container liegt nie ein `ANTHROPIC_API_KEY`: Er hätte Vorrang vor dem Abo.

## Welches Modell ein Ticket bekommt

Die Plattform nennt nur eine Klasse, das CLI übersetzt sie in seine Modelle (`tooling/cli/src/coders/`).

| Klasse | Wann | Claude Code | Codex |
| --- | --- | --- | --- |
| klein | Ticket als mechanisch oder einfach eingestuft (Tippfehler, Umbenennen, Doku) | Haiku | wenig Nachdenken |
| Standard | alles andere, auch gewöhnliche Umsetzung und Fehlersuche | Sonnet | mittleres Nachdenken |
| groß | als kritisch eingestuft (Sicherheit, Architektur, Produktion, Datenschutz) | Opus | viel Nachdenken |

- Schickt die QA ein Ticket zurück, läuft die nächste Runde eine Klasse höher.
- Claude Code bekommt Aliasse (`haiku`, `sonnet`, `opus`), keine Versionen: Es nimmt das neueste Modell der Familie, das dein Abo anbietet (im Dezember 2026 Sonnet 5.5). Welches Modell tatsächlich lief, steht im Verlauf des Tickets an jedem Schritt.
- Die Einstufung eines Tickets lässt sich am Ticket überschreiben (`modelTier` T0 bis T4, ADR 0043).
- Ist das Kontingent eines CLI aufgebraucht oder seine Anmeldung abgelaufen, setzt es auf diesem Rechner 30 Minuten aus; das Ticket läuft mit einem anderen CLI, auf einem anderen Rechner oder in der Cloud weiter.

## Mehrere Rechner

- Ein Computer ist ein Arbeitsplatz und setzt ein Ticket zur Zeit um. Zwei Rechner arbeiten gleichzeitig an zwei Tickets.
- Wo ein Projekt umgesetzt wird (Rechner zuerst, nur Rechner, nur Cloud) und mit welchem CLI, steht im Office am Projekt unter „Umsetzung“ (ADR 0055). Ein Ticket kann einem bestimmten Rechner gehören.
- Je Projekt läuft standardmäßig ein Ticket zur Zeit. Sollen zwei Rechner am selben Projekt arbeiten: Einstellungen → Verbrauch, bei den Limits des Projekts „Tickets gleichzeitig“ auf 2.
- Die Rechner arbeiten ab Autonomie „Ausgewogen“ (ADR 0054, Nachtrag 2); darunter läuft die Umsetzung in der Cloud.

## Eine Version anheben

`version` im Adapter (`tooling/cli/src/coders/`) ändern, dann `pnpm ugur node coder test <cli>`.
