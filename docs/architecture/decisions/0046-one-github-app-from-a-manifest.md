# ADR 0046: Eine GitHub App, angelegt aus einem Manifest

- Status: accepted (Owner, 29.11.2026)
- Datum: 2026-11-29
- Beteiligte: Projektverantwortlicher
- Ersetzt teilweise: [ADR 0031](0031-github-app-access.md) (Zugangsdaten aus Secrets, Token-Rückfall), [ADR 0035](0035-github-issue-and-project-sync.md) (eigene OAuth App für Projects V2)
- Ergänzt: [ADR 0032](0032-multi-tenant-github-connect.md) (Verbinden je Mandant), [ADR 0033](0033-model-providers-and-tenant-keys.md) (verschlüsselte Schlüssel in der Datenbank)

## Kontext

Beim ersten echten Durchstich ([Durchstich-Plan](../../product/durchstich-plan.md)) scheiterten die Issues mit 403. Die Suche nach der Ursache zeigte, wie verstreut die GitHub-Anbindung ist. Für eine Aufgabe gab es drei Zugänge:

| Zugang | Wo konfiguriert | Zustand am 29.11.2026 |
| --- | --- | --- |
| GitHub App (ADR 0031) | App-ID, privater Schlüssel und Webhook-Secret in GitHub Actions, von Hand angelegt | konfiguriert, aber **auf dem Konto nicht installiert** |
| Fine-grained Token `AGENT_GITHUB_TOKEN` | GitHub Actions | **stiller Rückfall** ohne Installation; ihm fehlt das Recht für Issues |
| OAuth App für Projects V2 (ADR 0035) | zwei Secrets je Stufe | zweite App, zweite Anmeldung |

Die Rechte standen nirgends im Repository, sondern nur in GitHubs Einstellungen. Ein Selbsthoster oder ein späterer SaaS-Betrieb hätte dieselbe Handarbeit vor sich.

## Entscheidung

1. **Eine App.** Die Plattform kennt genau eine GitHub App je Installation der Plattform. Es gibt keinen persönlichen Token und keine zweite OAuth App.
2. **Rechte im Code.** Name, Rechte, Ereignisse und Rückruf-Adressen stehen in `apps/api/src/github/manifest.ts`. Das ist die einzige Quelle. Daraus legt GitHub die App an (Manifest-Ablauf).
3. **Ein Klick zum Anlegen.** Im Portal: „GitHub App anlegen“ → GitHub zeigt die vorbefüllte App → bestätigen. Die API tauscht den Code gegen die Zugangsdaten und speichert sie **verschlüsselt in der Datenbank**, mit demselben Verfahren wie die Modellschlüssel (ADR 0033). Kein Kopieren in Infisical oder GitHub Actions.
4. **Ein Klick zum Verbinden.** Im Portal: „Mit GitHub verbinden“ → Repos wählen → bestätigen. Die App fragt dabei gleich die Benutzeranmeldung ab (`request_oauth_on_install`). Die API speichert die Installation je Mandant (ADR 0032) und den Benutzer-Zugang verschlüsselt.
   - Den **Installations-Zugang** nutzen die Agenten rund um die Uhr, als Bot, nur in den freigegebenen Repos.
   - Den **Benutzer-Zugang** braucht nur, was GitHub Bots verwehrt, etwa Projects V2 auf persönlichen Konten. Er wird automatisch erneuert.
5. **Ein Statusbild.** Das Portal zeigt:
   - ob die App existiert, wo sie installiert ist und ob die Benutzeranmeldung besteht;
   - **welche Rechte gegenüber dem Manifest fehlen**, mit Link zur Bestätigung bei GitHub.

   Ein fehlendes Recht zeigt sich dort, nicht erst als 403 mitten im Sprint.
6. **Übergang.** Bis die neue App angelegt ist, gelten die alten Secrets und der Token weiter.
   - Sobald eine App in der Datenbank steht, gewinnt sie, und **der Token-Rückfall entfällt**.
   - Danach löscht der Owner die alten Secrets, die alte App und die OAuth App.

**Rechte im Manifest:**
- **Repository:** Inhalt schreiben (Commits), Pull Requests schreiben, Issues schreiben, Workflows schreiben (CI-Dateien unter `.github/workflows`), Checks und Actions lesen (CI-Status), Metadaten lesen.
- **Ereignisse:** Installation, Repository-Auswahl, Issues, Pull Requests, Check-Suites.

## Folgen

**Positiv:**
- Einrichtung in zwei Klicks, auch für Selbsthoster und Kunden.
- Die Rechte sind versioniert und prüfbar.
- Ein fehlendes Recht wird angezeigt, bevor es einen Lauf bricht.
- Ein Zugang weniger zu rotieren.

**Negativ:**
- Die Zugangsdaten der App hängen am Datenbank-Schlüssel `PROVIDER_KEYS_SECRET`; geht er verloren, wird die App neu angelegt.
- Benutzer-Zugänge laufen ab und brauchen die Erneuerung.

**Was bleibt:** Für die Verschlüsselung gibt es genau einen Wurzel-Schlüssel (`PROVIDER_KEYS_SECRET`), verwaltet wie bisher.

## Umsetzung

| Schritt | Inhalt |
| --- | --- |
| G1 | Manifest in `github/manifest.ts`, Tabellen `github_app` und `github_user_tokens` (Migration), Anlegen per Manifest mit Rückruf und Umtausch, Zugangsdaten verschlüsselt; die Plattform liest die App zuerst aus der Datenbank |
| G2 | Verbinden mit Benutzeranmeldung im selben Rückruf; Statusbild mit fehlenden Rechten |
| G3 | Portal: Knöpfe „GitHub App anlegen“ und „Mit GitHub verbinden“, Statusbild |
| G4 | Token-Rückfall und OAuth App entfernen, sobald die neue App läuft; Doku und Manifest der Secrets bereinigen |

Stand 29.11.2026: G1 bis G3 umgesetzt (Panel `GithubAppPanel` auf `/projects`, Test `tests/github-app-manifest.test.ts`, auch in `pnpm test:pg`). G4 folgt, sobald die neue App installiert ist.
