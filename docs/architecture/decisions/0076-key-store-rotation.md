# ADR 0076: Der Schlüssel der Plattform lässt sich wechseln

- **Status:** gebaut am 14.12.2026 (API, CLI, Tests); seit 14.12.2026 auf Dev ausgeliefert, Produktion folgt mit dem Release, noch kein Wechsel durchgeführt
- **Datum:** 14.12.2026
- **Beteiligte:** Projektverantwortlicher
- **Ergänzt:** [ADR 0033](0033-model-providers-and-tenant-keys.md) (verschlüsselte Schlüssel je Mandant), [ADR 0065](0065-project-variables-vault.md) (Tresor; dort offen: „der Befehl zum Neuverschlüsseln fehlt“), [ADR 0075](0075-vault-backups.md) (Sicherung)
- **Umsetzung:** Baustein B2 in [ViralSync in den Tresor der Plattform](../../product/viralsync-vault-plan.md), Abschnitt 9

## Anlass

`PROVIDER_KEYS_SECRET` versiegelt alles, was die Plattform an Zugängen ablegt. Er ließ sich nicht wechseln: Ein neuer Wert machte jeden abgelegten Wert unlesbar. Nach einem Verdacht, dass er abgeflossen ist, gab es damit keinen Weg außer alles neu einzutragen.

Gezählt am 14.12.2026, sieben Stellen:

| Teil | Was dort versiegelt liegt |
| --- | --- |
| `provider_credentials` | Schlüssel der Modellanbieter je Mandant |
| `github_app` | privater Schlüssel, Webhook-Secret und Client-Secret der GitHub App |
| `github_user_tokens` | Zugangs- und Erneuerungstoken der GitHub-Anmeldung |
| `tool_servers` | Tokens der Werkzeug-Server |
| `push_keys` | privater Schlüssel für Benachrichtigungen |
| `variables`, `variable_versions` | der Tresor der Projekte und seine Fassungen |

Dev und Produktion teilen denselben Wert (ein Repository-Secret für beide Auslieferungen).

## Entscheidung

1. **Zwei Schlüssel während eines Wechsels.** `PROVIDER_KEYS_SECRET` ist der gültige: Mit ihm wird alles geschrieben. `PROVIDER_KEYS_SECRET_PREVIOUS` ist der davor: Mit ihm wird nur gelesen, und nur, wenn der gültige einen Wert nicht öffnet. AES-GCM erkennt einen falschen Schlüssel sicher, der zweite Versuch ist also gefahrlos.
2. **Neu versiegeln geht über eine Route** (`POST /api/keystore/rotate`, je Teil, der Tresor seitenweise): Jeder Wert unter dem vorherigen Schlüssel wird geöffnet und im selben Zug unter dem gültigen neu versiegelt. Die Antwort nennt nur Anzahlen: gültig, vorherig, erneuert, unlesbar. Ohne `apply` wird nur gezählt.
3. **Ein Wert, der inzwischen neu gesetzt wurde, bleibt unberührt:** Die Änderung trägt das alte Chiffrat als Bedingung.
4. **Der Ablauf hat vier Schritte**, bedient mit `pnpm ugur api keys`:
   - `begin`: sichert den gültigen Schlüssel als vorherigen und erzeugt einen neuen (Infisical prod und GitHub Actions).
   - API auf Dev und Produktion ausliefern: Beide lesen dann mit beiden Schlüsseln.
   - `rotate`: versiegelt auf jeder Stufe alles neu.
   - `finish`: entfernt den vorherigen Schlüssel. Nur möglich, wenn beide Stufen mit dem neuen laufen und nichts mehr unter dem alten liegt.
