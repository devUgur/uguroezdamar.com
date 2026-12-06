# apps/office

Das Office ist die Arbeitsfläche mit den Agenten: 3D-Büro im Vollbild, Bereiche (Firma oder ein Projekt), Mitarbeiter-Einstellungen und alle Chats. Grundlage: [ADR 0039](../../docs/architecture/decisions/0039-office-as-own-app-on-workers.md), Bereiche: [ADR 0038](../../docs/architecture/decisions/0038-office-app-and-conversation-scope.md).

| Stufe | Adresse | Worker | Anmeldung über |
| --- | --- | --- | --- |
| dev (Branch `dev`) | https://office-dev.uguroezdamar.com | `uguroezdamar-office-dev` | Portal-Preview von `dev` |
| prod (Branch `main`) | https://office.uguroezdamar.com | `uguroezdamar-office` | https://portal.uguroezdamar.com |
| lokal | http://localhost:3102 | – | http://localhost:3101 |

## Aufbau

- `app/` ist nur Routing:
  - `(office)/`: geschützt durch die Office-Session. Rahmen und Büro liegen im Layout und bleiben bestehen: Die Welt wird je Besuch einmal gebaut und läuft hinter jedem Menü weiter. `/` ist das Büro; der Bereich ist `?project=<id>` und wird im Browser gewechselt, ohne Anfrage und ohne die 3D-Szene neu aufzubauen. Tafel, Projekte und Chats sind Menüs darüber (`?view=board|projects|chats`, ein Gespräch `&thread=<id>`), ohne Seitenwechsel; `/chat/…` leitet nur noch dorthin.
  - `(office)/settings/…`: die Einstellungen als Menü auf derselben Bühne (ADR 0050). Jede Seite ist ein Feature: `settings` (Rahmen, Menü, Übersicht), `projects`, `organization`, `autonomy`, `models`, `usage`, `machines`, `data`; „Darstellung & Konto“ liegt bei `agents`. Das Menü steht einmal in `settings/sections.ts`.
  - `auth/`: Login, Callback und Logout.
- `src/features/agents/world/` ist die Welt als reines TypeScript ohne React und Three.js ([ADR 0047](../../docs/architecture/decisions/0047-office-world-of-hex-rooms-and-browser-simulation.md)): Wabe und Räume (`hex`, `rooms`, `floorplan`), Möbel als Daten (`furniture/`), Wegfindung (`navigation`), Figur (`actor`), Pausen (`routine`) und `simulation`. `ui/world/` zeichnet sie in 3D (WebGPU, ein Durchgang) und 2D. Menschen: `ui/world/figure/` (`looks` Aussehen, `body` Netz, `skeleton` Gelenke, `poses` Haltung). Wände: `world/furniture/walls.ts`. Kamera: `CameraRig`, `framing` (Bildausschnitt), `cameraKeys`.
  - Regel für die Bildrate: Was sich nie bewegt, kommt nach `Building` oder `Ground`; was sich bewegt, liest die Simulation in `useFrame` und setzt keinen React-Zustand.
  - Neuer Raum: Eintrag in `rooms.ts` (mit seinen drei Wänden) und `--room-<name>` in `globals.css`. Neues Möbelstück: eine Funktion in `furniture/`, im Raum eingetragen. Neue Handlung: `StationKind`, Posture in `simulation.ts`, Pose in `ui/world/figure/poses.ts`.
  - `/lab` zeigt die Welt, `/lab/office` das ganze Office mit Beispielarbeit, lokal und ohne API und Anmeldung.
