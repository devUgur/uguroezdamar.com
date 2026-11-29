# Selbst hosten mit Docker

**Zweck:** Die Plattform läuft ohne Cloudflare und ohne Vercel: Postgres, die Agenten-API als Node-Host, das Portal und das Office. Entscheidung: [ADR 0045](../architecture/decisions/0045-agent-runtime-independent-of-durable-objects.md), Phase R4 der [Plattform-Migration](../architecture/platform-migration.md#p4-neu-zweite-runtime).

## Was läuft

| Dienst | Adresse | Inhalt |
| --- | --- | --- |
| `postgres` | `127.0.0.1:5433` | Postgres 17 mit zwei Datenbanken: `portal` (Drizzle, `packages/server`) und `agents` (Agenten-API) |
| `migrate` | – | wendet einmal die Portal-Migrationen an und beendet sich |
| `api` | `http://localhost:3103` | `apps/node-host` in der Betriebsart `cloud`. Das Schema der Agenten-API (`apps/api/migrations-postgres`) legt der Host beim ersten Start an |
| `portal` | `http://localhost:3101` | `apps/portal` mit `next start` |
| `office` | `http://localhost:3102` | `apps/office` mit `next start`; die Anmeldung läuft über das Portal |

Alle Ports sind nur auf diesem Rechner erreichbar. Die Dienste finden sich im Compose-Netz unter ihren Namen. Der Browser erreicht die API über `API_PUBLIC_URL` (`http://localhost:3103`) für die Live-Verbindung.

## Starten

Secrets liegen nie in einer Datei dieses Repositorys. Compose liest sie aus der Umgebung der Shell.

Mit Infisical, der Owner-Weg, nutzt du die Werte von `dev`. `PROVIDER_KEYS_SECRET` steht dort nicht (nur in `prod`); setze ihn vorher wie unten beschrieben:

```powershell
infisical run --env=dev -- docker compose -f deployments/docker/compose.yaml up --build
```

Ohne Infisical setzt du sie selbst:

```powershell
$env:API_SERVICE_TOKEN = node -e "console.log(require('crypto').randomBytes(24).toString('hex'))"
$env:ADMIN_API_KEY = node -e "console.log(require('crypto').randomBytes(24).toString('hex'))"
$env:PROVIDER_KEYS_SECRET = node -e "console.log(require('crypto').randomBytes(32).toString('base64url'))"
$env:DEEPSEEK_API_KEY = "<eigener Schlüssel>"
docker compose -f deployments/docker/compose.yaml up --build
```

**Werte:**
- **`API_SERVICE_TOKEN`:** Pflicht, mindestens 32 Zeichen. Portal und Office melden sich damit bei der API.
- **`ADMIN_API_KEY`:** Pflicht für das Portal.
- **Modellschlüssel:** `ANTHROPIC_API_KEY`, `OPENAI_API_KEY`, `DEEPSEEK_API_KEY`, `GEMINI_API_KEY`, `MISTRAL_API_KEY` und `OPENROUTER_API_KEY` sind optional. Schlüssel lassen sich auch im Portal eintragen.
- **`PROVIDER_KEYS_SECRET`:** Pflicht, ein fester Schlüssel für die im Portal hinterlegten Modellschlüssel. Erzeugen wie den Token oben. Geht er verloren, sind die Schlüssel unlesbar und müssen neu eingetragen werden.

## Erstes Admin-Konto

Das Portal braucht ein Owner-Konto. Lege es vom Rechner aus gegen das Compose-Postgres an:

```powershell
$env:DATABASE_URL_DIRECT = "postgres://postgres@127.0.0.1:5433/portal"; node tooling/cli/src/scripts/admin.ts create du@example.com
```

Das Passwort fragt der Befehl verdeckt ab.

## Erreichbar über Cloudflare Tunnel

Der Node-Host auf deinem Rechner wird über einen benannten Cloudflare Tunnel unter einer festen Adresse erreichbar, ohne offenen Port und ohne Kreditkarte. Tunnels sind im kostenlosen Plan enthalten. So ist er der Rückfall, wenn das Kontingent der Durable Objects knapp wird ([ADR 0045, Nachtrag](../architecture/decisions/0045-agent-runtime-independent-of-durable-objects.md#nachtrag-27112026-cloudflare-wieder-zuerst)).

**Eingerichtet am 29.11.2026, per CLI:**
- **Tunnel:** `agents-local`, ID `51d484a5-33af-45e8-a7be-35764c8892aa`, im Cloudflare-Konto mit der Zone `uguroezdamar.com`.
- **DNS:** `agents-local.uguroezdamar.com` ist ein CNAME auf den Tunnel, angelegt mit `cloudflared tunnel route dns`.
- **Anmeldung:** `cloudflared` für dieses Konto liegt in einem eigenen Ordner, `%USERPROFILE%\.cloudflared-uguroezdamar`, mit Zertifikat und Tunnel-Zugang. `~/.cloudflared` gehört zum ViralSync-Konto und bleibt unberührt; Befehle für uguroezdamar laufen deshalb immer mit diesem Ordner:
  ```powershell
  docker run --rm -v C:\Users\uoezd\.cloudflared-uguroezdamar:/home/nonroot/.cloudflared cloudflare/cloudflared:2026.11.2 tunnel info agents-local
  ```
- **Token:** `AGENTS_TUNNEL_TOKEN` in Infisical `dev`, vom Owner direkt aus der CLI übernommen, ohne Anzeige:
  ```powershell
  infisical secrets set "AGENTS_TUNNEL_TOKEN=$(docker run --rm -v C:\Users\uoezd\.cloudflared-uguroezdamar:/home/nonroot/.cloudflared cloudflare/cloudflared:2026.11.2 tunnel token agents-local)" --env=dev --projectId=97f16109-1b8c-40fa-8152-a698647f322f --domain=https://eu.infisical.com | Out-Null
  ```
- **Weiterleitung:** Der Tunnel leitet jede Anfrage an `http://api:3103` (`--url` in `compose.yaml`); sonst ist über ihn nichts von diesem Rechner erreichbar.

**Neu einrichten**, etwa auf einem anderen Rechner:
1. `tunnel login` mit dem eigenen Ordner; die Zone `uguroezdamar.com` im Browser freigeben.
2. `tunnel create agents-local` und `tunnel route dns agents-local agents-local.uguroezdamar.com`.
3. Den Token wie oben nach Infisical übernehmen.

**Starten:** Nur Postgres, API und Tunnel, ohne lokales Portal und Office. `PROVIDER_KEYS_SECRET` muss gesetzt sein, wie oben beschrieben.
- **Fester Wert:** Bleibt der Wert über Neustarts gleich, bleiben auch die im Portal hinterlegten Modellschlüssel lesbar.
- **Zufälliger Wert:** Für einen kurzen Rückfall reicht ein zufälliger Wert je Start.

```powershell
infisical run --env=dev -- docker compose -f deployments/docker/compose.yaml --profile tunnel up -d --build postgres api tunnel
```

**Prüfen:**

```powershell
curl.exe https://agents-local.uguroezdamar.com/api/health
```

Erwartet ist `{"ok":true,"env":"docker"}`. Ohne Service-Token antwortet jede andere Route mit 401.

**Umschalten:** Damit das gehostete Portal (Vercel-Preview) und das Office von dev mit dem Tunnel-Host sprechen, setzt du `API_URL` in Infisical `dev` auf `https://agents-local.uguroezdamar.com` und deployst beide neu; der Rückweg ist der alte Wert `https://api-dev.uguroezdamar.com`. Der Tunnel-Host hat seine eigene Datenbank: Er sieht nicht, was auf Cloudflare (D1) liegt, und umgekehrt. Ein gemeinsamer Stand kommt erst mit R6.

**Probelauf am 29.11.2026 über `agents-local.uguroezdamar.com`:**
- Vier Tunnelverbindungen (Frankfurt, Düsseldorf).
- `{"ok":true,"env":"docker"}` und 401 ohne Token.
- WebSocket mit dem Service-Token von `dev`: `hello`, `ping` und `pong`; ein Ticket wird beim zweiten Einsatz abgelehnt.
- Danach wieder heruntergefahren. Der Rückfall läuft nur, wenn er gestartet wird.

**Probelauf am 27.11.2026:** API-Image aus dem Commit-Stand hinter einem kurzlebigen Quick Tunnel (`trycloudflare.com`), danach wieder abgebaut. Über Cloudflares Netz kamen zurück:
- Health-Check
- 401 ohne Token
- WebSocket mit `hello`, `ping` und `pong`
- Ablehnung eines zweiten Einsatzes desselben Tickets

## Daten

- **Volume `postgres`:** Portal und Agenten, also Gespräche, Aufgaben, Ereignisse und Aufträge.
- **Volume `api-data`:** der eigene Kleinkram des Hosts: Einmal-Tickets, Caches, Büro- und Index-Actors.
- **Löschen:** `docker compose -f deployments/docker/compose.yaml down -v` löscht beides unwiderruflich.

## Was noch fehlt

- **Wissenssuche:** Die Volltextsuche funktioniert, Vektoren und Embeddings fehlen; sie kommen mit pgvector.
- **Workstation:** Es gibt keine Docker-Workstation für Agenten (ADR 0036); `code_verify` läuft über die CI.
- **Ein Host:** Ein zweiter API-Container würde dank Lease funktionieren, ist aber noch nicht erprobt (R5).
