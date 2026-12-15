# Secrets, Konfiguration und Entwicklungsumgebung

## Das Modell

```text
              secrets-manifest.ts  (welche Schlüssel existieren und wozu)
                        │
Infisical (eu) ── Root "/" von dev · prod ─────────────────────────┐
     │                        │                        │           │
 pnpm dev /            pnpm ugur db …           Secret Sync     GitHub Actions
 pnpm ugur run         (infisical run)          zum Hosting     (nur bei Bedarf, OIDC)
     │                        │                        │
 lokale Prozesse        Neon dev · prod          Laufzeit-Umgebung
```

- **Eine Quelle:** ein Infisical-Projekt auf **eu.infisical.com**, eine flache Ebene `/` pro Stage. Keine `.env`-Dateien auf Platten oder im Repository, keine Werte in GitHub.
- **Eine Liste:** [`tooling/cli/src/secrets-manifest.ts`](../../tooling/cli/src/secrets-manifest.ts) deklariert jeden Schlüssel mit Zweck. Ein nicht deklarierter Schlüssel existiert nicht; `tests/secrets-manifest.test.ts` schlägt fehl, sobald Code eine Variable liest, die dort fehlt.
- **Zwei Stages:** `dev` (lokale Läufe und Previews) und `prod` (`main`). Die Zuordnung zu Infisical-Environment und Neon-Branch steht in [`tooling/cli/src/lib/stages.ts`](../../tooling/cli/src/lib/stages.ts).
- **Nie sichtbar:** Die CLI gibt ausschließlich Schlüsselnamen aus. Werte werden verdeckt eingegeben, im Speicher von Neon nach Infisical übertragen oder zufällig erzeugt.

## Einen Rechner einrichten