- Die Oberfläche liegt als Ebenen über der Welt (Stand 30.11.2026, Masterplan Abschnitt 7). `ui/shell/` ist der Rahmen aller Seiten mit einklappbarer Seitenleiste, `ui/hud/` die Bedienebene: `StageLayout` (Welt, Ebenen, ziehbarer Inspector), `TopBar` mit `TeamMenu` und `ViewMenu`, `PlacesMenu` und `CameraDock`, `OfficeWorld` als die Welt selbst. Die Tafel ist `ui/board/BoardDialog`.
  - Laden: Die Shader entstehen vorab mit `compileAsync`, erst dann laufen Frames; bis dahin zeigt die Karte dasselbe Büro. Porträts werden danach gezeichnet und im Browser behalten (`VERSION` in `usePortraits` erhöhen, wenn sich Figuren oder Farben ändern).
  - Was man mit einer Person tun kann, steht einmal in `hud/AgentActions` (Rechtsklick, Team-Menü, Inspector); ausgeführt wird es in `office/useOfficeActions`.
  - Regel: Keine Ebene hängt die Welt aus oder ändert ihre Größe, auch die Seitenleiste nicht: Die Welt ist so breit wie das Fenster. Was eine Ebene verdeckt, meldet sie über `insets`; die Kamera mittet darauf, ohne dass React etwas rendert.
  - Fenster: Projekte, Tafel und Chats sind Fenster auf der Bühne links vom Inspector (`src/ui/window`, `src/ui/stage`; die Einstellungen legen sich per Portal ebenso dorthin). Man zieht sie an der Titelleiste, ändert ihre Größe an Kanten und Ecken, dockt sie oben (ganze Bühne) oder seitlich (Hälfte) an und schließt, minimiert oder maximiert sie mit den drei Ampeln; das Menü der Titelleiste (auch Rechtsklick) stellt den Standard wieder her. Lage und Größe merkt sich der Browser je Fenster (`office-windows`). Mehrere sind gleichzeitig offen; welche offen, minimiert und vorn sind, hält `office/useDesk` (reine Regeln in `office/desk`), und `?view=` nennt das vordere, damit Links und Zurück weiter gelten. Minimierte Fenster warten in ihrem Knopf der oberen Leiste (Punkt darunter) und behalten ihren Inhalt. Auf dem Telefon bleibt es die Schublade von unten, eine zur Zeit, mit abgedunkelter Welt. Die untere Bedienreihe weicht, solange ein Fenster zu sehen ist.
  - Regel gegen Hänger: Niemand liest die ganze Adresse. `useAddressValue(name)` rendert nur, wenn sich dieser eine Wert ändert; unter den Einstellungen behält das Büro seine eigene Adresse. Menüs, Inspector und Eingabefeld sind `memo`, ihre Handler bleiben dieselben (`office/useEvent`). Ein geschlossenes Fenster baut seinen Inhalt nicht.
  - Ansicht, Beschriftung, Bildschärfe und Breite des Inspectors merkt sich der Browser (`stagePrefs`), die Seitenleiste ein Cookie. Bereich, Auswahl und Tafel stehen in der Adresse.
  - Die Porträts (`hud/portraits`) sind die Figuren der Welt, einmal je Farbschema klein gezeichnet.
- Projekte: Der Bereich (`?project=`) gilt für Büro, Tafel und Chats und wird überall über dasselbe Menü gewechselt (`ui/projects/ScopeChoices`; Seitenleiste, Kopfleiste, Eingabefeld). Jedes Projekt hat eine Farbe aus seiner Kennung (`ui/projects/tones`, Tokens `--project-1` bis `--project-8`), zu sehen an Figuren, Karten, Menüs und der Projektwand.
  - Die Projektwand (`ui/world/fixtures/ProjectWall`) hängt einmal, im ersten Entwicklungsraum. Mehr als acht Projekte laufen zeilenweise durch (`wallScroll`); ein gewähltes Projekt bleibt im Bild, bei reduzierter Bewegung steht die Liste. Ein Klick öffnet `ui/projects/ProjectsDialog` (`?view=projects`): Stand je Projekt und unter „Verbinden“ GitHub und Repositories.
  - „Verbinden“ ist `ConnectDesk` aus dem Feature `projects`; das Layout reicht es hinein, weil Features einander nicht importieren. GitHub ist die einzige Quelle; eine weitere wäre ein zweiter Block mit derselben `RepositoryList`.
- Arbeitsplätze (ADR 0048): `ui/office/seats.ts` macht aus `/api/seats` die Figuren der Entwicklung, eine je Rechner und eine für die Cloud; hinter allen steht derselbe Agent `developer`. Schild am Tisch: `ui/world/fixtures/Sign`, Ansicht: `ui/inspector/SeatView`.
- Grund für jedes Warten (ADR 0067, Nachtrag S2): Mit `/api/seats` kommt, warum jemand ohne Arbeit ist. Die API entscheidet, `ui/office/reasons.ts` wählt nur, wessen Grund eine Person zeigt: im Projektbereich den des Projekts, sonst den des Platzes für seinen Entwickler und den der Firma für alle anderen. Zu sehen an der freien Figur unter dem Zeiger (`ui/world/FigureLabels`), im Team-Menü und im Inspektor. Typen: `src/lib/wait.ts`.
- `src/features/agents/` enthält Büro, Tafel (`ui/board/`), Chat, Einstellungen, Queries und Server Actions.
- `src/ui/` sind die Bausteine der Einstellungen: `parts` (Seite, Block, Tabelle), `ActionForm` (Formular mit Rückmeldung, das Eingaben bei einem Fehler behält), `CopyBlock`.
- `src/adapters/viewer.ts`: `ownerAction` prüft in jeder Server Action Session und Owner und nennt der API genau einen Scope.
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
