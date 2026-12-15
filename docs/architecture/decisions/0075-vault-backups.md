# ADR 0075: Sicherungen des Tresors, versiegelt für den Owner

- **Status:** gebaut am 14.12.2026 (API, Zeitplan, CLI, Tests); seit 14.12.2026 auf Dev ausgeliefert, Produktion folgt mit dem Release und noch nicht eingerichtet (Schritte unten)
- **Datum:** 14.12.2026
- **Beteiligte:** Projektverantwortlicher
- **Ergänzt:** [ADR 0065](0065-project-variables-vault.md) (Tresor; dort offen: Verlust von `PROVIDER_KEYS_SECRET` macht alle Werte unlesbar)
- **Umsetzung:** Baustein B1 in [ViralSync in den Tresor der Plattform](../../product/viralsync-vault-plan.md), Abschnitt 9

## Anlass

Der Tresor hatte keine Sicherung. Zwei Verluste machten jeden Wert unwiederbringlich:

- die Datenbank (D1 oder Postgres) mit den verschlüsselten Zeilen,
- das Worker-Secret `PROVIDER_KEYS_SECRET`, aus dem der Schlüssel je Mandant abgeleitet wird.

Der Owner hat am 14.12.2026 entschieden: Sicherung zuerst, abgelegt im eigenen Cloudflare-Speicher (R2).

## Entscheidung

1. **Eine Sicherung ist eine Datei im Blob-Speicher** (`FILES`, auf Cloudflare der R2-Bucket `uguroezdamar`) mit allen Variablen eines Mandanten: Werte, gehaltene Fassungen, Gruppen und welche Projekte welche Gruppen einbinden. Lese-Tokens und Protokoll gehören nicht dazu; Tokens werden nach einem Verlust neu ausgestellt.
2. **Versiegelt für einen Empfänger, nicht mit dem Schlüssel des Tresors.** Jede Sicherung bekommt einen eigenen AES-256-Schlüssel (AES-GCM); der wird mit dem öffentlichen RSA-Schlüssel des Owners verpackt (RSA-OAEP, SHA-256, 4096 Bit). Die API kennt nur die öffentliche Hälfte. Sie schreibt Sicherungen und kann keine öffnen.
3. **Die private Hälfte liegt in einer Schlüsseldatei beim Owner**, selbst verschlüsselt unter einem Kennwort (PBKDF2-HMAC-SHA256, 600 000 Runden, AES-GCM). Datei und Kennwort zusammen öffnen eine Sicherung, eines allein nicht. Die Datei darf nicht in einem Repository liegen; die CLI lehnt das ab.
4. **Öffnen geschieht auf dem Rechner des Owners**, ohne die API: Das Dateiformat (`apps/api/src/variables/backup-format.ts`) ist reines Web Crypto und wird von API und CLI geteilt. Eine Sicherung ist damit lesbar, auch wenn Datenbank, Worker-Secret oder die ganze API fehlen.
5. **Was eine Sicherung über sich sagt** (Mandant, Stufe der API, Zeitpunkt, Anzahlen) steht lesbar daneben und ist an den Inhalt gebunden: Wer es ändert, macht die Datei unöffenbar.
6. **Wann:** einmal am Tag durch die Uhr der Plattform, für jeden Mandanten mit hinterlegtem Schlüssel, und jederzeit auf Wunsch des Owners. Scheitert ein Tag, wird er beim nächsten Takt wiederholt.
7. **Wie lange:** die neuesten 30 Sicherungen und dazu die erste jedes der letzten 12 Monate. Ältere löscht die API samt Datei.
8. **Wiederherstellen ist ein Akt des Owners über die gewöhnlichen Routen:** Die CLI öffnet die Sicherung lokal und setzt jeden Wert neu. Dadurch wird alles unter dem dann gültigen `PROVIDER_KEYS_SECRET` neu verschlüsselt und steht im Protokoll. Gelöscht wird nichts; ein gleicher Wert ändert nichts, eine Wiederholung ist also gefahrlos. Fehlende Gruppen werden angelegt, die Reihenfolge der Gruppen je Projekt gesetzt.
9. **Ein Wert, der sich nicht entschlüsseln lässt, lässt die ganze Sicherung scheitern.** Eine Datei, der still ein Wert fehlt, sähe vollständig aus.

