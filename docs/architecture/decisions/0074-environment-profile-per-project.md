# ADR 0074: Umgebungsprofil je Projekt

- **Status:** gebaut bis U3 (Schema, Speicherung, Prüfbefehl); U4 bis U6 offen
- **Datum:** 14.12.2026
- **Beteiligte:** Projektverantwortlicher
- **Ergänzt:** [ADR 0063](0063-environments-and-urls-per-project.md) (Manifest `.github/platform.json`), [ADR 0064](0064-a-project-owns-repositories.md) (ein Projekt besitzt Repositories), [ADR 0065](0065-project-variables-vault.md) (Tresor), [ADR 0023](0023-cloudflare-dns-and-account-boundaries.md) (Konten)
- **Umsetzung:** Schritte U1 bis U6 unten

## Anlass

Der Owner am 14.12.2026:
- Ein Projekt ist nicht ein Repository. Ein Projekt kann mehrere Repositories haben, und die Infrastruktur muss projektbasiert arbeiten.
- ViralSync und die Plattform nutzen zwei verschiedene Umgebungen (eigenes Infisical-Projekt, eigenes Cloudflare-Konto). Das soll sich einheitlich verwalten lassen, und ein Projekt mit eigener Umgebung soll mit allen Angaben erfasst und verwendet werden können.

Auslöser war eine Auslieferung, die erst beim Ausführen scheiterte: Das Deploy-Werkzeug von ViralSync fand auf dem Rechner keine Anmeldung bei seinem Tresor. Vorher ließ sich nirgends ablesen, welchen Tresor und welches Konto ein Projekt braucht und ob der Rechner beides hat.

Stand davor:
- Das Projekt besitzt seit ADR 0064 mehrere Repositories (`project_repositories`). Gebaut ist P1; Manifest, Git-Spiegel und Agenten lesen bis P2 nur das primäre Repository.
- `.github/platform.json` nennt Apps und Adressen je Repository. `production.account` ist ein freier Name; der in ADR 0063 angekündigte Katalog der Konten ist nicht gebaut.
- Der Tresor der Plattform (ADR 0065) hält Variablen je Projekt und Stufe. ADR 0072 lehnt einen Infisical-Tresor je Projekt ab. Für Produkte mit eigener Kontogrenze (ADR 0022, ADR 0023) gab es im Modell keinen Ort für ihren eigenen Tresor.

## Entscheidung

### 1. Das Projekt ist die Einheit, das Repository nennt sein Projekt

`.github/platform.json` bekommt das Feld `project` mit dem Kürzel des Projekts (ADR 0062). Mehrere Repositories eines Projekts nennen dasselbe Kürzel. Ohne das Feld gilt ein Repository als Projekt mit einem Repository, wie bisher.

Die Zuordnung selbst bleibt in der Plattform (`project_repositories`). Das Feld macht sie im Repository sichtbar und prüfbar: Die Plattform zeigt das genannte Kürzel neben dem eigenen, die CLI fasst Checkouts mit demselben Kürzel zu einem Projekt zusammen.

### 2. Ein Umgebungsprofil je Projekt, im primären Repository

Der Block `environment` beschreibt, wie das Projekt betrieben wird. Er steht nur im primären Repository; die übrigen nennen nur `project` und ihre Apps.

```json
{
  "project": "VRL",
  "environment": {
    "mode": "own",
    "secrets": { "store": "infisical", "project": "<Projekt-ID>", "domain": "https://eu.infisical.com", "stages": { "dev": "dev", "production": "prod" } },
    "accounts": { "viralsync": { "provider": "cloudflare", "id": "<Konto-ID>", "credentials": "secrets" } },
    "deploy": "project"
  },
  "apps": [{ "id": "api", "kind": "api", "target": "cloudflare-workers", "production": { "domain": "api.viralsync.io", "account": "viralsync" } }]
}
```

- `mode`: `platform` oder `own`.
- `secrets`: der Tresor. `vault` ist der Tresor der Plattform; `infisical` nennt Projekt-ID, Domain und die Namen der Umgebungen im Tresor je Stufe.
- `accounts`: die Konten des Projekts mit Namen. `production.account` einer App muss einer dieser Namen sein, sobald das Profil Konten nennt. Damit ist der Katalog aus ADR 0063 je Projekt gebaut. `credentials` sagt, woher der Zugang auf einem Rechner kommt: `profile` (Wrangler-Profil am Checkout) oder `secrets` (aus dem Tresor des Projekts).
- `deploy`: `workflow` (der wiederverwendbare Workflow der Plattform) oder `project` (eigene Pipeline und Befehle des Projekts).

Das Profil enthält nur Adressen: Projekt-ID eines Tresors, Konto-ID, Namen. Nie einen Wert, ein Token oder einen Schlüssel. Unbekannte Felder werden abgelehnt.

### 3. Zwei Betriebsarten