5. **Die Reihenfolge innerhalb von `begin` verliert den alten Schlüssel nie:** erst als vorherigen ablegen und zurücklesen, dann erst den neuen setzen. Scheitert ein Schritt, gilt überall weiter der alte. Ein zweiter Wechsel auf einem offenen wird abgelehnt, weil er die einzige Kopie des älteren Schlüssels überschriebe.
6. **Welche Spalten versiegelt sind, steht an einer Stelle** (`apps/api/src/keystore/rotate.ts`, `WALKS`; der Tresor geht seine beiden Tabellen selbst durch, weil kein anderes Modul sie abfragen darf). Ein Test liest die Migrationen und verlangt, dass jede Tabelle mit einer IV-Spalte dort vorkommt.
7. **Nur der Owner der Plattform**, mit `providers:write` und `variables:write`: Die Route geht über alle Mandanten.

## Was es nicht ist

- **Kein Schutz für Werte, die schon abgeflossen sind.** Ein Wechsel entwertet den alten Schlüssel für Kopien der Datenbank, die danach entstehen. Wer vorher Datenbank und Schlüssel hatte, kennt die Werte; die betroffenen Zugänge müssen dann bei ihren Anbietern erneuert werden.
- **Keine Schlüsselfassung je Zeile.** `key_version` im Tresor bleibt, wird aber nicht gebraucht: Welcher Schlüssel einen Wert öffnet, zeigt der Versuch.
- **Sicherungen (ADR 0075) sind nicht betroffen.** Sie hängen nicht an diesem Schlüssel.

## Alternativen

- **Fassungsnummer an jeder Zeile und mehrere benannte Schlüssel:** verworfen. Fünf der sieben Teile haben keine solche Spalte; der Versuch mit zwei Schlüsseln leistet dasselbe ohne Migration.
- **Neuverschlüsseln im Zeitplan, ohne Befehl:** verworfen. Der Owner soll sehen, was bewegt wurde, bevor der alte Schlüssel geht.
- **Getrennte Schlüssel für Dev und Produktion:** zurückgestellt. Sinnvoll, aber ein eigener Schritt; der Wechsel hier behandelt beide Stufen zusammen.

## Folgen

- `apps/api/src/models/credentials.ts` und `apps/api/src/variables/crypto.ts` lesen mit beiden Schlüsseln und schreiben mit dem gültigen.
- `.github/workflows/api-deploy.yml` reicht `PROVIDER_KEYS_SECRET_PREVIOUS` an den Worker weiter, wenn es gesetzt ist. Außerhalb eines Wechsels meldet der Lauf den Namen als „nicht gesetzt, übersprungen“.
- Nach `finish` kann der Worker den vorherigen Schlüssel noch tragen, bis er dort gelöscht ist. Ob `wrangler deploy --secrets-file` ein weggelassenes Secret entfernt, ist nicht geprüft. Zeigt `pnpm ugur api keys status` danach weiter „Wechsel im Gang“, entfernt es `pnpm exec wrangler secret delete PROVIDER_KEYS_SECRET_PREVIOUS` (für Dev mit `--env dev`). Das Secret schadet dort nicht, es öffnet nur nichts mehr.
- Ein Node-Host mit eigenem lokalen Schlüssel (`host_kv`) nimmt am Wechsel nur teil, wenn beide Werte als Variablen gesetzt sind.

## Schritte

| Schritt | Inhalt | Stand |
| --- | --- | --- |
| K1 | Lesen mit zwei Schlüsseln, Schreiben mit dem gültigen | gebaut |
| K2 | Neu versiegeln aller sieben Teile, Route und Zählung | gebaut |
| K3 | CLI `pnpm ugur api keys status, begin, rotate, finish` | gebaut |
| K4 | Ausliefern auf Dev und Produktion | Dev: 14.12.2026; Produktion offen (Release) |
| K5 | Probe auf Dev: `status` muss alles unter dem gültigen Schlüssel zeigen | offen, nach K4 |
| K6 | Erster echter Wechsel, vorher eine Sicherung des Tresors (ADR 0075) | offen, Entscheidung des Owners |

## Rückprüfung

Neu entscheiden, wenn Dev und Produktion getrennte Schlüssel bekommen oder wenn ein Mandant einen eigenen Schlüssel mitbringen soll.
