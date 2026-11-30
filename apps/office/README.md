# apps/office

Das Office ist die Arbeitsfläche mit den Agenten: 3D-Büro im Vollbild, Bereiche (Firma oder ein Projekt), Mitarbeiter-Einstellungen und alle Chats. Grundlage: [ADR 0039](../../docs/architecture/decisions/0039-office-as-own-app-on-workers.md), Bereiche: [ADR 0038](../../docs/architecture/decisions/0038-office-app-and-conversation-scope.md).

| Stufe | Adresse | Worker | Anmeldung über |
| --- | --- | --- | --- |
| dev (Branch `dev`) | https://office-dev.uguroezdamar.com | `uguroezdamar-office-dev` | Portal-Preview von `dev` |
| prod (Branch `main`) | https://office.uguroezdamar.com | `uguroezdamar-office` | https://portal.uguroezdamar.com |
| lokal | http://localhost:3102 | – | http://localhost:3101 |

## Aufbau

- `app/` ist nur Routing:
  - `(office)/`: geschützt durch die Office-Session. `/` ist das Büro; der Bereich ist `?project=<id>` und wird im Browser gewechselt, ohne Anfrage und ohne die 3D-Szene neu aufzubauen. `/chat` sind die Chats.
  - `auth/`: Login, Callback und Logout.
- `src/features/agents/world/` ist die Welt als reines TypeScript ohne React und Three.js ([ADR 0047](../../docs/architecture/decisions/0047-office-world-of-hex-rooms-and-browser-simulation.md)): Wabe und Räume (`hex`, `rooms`, `floorplan`), Möbel als Daten (`furniture/`), Wegfindung (`navigation`), Figur (`actor`), Pausen (`routine`) und `simulation`. `ui/world/` zeichnet sie in 3D (WebGPU, ein Durchgang) und 2D. Menschen: `ui/world/figure/` (`looks` Aussehen, `body` Netz, `skeleton` Gelenke, `poses` Haltung). Wände: `world/furniture/walls.ts`. Kamera: `CameraRig`, `CameraBar`.
  - Regel für die Bildrate: Was sich nie bewegt, kommt nach `Building` oder `Ground`; was sich bewegt, liest die Simulation in `useFrame` und setzt keinen React-Zustand.
  - Neuer Raum: Eintrag in `rooms.ts` (mit seinen drei Wänden) und `--room-<name>` in `globals.css`. Neues Möbelstück: eine Funktion in `furniture/`, im Raum eingetragen. Neue Handlung: `StationKind`, Posture in `simulation.ts`, Pose in `ui/world/figure/poses.ts`.
  - `/lab` zeigt die Welt lokal ohne API und Anmeldung.
- `src/features/agents/` enthält Büro, Tafel (`ui/board/`), Chat, Einstellungen, Queries und Server Actions.
- `src/adapters/agents-api.ts` ruft die API auf (Service-Token, nur serverseitig).
- `src/adapters/session*.ts` enthält die signierte Office-Session.
- Keine Datenbank, kein `@ugur/server`: Alle Daten kommen aus `apps/api`.

## Befehle

```bash
pnpm dev:office                                         # Portal :3101 und Office :3102 mit dev-Secrets
pnpm --filter @ugur/office typecheck
pnpm --filter @ugur/office exec opennextjs-cloudflare build   # Worker-Bundle; unter Windows nur in WSL
```

Ausgeliefert wird nur durch `.github/workflows/office-deploy.yml`, nie lokal: Die lokale Wrangler-Anmeldung ist nicht das Deploy-Konto.
