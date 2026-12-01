# Coding-CLIs und Abos auf einem Rechner

Ein gekoppelter Rechner setzt Tickets mit Claude Code, Codex oder GitHub Copilot um, jeweils über dein Abo. Warum das so gebaut ist: [ADR 0052](../architecture/decisions/0052-coding-clis-behind-one-contract.md).

```bash
pnpm ugur node coder list                       # was dieser Rechner hat und was für den Node angemeldet ist
pnpm ugur node coder login claude --stage dev   # vorher in einem zweiten Terminal: claude setup-token
pnpm ugur node coder login codex --stage dev    # Adresse und Code erscheinen im Terminal; Node vorher beenden
pnpm ugur node coder login copilot --stage dev  # Token mit der einzigen Berechtigung „Copilot Requests“
pnpm ugur node coder test codex --stage dev     # eine Frage im Container mit der gespeicherten Anmeldung
pnpm ugur node coder logout codex --stage dev   # löscht sie hier; beim Anbieter zusätzlich widerrufen
```

- Docker muss laufen, Engine 28 oder neuer. Das CLI selbst muss auf dem Rechner nicht installiert sein.
- Jede Anmeldung liegt verschlüsselt unter `~/.ugur/nodes/<id>.<cli>.json`. Deine Desktop-Anmeldungen bleiben unberührt.
- Welches CLI ein Projekt nutzt, steht im Portal auf der Projektseite unter „Umsetzung auf deinen Rechnern“.
- Nie eine `auth.json` von einem Rechner auf einen anderen kopieren: Beide würden sich gegenseitig abmelden. Auf jedem Rechner einmal `login`.
- Der Container erreicht nur die Hosts seines CLI (`hosts` im Adapter) und die Paketregistries. Meldet der Node „Vom Netz des Containers abgelehnt“, fehlt ein Host oder etwas wollte woandershin.
- Eine Version anheben: `version` im Adapter (`tooling/cli/src/coders/`) ändern, dann `node coder test`.