Voraussetzungen: Node 24, pnpm, [Infisical CLI](https://infisical.com/docs/cli/overview) v0.43.145 oder neuer (Named Profiles und `.infisical.yaml`; `winget install infisical.infisical` bzw. `winget upgrade infisical`), Neon CLI (`npm install --global neonctl`).

```bash
pnpm install
pnpm ugur setup
```

**Produktidentitäten sind getrennt:** ViralSync und uguroezdamar.com verwenden getrennte Infisical-Logins. Die CLI-Profile halten beide Logins auf demselben Rechner verfügbar; sie vereinigen weder Konten noch Projekte. Dieses Repository verwendet ausschließlich das lokale Profil `uguroezdamar`; ViralSync behält sein eigenes Profil und sein eigenes Infisical-Projekt. `pnpm ugur setup` richtet das Portfolio-Profil ein und bindet es an diesen Checkout. Wenn der Browser beim Anmelden ein Konto vorauswählt, ausdrücklich mit der für uguroezdamar.com registrierten Geschäfts-/Portfolio-Mail fortfahren bzw. das Konto wechseln.

Die CLI unterstützt Named Profiles und das aktuelle Projektformat `.infisical.yaml` ab v0.43.145. Einmalig wird das Profil angelegt und an dieses Repository gebunden:

```text
infisical login --save-as uguroezdamar --domain=https://eu.infisical.com
infisical profile bind uguroezdamar <repository-path>
infisical profile current
```

`pnpm ugur setup` führt diese Einrichtung interaktiv aus, falls das Profil noch fehlt. Die Verzeichnisbindung wird in der lokalen Infisical-Konfiguration gespeichert, nicht im Git-Repository. Jeder `pnpm ugur`-Zugriff prüft vor einem Secret-Lese- oder Schreibvorgang, dass im Repository das Profil `uguroezdamar` aktiv ist. So kann ein global als Standard ausgewählter ViralSync-Login nicht versehentlich für dieses Repository verwendet werden. Bei einer abgelaufenen Anmeldung das Profil ausdrücklich neu authentifizieren: `infisical login --profile uguroezdamar --domain=https://eu.infisical.com`.

Das Infisical-Projekt selbst wird einmalig in der Web-Oberfläche angelegt (Name `uguroezdamar-com`, Environments `dev` und `prod`). Es muss ein eigenes Projekt dieses Produkts vom Typ **Secrets Management** in der zum Portfolio-Login gehörenden Organisation sein; ein ViralSync-Projekt oder ein anderes fremdes Projekt darf nicht wiederverwendet werden.

`pnpm ugur setup --relink` fragt die Projektwahl erneut ab. Die CLI prüft den ausgewählten Link zunächst in einem temporären Verzeichnis und testet den Zugriff auf `dev` und `prod` unter dem gebundenen Portfolio-Profil. Erst wenn beide Prüfungen erfolgreich sind, ersetzt sie `.infisical.yaml`; Abbruch oder ein falsches Projekt lassen die bisherige Verknüpfung unverändert. Bei `This project does not belong to your selected organization` prüfen, ob `infisical profile current` `uguroezdamar` anzeigt und ob dieses Profil mit dem Portfolio-Login authentifiziert ist. Erneutes Anmelden mit ViralSync löst den Organisationsfehler nicht. `pnpm ugur dev` prüft Profil und Secret-Zugriff vor dem Start und zeigt den nächsten Schritt.

Beim allerersten Einrichten des Produkts zusätzlich:

```bash
pnpm ugur db provision --apply        # Neon-Projekt, Branches prod/dev, Connection-Strings → Infisical
pnpm ugur secrets generate --apply    # zufällige Signaturschlüssel und Tokens für dev
pnpm ugur secrets generate --stage prod --apply
pnpm ugur secrets audit               # zeigt, was noch fehlt
pnpm ugur db migrate                  # Tabellen in dev anlegen
pnpm ugur admin create <email>        # erstes Owner-Konto, Passwort per verdeckter Eingabe
```

Danach genügt `pnpm dev`. `pnpm ugur doctor` prüft Werkzeuge, Anmeldungen und Pflichtschlüssel.

### Den Rechner als Maschine (Node) koppeln

Ein Befehl richtet den Rechner von jedem Zustand aus ein:

```bash
pnpm ugur setup           # prüft, installiert, meldet an, gleicht die Konten ab, bietet am Ende node up an
pnpm ugur node up         # macht den Rechner zum Arbeitsplatz und verbindet ihn; derselbe Befehl nach jedem Neustart
pnpm ugur doctor          # zeigt beides, ändert nichts
pnpm ugur setup --check   # nur prüfen, nichts ändern
```

`setup` arbeitet diese Schritte nacheinander ab und überspringt, was schon stimmt:

1. **Werkzeuge:** Node 24, `pnpm install`, Infisical CLI ≥ 0.43.145, Neon CLI, Wrangler, Docker (wird gestartet, falls es nicht läuft) und GitHub CLI. Fehlendes wird unter Windows mit `winget` bzw. `npm install --global` installiert. Nach einer neuen Node-Version bricht `setup` ab und bittet um ein neues Terminal.
2. **Anmeldungen:** Infisical (Profil `uguroezdamar`, an den Checkout gebunden, Zugriff auf `dev` und `prod` gelesen; eine abgelaufene Sitzung wird erneuert), Neon, Cloudflare (nur Lesezugriff; das Konto wird gegen `CF_ACCOUNT_ID` in `apps/api/wrangler.jsonc` geprüft) und GitHub. Jede Anmeldung öffnet den Browser selbst, eine nach der anderen.
3. **Konten abgleichen:** Infisical, Neon und Cloudflare müssen dieselbe Mail verwenden. Bei einer Abweichung meldet `setup` den betroffenen Dienst neu an und fragt erst danach, ob es trotzdem weitergehen soll. Ein Dienst, dessen CLI keine Mail zeigt, wird als nicht prüfbar gemeldet, nie als gleich.
4. **Prüfung:** dieselben Prüfungen wie `pnpm ugur doctor`.
5. **Arbeitsplatz:** `setup` fragt, ob der Rechner jetzt Arbeitsplatz werden soll, und übergibt dann an `pnpm ugur node up`. `--skip-node` lässt die Frage aus.

`pnpm ugur node up` ist der eine Befehl für den Arbeitsplatz, am ersten Tag und an jedem danach. Er startet Docker, koppelt den Rechner im Browser, meldet ein Coding-CLI mit dem Abo an ([Coding-CLIs](coding-clis.md)) und verbindet; was schon stimmt, überspringt er. Der Geräteschlüssel liegt verschlüsselt unter `~/.ugur/nodes`; die Passphrase fragt die CLI verdeckt ab. `pnpm ugur node status` zeigt nur den Zustand.

Ein Computer ist ein Arbeitsplatz (ADR 0054). Ob eine Kopplung noch gilt, sagt die Plattform, nicht die Dateien auf dem Rechner: Wird ein Arbeitsplatz im Office entfernt, koppelt `node up` den Rechner beim nächsten Lauf neu und räumt die alten Dateien weg. Die Anmeldung der Coding-CLIs bleibt erhalten, wenn die neue Passphrase dieselbe ist wie die alte. Einen anderen Computer koppelt man mit demselben Befehl auf jenem Computer.

Die tägliche Löschung abgelaufener Kontaktanfragen läuft ausschließlich auf Vercel-Production. Dafür ist `CRON_SECRET` nur für Stage `prod` deklariert und wird mit `pnpm ugur secrets generate --stage prod --apply` erzeugt. Anschließend `pnpm ugur hosting env --stage prod --apply` ausführen, damit Vercel Production den Schlüssel erhält, bevor die Site mit dem Cron-Plan ausgerollt wird. Wert nie anzeigen, kopieren oder in Logs übernehmen. `secrets audit --stage prod` prüft nur den Variablennamen; der erste Cron-Lauf und sein Ergebnis müssen in Vercel kontrolliert werden.

Die CLI gibt Secret-Werte nie aus und übergibt sie auch nicht als Prozessargument: `secrets set`, `generate`, `copy`, `import` und `db provision` schreiben den Wert in eine nur für den eigenen Benutzer lesbare Datei in einem privaten Temp-Verzeichnis, reichen sie als `KEY=@datei` an Infisical und löschen sie sofort wieder.

## Täglicher Gebrauch

| Befehl | Wirkung |
| --- | --- |
| `pnpm dev` | Site (Port 3100) mit `dev`-Secrets und localhost-Adressen starten |
| `pnpm dev:portal`, `pnpm dev:all` | nur das Portal (Port 3101) bzw. beide Apps starten |
| `pnpm ugur run -- <cmd>` | beliebigen Befehl genauso ausführen, z. B. `pnpm ugur run -- pnpm build:site` |
| `pnpm ugur smoke --site <url> [--portal <url>]` | Deployment über HTTP prüfen: Commit, Datenbank, Client-Adresse, Ablehnungen; speichert nichts |
| `pnpm ugur hosting status` / `setup` / `env` | Vercel-Projekte prüfen, einrichten und mit den Secrets einer Stage versorgen |
| `pnpm ugur secrets audit [--stage prod]` | Infisical gegen das Manifest prüfen (nur Namen) |
| `pnpm ugur secrets set <KEY>` | deklarierten Schlüssel per verdeckter Eingabe setzen |
| `pnpm ugur secrets generate [--rotate] --apply` | zufällige Schlüssel anlegen bzw. rotieren |
| `pnpm ugur secrets copy <KEY…> --from dev --to prod --apply` | Werte zwischen Stages kopieren |
| `pnpm ugur secrets import <datei> --apply` | einmalig: deklarierte Schlüssel aus einer alten `.env` übernehmen |
| `pnpm db:generate`, `pnpm db:check` | Migration erzeugen / prüfen, dass keine fehlt (offline) |
| `pnpm db:migrate [--stage prod]`, `pnpm db:studio` | Migrationen anwenden / Drizzle Studio öffnen |
| `pnpm ugur admin create \| set-password \| list \| unlock` | Admin-Konten pflegen |

Befehle, die Cloud-Ressourcen oder gespeicherte Werte ändern, sind Probeläufe, bis `--apply` gesetzt ist.

Lokale Läufe sind keine dritte Stage: Sie nutzen die Secrets und die Datenbank von `dev` und ersetzen nur die Adressvariablen (`NEXT_PUBLIC_SITE_URL`, `SITE_URL`, `APP_URL`) für den eigenen Prozessbaum. In Infisical stehen deshalb die *gehosteten* Adressen.

## Eine Variable hinzufügen

1. In `secrets-manifest.ts` deklarieren (Schlüssel, Zweck, ggf. `optional` oder `random`).
2. In `packages/server/src/env.ts` lesen, falls der Server sie braucht.
3. Wert setzen: `pnpm ugur secrets set MY_KEY` (oder `secrets generate` für Zufallswerte).
4. `pnpm ugur secrets audit` für beide Stages: kein *Missing*, kein *Unknown*.
5. Manifest zusammen mit dem Code committen, der die Variable liest.

## Der Tresor der Projekte

Infisical hält die Secrets **dieser Plattform**. Die Variablen der **Projekte, an denen die Agenten arbeiten**, liegen im Tresor der Agenten-API ([ADR 0065](../architecture/decisions/0065-project-variables-vault.md)): je Projekt und Stufe (`all`, `development`, `preview`, `production`), verschlüsselt, mit Fassungen und Protokoll. Gepflegt werden sie im Office (Projektakte, Teil *Variablen*; geteilte Gruppen unter Einstellungen → Variablen) oder mit der CLI. Kein Modell und kein Agent liest einen Wert.

| Befehl | Wirkung |
| --- | --- |
| `pnpm ugur vars ls <projekt> [stufe]` | Namen, Art und Herkunft je Stufe; nie ein geheimer Wert |
| `pnpm ugur vars set <projekt> <stufe> <NAME> [--plain] [--test]` | Wert per verdeckter Eingabe oder stdin, nie als Argument |
| `pnpm ugur vars rm <projekt> <stufe> <NAME> --apply` | Variable mit ihren Fassungen löschen |
| `pnpm ugur vars diff <projekt> <stufe> <stufe>` | welche Namen fehlen oder abweichen, ohne Werte |
| `pnpm ugur vars run <projekt> <stufe> -- <befehl>` | Befehl mit den Variablen der Stufe, nur für diesen Prozess |
| `pnpm ugur vars import <projekt> <stufe> --apply` | `NAME=wert`-Zeilen von stdin, etwa `infisical export --format=dotenv \| pnpm ugur vars import …` |
| `pnpm ugur vars token ls\|create\|revoke <projekt> …` | Lese-Tokens für CI: ein Projekt, eine Stufe, mit Ablauf |

`<projekt>` ist die Kennung oder das Kürzel. `--stage dev|prod` wählt wie überall die Agenten-API (`api-dev` oder Produktion), nicht die Stufe im Tresor.

**Ein Workflow liest mit Token.** `pnpm ugur vars token create <projekt> production "GitHub Actions" --repo <owner>/<repo> --apply` legt ein Token an und speichert es über `gh secret set` als Actions-Secret `UGUR_VARS_TOKEN_PRODUCTION` im Repository; die CLI zeigt es nie. Im Office entsteht ein Token im Teil *Variablen* und steht dort genau einmal. Der Workflow holt damit die Variablen dieser einen Stufe:

```yaml
- name: Variablen aus dem Tresor
  env:
    UGUR_VARS_TOKEN: ${{ secrets.UGUR_VARS_TOKEN_PRODUCTION }}
  run: |
    curl -fsS -H "Authorization: Bearer $UGUR_VARS_TOKEN" https://api.uguroezdamar.com/api/variables/export > "$RUNNER_TEMP/vars.json"
    jq -r '.variables[] | split("\n")[] | select(length > 3) | "::add-mask::\(.)"' "$RUNNER_TEMP/vars.json"
    jq -r '.variables | to_entries[] | "\(.key)<<UGUR_VARS_END\n\(.value)\nUGUR_VARS_END"' "$RUNNER_TEMP/vars.json" >> "$GITHUB_ENV"
    rm "$RUNNER_TEMP/vars.json"
```

Die Antwort ist `{ project, stage, variables: { NAME: wert } }`. Die zweite Zeile maskiert jeden Wert in den Logs des Laufs, die dritte reicht die Variablen an die folgenden Schritte weiter. Jeder Abruf steht im Protokoll des Tresors mit dem Namen des Tokens. Ein Token liest nichts anderes und läuft ab (Vorgabe 90 Tage); danach ein neues anlegen. Dieses Muster ist über die Route getestet, aber noch in keinem Repository in Betrieb.

**Der Ablauf der Plattform liest ohne Token.** Ein Repository, das `project-deploy.yml@env-v2` mit `vault` ruft, braucht kein Lese-Token: Der Lauf weist sich mit dem OIDC-Token von GitHub Actions aus (`GET /api/variables/workflow`, [ADR 0072](../architecture/decisions/0072-project-factory-and-state-after-deployment.md)), und die Stufe folgt aus Zweig und Ereignis. So arbeiten die Projekte aus der Projektfabrik; Einzelheiten unter [Umgebungen für ein Projekt](project-deploy.md#variablen-und-secrets). Lese-Tokens bleiben für alles, was nicht über diesen Ablauf ausliefert.

**Der Schlüssel.** Der Tresor leitet seinen Schlüssel je Mandant aus `PROVIDER_KEYS_SECRET` ab, demselben Worker-Secret wie die Schlüssel der Modellanbieter. `pnpm ugur api secrets --apply` erzeugt es einmal, legt es in Infisical (`prod`) und als GitHub-Actions-Secret ab und erneuert es nie, auch nicht mit `--rotate`. Fehlt es im Worker, antwortet der Tresor mit 503 und legt nichts ab; dann kopiert derselbe Befehl den Wert aus Infisical zurück nach GitHub, und der nächste Deploy setzt ihn. **Geht der Wert auch in Infisical verloren oder wird er ersetzt, ist kein Wert im Tresor mehr lesbar:** Namen, Stufen und Protokoll bleiben, jede Variable muss neu gesetzt werden (`vars set` oder `vars import`), und die alten Fassungen lassen sich nicht mehr aufdecken. Einen Befehl, der beim Wechsel des Schlüssels alle Werte neu verschlüsselt, gibt es noch nicht (`key_version` ist dafür an jeder Zeile vorbereitet).

### Variablen in einem anderen Repository benutzen

Ein Projekt außerhalb dieses Repositories liest seine Variablen mit einer Datei ohne Abhängigkeiten ([ADR 0078](../architecture/decisions/0078-vault-client-for-other-repositories.md)).

| Befehl | Wo | Wirkung |
| --- | --- | --- |
| `pnpm ugur vars client install <ordner> --apply` | hier | legt `tooling/ugur-vars.mjs` im anderen Checkout an oder ersetzt es |
| `pnpm ugur vars client check <ordner>` | hier | ob die Kopie dort aktuell ist |
| `pnpm ugur vars token create <projekt> <stufe> <name> --local --apply` | hier | Lese-Token für diesen Rechner, direkt in `~/.ugur/vars-tokens.json` |
| `node tooling/ugur-vars.mjs run development -- <befehl>` | dort | startet den Befehl mit den Variablen der Stufe |
| `node tooling/ugur-vars.mjs names development` | dort | welche Namen die Stufe liefert, ohne Werte |

In CI kommt das Token aus `UGUR_VARS_TOKEN_<STUFE>`. Die Werte gibt es nur im gestarteten Prozess; eine `.env` entsteht nicht.

### Gleiche und abweichende Werte je Stufe

Jede Variable hat einen Namen und gilt für eine Stufe: `all` (überall gleich) oder `development`, `preview`, `production`. Ein Wert auf einer einzelnen Stufe geht dem Wert auf `all` vor. Daraus ergeben sich die drei üblichen Fälle, immer unter demselben Namen:

| Fall | So ablegen |
| --- | --- |
| Überall derselbe Wert | einmal auf `all` |
| Überall gleich, nur Produktion anders | auf `all` und zusätzlich auf `production` |
| Je Stufe ein eigener Wert | auf `development` und auf `production` (und `preview`, wenn Vorschauen ihn brauchen) |

`pnpm ugur vars ls <projekt>` zeigt je Name, woher jede Stufe ihren Wert nimmt. `pnpm ugur vars check <projekt>` meldet, was vergessen wurde: ein Name, der auf Dev liegt und auf Produktion fehlt (oder umgekehrt), und ein Testwert auf Produktion. Der Befehl endet dann mit Fehler und eignet sich als Schritt vor einem Release.

### Ein Wert für mehrere Projekte

Was mehrere Projekte gleich brauchen, etwa der Zugang zum Hosting, liegt einmal in einer Gruppe. Jedes Projekt, das sie einbindet, bekommt den Wert; ein eigener Wert des Projekts geht vor.

| Befehl | Wirkung |
| --- | --- |
| `pnpm ugur vars group ls [<gruppe>]` | Gruppen und ihre Projekte, oder die Namen in einer Gruppe |
| `pnpm ugur vars group create <gruppe> --apply` | Gruppe anlegen |
| `pnpm ugur vars group set <gruppe> <NAME> [<stufe>] [--plain]` | Wert per verdeckter Eingabe oder stdin |
| `pnpm ugur vars group attach <gruppe> <projekt …> --apply` | Projekte binden die Gruppe ein (`detach` löst sie) |

**Der Zugang zu Cloudflare** für alle Projekte im Plattformkonto liegt in der Gruppe `Cloudflare`: `CLOUDFLARE_ACCOUNT_ID` (plain) und `CLOUDFLARE_API_TOKEN`. Das Token bekommt nur *Account → Workers Scripts → Edit* für dieses Konto, damit ein Projekt nicht an Datenbanken oder DNS der Plattform kommt; es ist deshalb ein anderes als das Token, mit dem die Plattform sich selbst ausliefert. Die CLI probiert es bei Cloudflare aus, bevor sie es speichert. Ein neues Projekt braucht danach nur `attach` und `vault` in seiner `deploy.yml`.

### Zugänge für Maschinen

Ein Skript, ein Agent oder eine Auslieferung von Hand liest mit einem Lese-Token, das seinen Zweck nennt und auf Wunsch nur einzelne Namen sieht ([ADR 0080](../architecture/decisions/0080-machine-access-to-the-vault.md)).

| Befehl | Wirkung |
| --- | --- |
| `pnpm ugur vars token create <projekt> production "Auslieferung" --local --purpose deploy --only "CLOUDFLARE_*" --days 30 --apply` | Zugang nur für die Hoster-Zugänge der Produktion, auf diesem Rechner |
| `pnpm ugur vars token ls <projekt>` | alle Zugänge mit Zweck, Umfang und Warnung vor Ablauf |
| `pnpm ugur vars token renew <projekt> <id> --local --apply` | Nachfolger ausstellen und ablegen; der alte gilt noch 24 Stunden (`--grace 0`: endet sofort) |
| `pnpm ugur vars token revoke <projekt> <id> --apply` | sofort beenden |

Besteht der Verdacht, dass ein Token gesehen wurde: `renew … --grace 0`.

### Eigene Namen für GitHub-Umgebungen

Ein Lauf in GitHub Actions liest den Tresor mit GitHubs Signatur. Heißen die Umgebungen eines Projekts nicht `<app>-dev` und `<app>-production`, oder liefert es mit einer eigenen Workflow-Datei aus, erklärt es das im Block `environment.github` von `.github/platform.json` ([ADR 0079](../architecture/decisions/0079-vault-stage-from-environment-profile.md)). Produktion liest immer nur der Standard-Branch. `pnpm ugur env check` zeigt die Zuordnung.

### Variablen an Vercel weitergeben

Für Apps auf Vercel schreibt die Plattform die Variablen des Tresors in das Vercel-Projekt der App ([ADR 0077](../architecture/decisions/0077-variables-to-hosters.md)). Voraussetzung: Das Manifest nennt die App mit `target: vercel` und dem Vercel-Projekt, und im Tresor des Projekts (oder einer eingebundenen Gruppe) liegt `VERCEL_TOKEN`, für ein Team dazu `VERCEL_TEAM_ID`.

| Befehl | Wirkung |
| --- | --- |
| `pnpm ugur vars sync <projekt> [<stufe>]` | Trockenlauf: was je App gesetzt und entfernt würde, nur Namen |
| `pnpm ugur vars sync <projekt> [<stufe>] --apply` | schreibt es; entfernt bei Vercel nur, was die Plattform selbst gesetzt hat |
| `pnpm ugur vars sync <projekt> auto on [<stufe> …]` | die Plattform gibt Änderungen von selbst weiter (`auto off` schaltet es ab) |

`production` geht an Vercels Produktion, `development` an die Vorschau des Branches `dev`, `preview` an alle Vorschauen. Ein laufendes Deployment behält seine Werte bis zum nächsten.

### Den Schlüssel der Plattform wechseln

`PROVIDER_KEYS_SECRET` versiegelt die Schlüssel der Modellanbieter, die GitHub App, die GitHub-Anmeldung, die Tokens der Werkzeug-Server, den Schlüssel der Benachrichtigungen und den Tresor. Er wird nie von Hand ersetzt: Ein neuer Wert allein macht alles unlesbar. Der Wechsel läuft über vier Schritte ([ADR 0076](../architecture/decisions/0076-key-store-rotation.md)), Dev und Produktion zusammen, weil beide denselben Wert tragen.

| Schritt | Befehl | Wirkung |
| --- | --- | --- |
| 0 | `pnpm ugur vars backup now --apply` (je Stufe) | vorher eine Sicherung des Tresors |
| 1 | `pnpm ugur api keys begin --apply` | sichert den gültigen Schlüssel als `PROVIDER_KEYS_SECRET_PREVIOUS`, erzeugt einen neuen (Infisical prod und GitHub Actions) |
| 2 | API auf Dev und Produktion ausliefern | beide lesen mit beiden Schlüsseln und schreiben mit dem neuen |
| 3 | `pnpm ugur api keys rotate --stage dev --apply`, dann `--stage prod --apply` | versiegelt alles neu, was noch unter dem alten liegt; nennt nur Anzahlen |
| 4 | `pnpm ugur api keys finish --apply` | entfernt den vorherigen Schlüssel; lehnt ab, solange eine Stufe noch etwas unter ihm hält |

`pnpm ugur api keys status` zeigt jederzeit je Teil, wie viele Werte unter dem gültigen Schlüssel liegen, wie viele unter dem vorherigen und wie viele keiner öffnet. **Unlesbare Werte** heißen: Sie wurden unter einem Schlüssel versiegelt, den die API nicht mehr kennt. Den vorherigen Schlüssel dann nicht entfernen, bevor das geklärt ist.

Zwischen Schritt 1 und 4 ist nichts in Gefahr: Beide Schlüssel öffnen alles. Scheitert Schritt 1 mittendrin, gilt überall weiter der alte Schlüssel.

### Sicherungen des Tresors

Einmal am Tag schreibt die API je Mandant eine Sicherung aller Variablen in den Blob-Speicher (R2), versiegelt für den Schlüssel des Owners ([ADR 0075](../architecture/decisions/0075-vault-backups.md)). Die API kann sie nicht öffnen; das kann nur, wer Schlüsseldatei und Kennwort hat.

| Befehl | Wirkung |
| --- | --- |
| `pnpm ugur vars backup init --key <datei> --apply` | legt die Schlüsseldatei an, falls sie fehlt (fragt das Kennwort verdeckt ab), und hinterlegt ihren öffentlichen Schlüssel bei der API von `--stage`. Dieselbe Datei gilt für Dev und Produktion: einmal je Stufe ausführen |
| `pnpm ugur vars backup ls` | Sicherungen der Stufe und der Schlüssel, für den sie versiegelt sind |
| `pnpm ugur vars backup now --apply` | jetzt eine Sicherung schreiben |
| `pnpm ugur vars backup pull [<id>] --out <datei>` | versiegelte Kopie auf die Platte, für einen zweiten Ort außerhalb von Cloudflare |
| `pnpm ugur vars backup verify [<id>] --key <datei> [--file <sicherung>]` | öffnet eine Sicherung und vergleicht sie mit dem Tresor nach Name, Stufe und Fassung; zeigt nie einen Wert |
| `pnpm ugur vars backup restore [<id>] --key <datei> [--file <sicherung>] [--apply]` | setzt jeden Wert der Sicherung neu; ohne `--apply` nur die Liste der Schritte. Löscht nichts |

**Die Schlüsseldatei** liegt außerhalb jedes Repositories (die CLI lehnt einen Pfad im Repository ab), mit einer Kopie an einem zweiten sicheren Ort, das Kennwort im Passwortmanager. Ohne beides öffnet niemand eine Sicherung, auch die Plattform nicht.

**Nach einem Verlust** (Datenbank weg oder `PROVIDER_KEYS_SECRET` verloren): API mit neuem Secret und leerem Tresor ausliefern, Projekte anlegen, dann `pnpm ugur vars backup restore --key <datei> --apply`. Ist auch das Verzeichnis der Sicherungen weg, die Datei aus R2 holen (`pnpm exec wrangler r2 object get uguroezdamar/vault-backups/<stufe>/<mandant>/<name>.json --file <ziel> --remote`, im Dashboard unter R2 nach dem Präfix `vault-backups/` suchen) und mit `--file` zurückspielen. Lese-Tokens werden danach neu ausgestellt.

**Aufbewahrt** werden die neuesten 30 Sicherungen und die erste jedes der letzten 12 Monate.

## Rotation und Vorfälle

- Eigene Zufallswerte (`ADMIN_API_KEY`, `CONTACT_RATE_LIMIT_SECRET`, `CRON_SECRET`): `pnpm ugur secrets generate --rotate --apply`, je Stage, soweit dort deklariert. `CRON_SECRET` gilt nur für `prod`; nach einer Rotation muss `pnpm ugur hosting env --stage prod --apply` vor dem nächsten Cron-Aufruf ausgeführt werden.
- Datenbank: Passwort der Neon-Rolle in der Neon-Konsole zurücksetzen, danach `pnpm ugur db provision --apply --overwrite`.
- R2, Screenshot-Dienst und `REVALIDATE_SECRET`: Der Code nutzt sie seit [ADR 0019](../architecture/decisions/0019-content-from-git.md) nicht mehr; das Manifest führt sie als zurückgezogen. Das R2-Token im Cloudflare-Dashboard widerrufen und die Schlüssel mit `pnpm ugur secrets prune --apply` je Stage entfernen.
- Der frühere MongoDB-Atlas-Cluster existiert nicht mehr (Hostname löst nicht mehr auf). `MONGODB_URI` ist zurückgezogen; `secrets audit` meldet den Schlüssel, falls er wieder auftaucht.

## Hosting und CI

- **Hosting:** Die Laufzeitumgebung bei Vercel bekommt ihre Variablen aus Infisical über `pnpm ugur hosting env --stage <stage> --apply` ([ADR 0020](../architecture/decisions/0020-vercel-hosting.md)): `prod` in die Umgebung Production, `dev` in Preview, je App nur die Schlüssel, die sie liest. Nichts wird im Vercel-Dashboard von Hand gepflegt.
- **CI:** Lint, Typecheck, Tests und Build brauchen keine Secrets. Die Tests laufen gegen ein In-Memory-Postgres (PGlite) mit den echten Migrationen. Erst ein Deploy-Workflow bräuchte Zugriff; dann per GitHub-OIDC-Login bei Infisical, ohne gespeicherte Tokens.
- **Agenten-API (`apps/api`):** Ausnahme nach [ADR 0024](../architecture/decisions/0024-agent-platform-on-cloudflare.md). Das Backend liest seine Werte aus GitHub Actions, `api-deploy.yml` setzt sie als Worker-Secrets: `CLOUDFLARE_API_TOKEN`, `CLOUDFLARE_ACCOUNT_ID`, `GEMINI_API_KEY`, `AGENT_GITHUB_TOKEN` (Repository) und `API_SERVICE_TOKEN` (je GitHub-Environment `api-dev` bzw. `api-production`). Das Portal liest `API_URL` und denselben `API_SERVICE_TOKEN` aus Infisical (dev bzw. prod) und bekommt sie wie jede Portal-Variable über `pnpm ugur hosting env` nach Vercel. Setzen und Rotieren: `pnpm ugur api secrets --apply` (`--rotate` erneuert beide Tokens); nur `CLOUDFLARE_*` sind Pflicht für den Deploy. `PLATFORM_ADMIN_TOKEN` ist zurückgezogen und gelöscht.