## Was es nicht ist

- **Keine Sicherung der Zugänge der Plattform selbst.** Schlüssel der Modellanbieter, GitHub App und Werkzeug-Server hängen am selben `PROVIDER_KEYS_SECRET` und sind hier nicht enthalten. Das löst der Schlüsselwechsel (B2).
- **Kein zweiter Ort von selbst.** R2 und D1 liegen im selben Cloudflare-Konto. Gegen den Verlust des Kontos hilft nur eine Kopie woanders: `pnpm ugur vars backup pull --out <datei>` legt die versiegelte Datei ab; sie ist ohne Schlüsseldatei wertlos und darf deshalb auch in einem gewöhnlichen Cloud-Speicher liegen.
- **Die Fassungsgeschichte wird nicht zurückgespielt.** Sie steht in der Sicherung; die Wiederherstellung setzt den jeweils aktuellen Wert.

## Alternativen

- **Die verschlüsselten Zeilen unverändert kopieren:** verworfen. Schützt vor dem Verlust der Datenbank, nicht vor dem des Secrets.
- **Ein Kennwort als Worker-Secret, mit dem die API symmetrisch verschlüsselt:** verworfen. Wer die API übernimmt, könnte dann auch jede alte Sicherung lesen; und das Kennwort läge am selben Ort wie das, wogegen es schützen soll.
- **`wrangler d1 export` nach Zeitplan:** verworfen als einzige Sicherung, aus demselben Grund wie die erste Alternative. Bleibt als Sicherung der übrigen Daten möglich.

## Folgen

- Migration `0096_vault_backups.sql`: `vault_backup_recipients` (öffentlicher Schlüssel je Mandant) und `vault_backups` (Verzeichnis: wo, wann, wie viel, Prüfsumme; nie ein Wert). Beide in `TENANT_SCOPED_TABLES` und im Datenkatalog.
- Routen, alle mit `variables:write`: `GET|POST /api/variables/backups`, `PUT /api/variables/backups/recipient`, `GET /api/variables/backups/:id` (die versiegelte Datei).
- `apps/api/src/maintenance.ts` ruft `backupDaily`. Der Wächter (`tests/api-variables-guard.test.ts`) lässt genau diesen einen Import zu und prüft, dass lesbare Werte nur in `payloadOf` entstehen und nur versiegelt weitergehen.
- Verlust von Schlüsseldatei oder Kennwort: Alte Sicherungen sind dann für niemanden lesbar. Ein neuer Schlüssel (`backup init` mit neuer Datei) gilt für alle folgenden.
- Name einer Datei: `vault-backups/<stufe>/<mandant>/<zeit>-<id>.json`. Daran findet man sie auch, wenn das Verzeichnis in der Datenbank verloren ist.

## Schritte

| Schritt | Inhalt | Stand |
| --- | --- | --- |
| S1 | Dateiformat, Versiegeln und Öffnen | gebaut |
| S2 | API: Empfänger, Sicherung schreiben, Verzeichnis, Aufbewahrung, täglicher Lauf | gebaut |
| S3 | CLI `pnpm ugur vars backup init, ls, now, pull, verify, restore` | gebaut |
| S4 | Ausliefern (Migration 0096) auf Dev, dann Produktion | Dev: 14.12.2026; Produktion offen (Release) |
| S5 | Einrichten durch den Owner: Schlüsseldatei anlegen, auf Dev und Produktion hinterlegen | offen |
| S6 | Probe: Sicherung von Dev öffnen, vergleichen, in einen leeren Stand zurückspielen | offen, nach S5 |
| S7 | Anzeige im Office (letzte Sicherung, Warnung bei Ausfall) | offen |

## Rückprüfung

Neu entscheiden, wenn ein Mandant, der nicht der Owner ist, einen eigenen Schlüssel verwalten soll (heute setzt ihn, wer `variables:write` hat), oder wenn Sicherungen von selbst an einen zweiten Ort außerhalb des Cloudflare-Kontos gehen sollen.
