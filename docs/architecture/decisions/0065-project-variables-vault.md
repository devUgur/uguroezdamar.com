# ADR 0065: Variablen-Tresor je Projekt in der Agenten-API

- **Status:** angenommen (Owner, 03.12.2026); nichts gebaut, Schritte P3 bis P5
- **Datum:** 03.12.2026
- **Beteiligte:** Projektverantwortlicher
- **Entscheidet:** [ADR 0057](0057-accounts-models-and-activity.md), „Nicht entschieden: Umgebungsvariablen je Projekt“
- **Ändert:** [Projektfabrik](../../product/projektfabrik-plan.md), Abschnitt 5, Regel 4 („keine Werte in D1, nur Bezüge auf Infisical“)
- **Ergänzt:** [ADR 0033](0033-model-providers-and-tenant-keys.md) (verschlüsselte Schlüssel je Mandant), [ADR 0063](0063-environments-and-urls-per-project.md) (Stufen und Umgebungen), [ADR 0064](0064-a-project-owns-repositories.md)
- **Umsetzung:** [Projekte, Repositories und Variablen](../../product/projects-plan.md)

## Kontext

Der Owner am 03.12.2026: Unter einem Projekt sollen Umgebungsvariablen liegen, die sich setzen und projektübergreifend wiederverwenden lassen. Gewünscht ist ein eigener, schlanker Manager wie Infisical, mit Oberfläche im Office und Befehlen in der CLI.

Heute:
- Variablen der Projekte, an denen die Agenten arbeiten, gibt es nicht.
- Die Secrets dieser Plattform liegen in Infisical, die der API als GitHub-Actions-Secrets (ADR 0024).
- In D1 liegen bereits verschlüsselt: Schlüssel der Modellanbieter, die GitHub App, Tokens der Werkzeug-Server. Verfahren: AES-GCM-256, Schlüssel per HKDF aus `PROVIDER_KEYS_SECRET` je Mandant (`models/credentials.ts`).
- ADR 0057 nennt die Gefahr: Der Container der Umsetzung führt fremden Code mit Netz aus. Jede Variable, die er sieht, kann abfließen.

## Entscheidung

1. **Ein eigener Tresor in der Agenten-API**, nicht in Infisical. Infisical bleibt für diese Plattform selbst: Die API kann den Schlüssel, mit dem sie entschlüsselt, nicht in sich selbst ablegen.
2. **Modell:**
   - `variable_groups`: geteilte Sammlungen (zum Beispiel „Sentry“ oder „Stripe Test“), die mehrere Projekte einbinden (`project_variable_groups`, mit Reihenfolge).
   - `variables`: Name, Besitzer (Projekt oder Gruppe), Stufe (`all`, `development`, `preview`, `production`), Art (`secret` oder `plain`), Kennzeichen `test` (nur Testwert), verschlüsselter Wert, Fassung, Notiz, wer und wann.
   - `variable_versions`: die letzten zehn Fassungen je Variable, verschlüsselt, für Vergleich und Zurücksetzen.
   - `variable_audit`: jedes Setzen, Löschen, Aufdecken und Ausliefern mit Akteur, Name und Stufe, **nie mit Wert**.
   - `variable_tokens`: Lese-Tokens für CI und CLI, je Projekt und Stufe, nur als SHA-256 gespeichert, mit Ablauf und letzter Nutzung.
3. **Auflösung:** Gruppen in ihrer Reihenfolge, dann Projekt mit Stufe `all`, dann Projekt mit der gewünschten Stufe. Wer später kommt, gewinnt. Jede aufgelöste Variable nennt ihre Herkunft.
4. **Verschlüsselung:**
   - AES-GCM-256 mit eigenem Schlüssel je Mandant, per HKDF aus `PROVIDER_KEYS_SECRET` mit eigenem `salt`/`info` (`uguroezdamar/variables/v1`). Damit ist er getrennt von den Anbieter-Schlüsseln, ohne ein neues Worker-Secret.
   - Zusätzliche Daten (AAD): Mandant, Besitzer, Name und Stufe. Ein vertauschter Wert entschlüsselt nicht.
   - `key_version` an jeder Zeile, damit eine Rotation alle Werte neu verschlüsseln kann.
5. **Wer was sieht:**
   - Namen, Art, Stufen und Herkunft: der Owner im Office und über die CLI.
   - Werte: nur der Owner, ausdrücklich je Variable (Aufdecken), jedes Mal protokolliert; oder ein Lese-Token für genau ein Projekt und eine Stufe.
   - **Kein Modell und kein Agent liest je einen Wert.** Es gibt kein Werkzeug dafür, und Werte stehen nie in Prompts, Ereignissen, Logs oder Fehlermeldungen.
   - Der Container der **Umsetzung** bekommt keine Variablen.
   - Der **Prüfschritt** darf nur Variablen der Stufe `development` mit Kennzeichen `test` bekommen. Das ist die Trennung, die ADR 0057 fordert; gebaut wird sie erst mit P5.
6. **CLI `pnpm ugur vars`:** `ls`, `set` (Wert aus Eingabe oder stdin, nie als Argument), `rm`, `diff <stufe> <stufe>`, `run <projekt> <stufe> -- <befehl>` (setzt die Variablen nur für den Kindprozess, wie `infisical run`), `import` (aus Infisical oder stdin), `token create|ls|revoke`. Es werden keine `.env`-Dateien geschrieben (AGENTS.md). Der Name `vars` vermeidet den Zusammenstoß mit `pnpm ugur env` aus ADR 0063.
7. **Grenzen:** Namen `^[A-Z_][A-Z0-9_]{0,127}$`, Wert höchstens 32 KB, höchstens 500 Variablen je Projekt.

## Alternativen

- **Nur Bezüge auf Infisical (Projektfabrik-Plan):** vom Owner verworfen. Jedes Projekt bräuchte ein eigenes Infisical-Projekt mit Maschinenidentität, und die Werte wären im Office nicht pflegbar.
- **Eigener Worker-Secret-Schlüssel nur für Variablen:** zurückgestellt. Getrennte HKDF-Ableitung genügt; ein eigener Schlüssel kann später über `key_version` dazukommen.
- **Werte im Klartext mit Datenbank-Verschlüsselung des Anbieters:** verworfen. Die Datenansicht des Office und jedes Backup würden sie zeigen.

## Folgen

- Neue Tabellen nach Punkt 2, in `TENANT_SCOPED_TABLES`. Im Datenkatalog erscheinen sie ohne die Spalten mit Chiffrat.
- Neuer Scope `variables:write` für Office und Portal; Aufdecken verlangt ihn zusätzlich zur Owner-Sitzung.
- Ein Verlust von `PROVIDER_KEYS_SECRET` macht alle Werte unlesbar. Die Wiederherstellung steht in [Secrets](../../operations/secrets.md), sobald P3 gebaut ist.
- Die Projektfabrik (B4) legt Werte künftig hier an statt in Infisical.

## Rückprüfung

Neu entscheiden, wenn Werte an Hoster weitergegeben werden sollen (Vercel, Cloudflare), wenn Projekte anderer Mandanten Variablen teilen oder wenn ein Prüfer eine Hardware-gestützte Schlüsselverwaltung verlangt.
