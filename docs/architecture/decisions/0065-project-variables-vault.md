# ADR 0065: Variablen-Tresor je Projekt in der Agenten-API

- **Status:** angenommen (Owner, 03.12.2026); P3 und P4 gebaut am 06.12.2026 ([Strukturplan](../../product/structure-plan.md) S5), der Prüfschritt aus P5 offen. Was dabei genauer wurde, steht im Nachtrag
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
- Ein Verlust von `PROVIDER_KEYS_SECRET` macht alle Werte unlesbar. Die Wiederherstellung steht in [Secrets](../../operations/secrets.md#der-tresor-der-projekte).
- Die Projektfabrik (B4) legt Werte künftig hier an statt in Infisical.

## Rückprüfung

Neu entscheiden, wenn Werte an Hoster weitergegeben werden sollen (Vercel, Cloudflare; für Vercel entschieden am 14.12.2026 in [ADR 0077](0077-variables-to-hosters.md)), wenn Projekte anderer Mandanten Variablen teilen oder wenn ein Prüfer eine Hardware-gestützte Schlüsselverwaltung verlangt.

## Nachtrag vom 06.12.2026: gebaut (Strukturplan S5)

**Wo es steht:**

| Teil | Ort |
| --- | --- |
| Tabellen | `apps/api/migrations/0080_variables.sql`, Postgres-Schema nachgezogen (ADR 0045) |
| Verschlüsselung, Ablage, Gruppen, Tokens, Routen | `apps/api/src/variables/` (`crypto.ts`, `store.ts`, `groups.ts`, `tokens.ts`, `routes.ts`) |
| Office | Projektakte, Teil *Variablen* (`/settings/projects/<id>?tab=variables`); geteilte Gruppen unter `/settings/variables` |
| CLI | `pnpm ugur vars` (`tooling/cli/src/commands/vars.ts`) |
| Tests | `tests/api-variables.test.ts`, `tests/api-variables-guard.test.ts` (auch auf Postgres), `tests/cli-vars.test.ts`, `tests/office-variables.test.tsx` |

**Routen**, alle mit Scope `variables:write` und nur für den Owner: `/api/projects/:id/variables` (Liste mit Herkunft je Stufe, `PUT`/`DELETE` je Name, `reveal`, `versions`, `restore`, `audit`, `diff`), `/api/projects/:id/variable-groups`, `/api/projects/:id/variable-tokens`, `/api/variable-groups` mit denselben Variablen-Routen je Gruppe. Einzige Ausnahme vom Scope: `GET /api/variables/export` nimmt ein Lese-Token (`ugvar_…`) und antwortet mit den aufgelösten Variablen genau eines Projekts und einer Stufe.

**Was beim Bauen genauer wurde:**

1. **Stufen heißen im Tresor `development`, `preview`, `production`** (dazu `all`). Die Umgebungen aus ADR 0063 sagen `dev` und `prod`; API und CLI nehmen beide Schreibweisen an.
2. **Derselbe Wert schreibt keine Fassung.** Wer nur Notiz, Art oder Kennzeichen ändert, bekommt keine neue Fassung; das Protokoll nennt es „beschrieben“.
3. **Ein Ausliefern ist ein Eintrag im Protokoll**, mit Akteur (Owner oder `token:<name>`), Stufe und der Zahl der Namen, nicht eine Zeile je Name. Sonst füllte jeder CI-Lauf das Protokoll mit Hunderten Zeilen.
4. **Werte der Art `plain` stehen lesbar in der Liste des Owners.** Sie sind trotzdem verschlüsselt abgelegt. Geheime Werte verlassen die API nur über Aufdecken, Ausliefern an die CLI des Owners oder ein Lese-Token.
5. **Lese-Tokens laufen immer ab:** Vorgabe 90 Tage, höchstens 365, höchstens 20 offene je Projekt. Abgelegt ist nur der SHA-256.
6. **Die CLI zeigt nie ein Token.** `pnpm ugur vars token create … --repo <owner>/<repo> --apply` legt es über `gh secret set` als Actions-Secret `UGUR_VARS_TOKEN_<STUFE>` ab; nimmt GitHub es nicht an, wird es sofort widerrufen. Das Office zeigt ein neues Token genau einmal.
7. **`vars import` liest nur stdin** (`NAME=wert`-Zeilen). Aus Infisical kommt man mit `infisical export --format=dotenv | pnpm ugur vars import …`; eine eigene Anbindung an Infisical gibt es nicht.
8. **Grenzen zusätzlich zu Punkt 7:** höchstens 50 Gruppen je Mandant und 10 eingebundene Gruppen je Projekt; eine Gruppe lässt sich erst löschen, wenn kein Projekt sie einbindet.
9. **Ohne `PROVIDER_KEYS_SECRET` antwortet der Tresor mit 503** und legt nichts ab. Ein Wert, der sich nicht entschlüsseln lässt (verschobene Zeile, gewechselter Schlüssel), lässt die ganze Auslieferung scheitern, statt eine Variable still wegzulassen.
10. **Ereignis `project_variables_changed`** nennt Aktion, Name, Stufe, Fassung und Akteur, nie einen Wert.

**Wächter** (`tests/api-variables-guard.test.ts`): Nur `src/variables/` fragt die sechs Tabellen ab, nur `src/index.ts` importiert das Modul, und das Modul schreibt nichts in die Konsole. Damit hat kein Werkzeug, kein Prompt und kein Lauf einen Weg zu den Werten. `tests/api-variables.test.ts` sucht nach jedem Schreibvorgang den Klartext in allen Tabellen, Ereignissen, Konsolenausgaben und in der Datenansicht.

**Offen:**

- Der Prüfschritt bekommt noch keine Variablen (Punkt 5, letzter Spiegelstrich; Projektplan P5).
- Kein Workflow dieses Repositories liest bisher mit einem Lese-Token; Route und Token sind getestet, das Muster für einen Workflow steht in [Secrets](../../operations/secrets.md#der-tresor-der-projekte). Die Projektfabrik benutzt stattdessen OIDC (Nachtrag vom 07.12.2026).
- Rotation von `PROVIDER_KEYS_SECRET`: `key_version` ist an jeder Zeile, der Befehl zum Neuverschlüsseln fehlt.

## Nachtrag vom 07.12.2026: OIDC für den Ablauf und die Tür der Fabrik (Strukturplan S7)

Entschieden in [ADR 0072](0072-project-factory-and-state-after-deployment.md), Abschnitte 4 und 5. Für den Tresor heißt das:

1. **Ein zweiter Ausweis zum Lesen.** `GET /api/variables/workflow` nimmt statt eines Lese-Tokens das OIDC-Token eines Laufs von GitHub Actions (`apps/api/src/variables/workflow.ts`). Es gilt nur für `project-deploy.yml` aus dem Repository der Plattform unter einem Tag `env-v<n>`, nur für ein Repository, das genau einem aktiven Projekt zugeordnet ist, und die Stufe folgt allein aus den Angaben des Tokens (Pull Request, Zweig, Umgebung). Die Antwort nennt zusätzlich, welche Namen `plain` sind, damit der Ablauf nur geheime Werte maskiert.
2. **Protokoll:** Der Abruf steht als ein Eintrag mit dem Akteur `workflow:<repo>#<lauf>`.
3. **Die Fabrik liest Namen und einmal einen Wert.** Der Abbau eines Projekts braucht den Zugang zum Hosting, um den Dev-Worker zu löschen. Das ist der einzige Wert, den die Plattform selbst aus dem Tresor liest; er geht an den Anbieter und erreicht kein Modell, kein Ereignis und kein Log.
4. **Wächter erweitert** (`tests/api-variables-guard.test.ts`): Nur `src/index.ts` und `src/factory/vault.ts` importieren das Modul; nur `factory/teardown.ts` ruft den Aufruf, der einen Wert liest; die Fabrik ist nur aus `index.ts` und `work/dev-health.ts` erreichbar.
5. **Der Abbau löst die Gruppen eines Projekts und widerruft seine Lese-Tokens.** Die Variablen des Projekts selbst bleiben mit dem archivierten Projekt liegen.