| | `platform` | `own` |
| --- | --- | --- |
| Variablen | Tresor der Plattform (ADR 0065) | eigener Tresor des Projekts |
| Dev und Vorschau | Konto der Plattform (ADR 0063, UV2) | Konten des Projekts |
| Auslieferung | Workflow der Plattform | Pipeline des Projekts |
| Zugangsdaten bei der Plattform | ja, im Tresor | nein, nie |

Ein Projekt ohne Profil läuft als `platform`; das ist der Normalfall für neue Projekte aus der Projektfabrik. `own` ist für Produkte mit eigener Kontogrenze. Die Plattform erfasst deren Profil und beobachtet die Deployments über GitHub (ADR 0063, *Beobachten*), hält aber keine ihrer Zugangsdaten.

Das ändert ADR 0072 nicht: Die Plattform richtet weiterhin keinen Infisical-Tresor je Projekt ein. Sie nimmt nur zur Kenntnis, dass ein Produkt einen eigenen hat.

### 4. Gewollt, gespeichert, geprüft

- *Gewollt* steht im Repository (`.github/platform.json`), geprüft von `parseManifest`; dieselben Regeln als JSON Schema unter `/schemas/platform.json`.
- *Gespeichert* wird beim Lesen des Manifests: `project_manifests.project_key` und `project_manifests.environment` (Migration 0095). Ein kaputtes Manifest behält das letzte gültige Profil, wie es die Apps behält. `GET /api/projects/:id/environments` liefert `environment.profile` und ob es erklärt ist.
- *Geprüft* wird auf dem Rechner: `pnpm ugur env check [verzeichnis …]`. Jedes Verzeichnis ist ein Repository; gleiche Kürzel bilden ein Projekt. Der Befehl prüft je Projekt das Manifest jedes Repositories, dass das Profil nur einmal steht, den Zugriff auf den Tresor der gewünschten Stufe und die Konten. Er nennt Namen und Anzahlen, nie einen Wert, und endet mit Fehler, sobald eine Zeile nicht stimmt.

### 5. Neues Ziel `cloudflare-pages`

Apps auf Cloudflare Pages (bei ViralSync die Marketing- und die Doku-Seite) bekommen ein eigenes Ziel. Die Plattform beobachtet es; der Workflow der Plattform liefert weiter nur `cloudflare-workers` aus.

## Verworfen

- **Eine zweite Datei für das Profil.** Zwei Dateien je Repository wären zwei Wahrheiten; der Masterplan lässt das Manifest ohnehin zum Projektmanifest wachsen.
- **Das Profil nur im Office pflegen.** Was ein Projekt zum Betrieb braucht, gehört zum Code und wird im Pull Request geprüft (ADR 0063, *Gewollt im Repository*).
- **Die Zugangsdaten fremder Produkte in den Tresor der Plattform spiegeln.** Das hebt die Kontogrenze aus ADR 0023 auf und verdoppelt jeden Wert.
- **Das Profil in jedem Repository eines Projekts wiederholen.** Abweichungen wären unvermeidlich; der Prüfbefehl meldet es als Fehler.

## Folgen

- Migration 0095 ergänzt zwei Spalten; das Postgres-Schema ist neu erzeugt.
- Ein Manifest mit `project` oder `environment` ist für eine API vor diesem Stand ungültig (unbekanntes Feld). Reihenfolge deshalb: erst die API ausliefern, dann die Manifeste erweitern (U4).
- Der Typ `ProjectEnvironments` im Office kennt das Profil; eine Anzeige gibt es noch nicht (U5).
- `pnpm ugur env check` braucht für `infisical` die Infisical-CLI mit Anmeldung und für `credentials: profile` Wrangler im geprüften Checkout.

## Schritte

| Schritt | Inhalt | Stand |
| --- | --- | --- |
| U1 | Schema: `project`, `environment`, Ziel `cloudflare-pages`, JSON Schema | gebaut |
| U2 | Speicherung beim Lesen des Manifests, Ausgabe in der API | gebaut |
| U3 | `pnpm ugur env check` über mehrere Repositories | gebaut |
| U4 | Manifeste erweitern: Plattform (`UGR`), ViralSync (`VRL`), nach Auslieferung der API | offen |
| U5 | Office: Profil am Projekt anzeigen, abweichendes Kürzel melden | offen |
| U6 | Mit P2 aus ADR 0064: Manifeste aller Repositories eines Projekts lesen, `project` gegen die Zuordnung prüfen | offen |

## Offen

- Maschinenidentitäten je Projekt für Agenten und lokale Auslieferung, damit nichts an einer persönlichen Anmeldung hängt. Der Owner legt sie im Tresor des Produkts an; das Profil bekommt dafür bei Bedarf ein Feld.
- Vercel-Konten werden genannt, aber nicht geprüft.
- Der Tresor der Plattform wird im Prüfbefehl genannt, aber nicht abgefragt; das leistet `pnpm ugur vars`.

## Nachtrag vom 15.12.2026

Das Profil kennt zusätzlich den Block `github`: welche GitHub-Umgebung zu welcher Stufe des Tresors gehört und welche eigene Workflow-Datei ihn lesen darf ([ADR 0079](0079-vault-stage-from-environment-profile.md)).
