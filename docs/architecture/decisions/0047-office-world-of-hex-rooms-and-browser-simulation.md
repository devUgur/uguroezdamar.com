# ADR 0047: Office-Welt aus Hex-Räumen, Simulation im Browser

- Status: accepted
- Datum: 2026-11-30
- Beteiligte: Projektverantwortlicher
- Ersetzt: [ADR 0025](0025-synchronisierte-agentenpraesenz.md), Entscheidungen 1 bis 4 und 8 bis 10 (Bewegung auf dem Server, gemeinsame Koordinaten, lokale Vorschau). Es gelten weiter: Kamera und Auswahl sind lokal, die Session ist Zugangsschranke, Ereignisse sind die Quelle der Tätigkeit, Nachträge 2 und 3 (nur senden, wenn jemand zuhört).

## Kontext

Im 3D-Büro liefen die Figuren unterschiedlich schnell, sprangen, standen ohne Aufgabe im Raum und saßen nicht immer am Platz, wenn sie arbeiteten. Einzelne Fehler wurden mehrfach behoben und kamen wieder. Die Ursachen lagen im Aufbau:

| Beobachtung | Ursache |
| --- | --- |
| Mal schnell, mal langsam | `localFallbackMotion` gab jedem Weg dieselbe Dauer (2,8 s), egal wie lang er war. Der Server hatte eine feste Geschwindigkeit; mit Nachtrag 1 (Durable-Objects-Kontingent) ersetzte die Browser-Formel ihn, und der alte Fehler war zurück |
| Sprünge | Zwei Wahrheiten für dieselbe Figur: Im Leerlauf galt die Formel des Browsers, bei Arbeit der Plan des Servers. Der Server plante ab einer Position, an der die Figur nie war |
| Steht mitten in der Arbeit auf | Jedes unbekannte Ereignis galt als „frei“. `agent_handoff` kommt direkt nach dem Start eines Schritts, `task_updated`, `code_verified` und `sandbox_run` mitten im Lauf |
| Arbeitet, aber nicht am Platz | Der Browser wertete alle Ereignisse aus, der Server nur einige. Bei Abweichung zeigte der Bildschirm Arbeit, während die Figur dem Plan für „frei“ folgte |
| Auftrag auf dem Rechner unsichtbar | `local_implementation` galt ebenfalls als „frei“ |
| Steht nur herum | Es gab keine Orte mit Bedeutung, nur zufällige Punkte; keine Wegfindung, also Wege durch Tische |
| Füße rutschen | Der Takt der Beine hing an der Uhr, nicht am Weg |

Die Koordinaten lagen doppelt in `apps/api` und `apps/office`. Jede Änderung an der Darstellung brauchte beide.

## Entscheidung

1. **Der Server weiß, wer was tut; der Browser zeigt, wo.** `OfficePresence` hält je Agent nur `activity`, `since` und `lastEventId`. Räume, Plätze, Wege und Pausen kennt nur `apps/office`. `GET /api/office/state` liefert keine Koordinaten mehr.
2. **Nur Ereignisse über die Tätigkeit ändern die Tätigkeit.** Eine Tabelle in `apps/api/src/office/activity.ts` und dieselbe in `apps/office/.../agentState.ts`; ein Test vergleicht beide. Jedes andere Ereignis lässt die Tätigkeit stehen. Zustände, die niemand beendet hat, verfallen in der Anzeige (Arbeit nach 60 Minuten, Fehler nach 30 Minuten, Warten nach 24 Stunden).
3. **Eine Simulation mit festem Zeitschritt** (`apps/office/src/features/agents/world/`, reines TypeScript ohne React und Three.js). Alle Figuren gehen immer mit `WALK_SPEED`. Eine Position ändert sich nur durch Gehen, deshalb kann nichts springen. Nach einer Lücke von mehr als 20 Sekunden (schlafender Tab) und bei `prefers-reduced-motion` stehen alle direkt an ihrem Ziel.
4. **Orte tragen die Bedeutung.** Drei Regeln gelten jederzeit und sind getestet:
   - Wer an einem Schreibtisch sitzt, arbeitet, wartet auf Freigabe oder ist gescheitert. Der Laptop öffnet sich erst, wenn die Figur sitzt.
   - Wer frei ist, macht Pause in der Lounge oder an einem Stehtisch im Forum: Kaffee holen und mitnehmen, Sofa, plaudern, Kicker, lesen. Nach der Arbeit zuerst Kaffee.
   - Wer am Forumstisch steht, übergibt. Auslöser ist `agent_handoff` mit `from` und `to`. Ein arbeitender Agent wird dafür nicht vom Platz geholt.
5. **Räume sind eine Wabe.** Forum in der Mitte, darum im Ring Leitung, Planung, Entwicklung, Serverraum, Prüfstand und Lounge; Nachbarn teilen eine Tür. Die Rolle bestimmt den Raum. Wer in seinem Raum keinen Platz findet, sitzt in der Entwicklung; ist auch die voll, wächst sie nach außen um eine Wabe. Jeder Raum hat eine Farbe (`--room-*` in `globals.css`); die Linie am Boden leuchtet, solange dort gearbeitet wird.
6. **Möbel sind Daten.** Ein Möbelstück beschreibt Aussehen, Standfläche, Plätze und bewegliche Teile an einer Stelle (`world/furniture/`). Wegfindung, Simulation, 3D und 2D lesen dieselbe Beschreibung. Ein neues Möbelstück ist eine Funktion und ein Eintrag im Raum.
7. **Rendering mit WebGPU** über `WebGPURenderer` von Three.js, der ohne WebGPU selbst auf WebGL 2 zurückfällt. Kein neues Paket: alles Nötige ist in `three` und `drei` enthalten. Einzelheiten im Nachtrag.
8. **Die 2D-Karte zeichnet dieselbe Simulation.** Es gibt keine eigene Bewegung für 2D und keine lokale Vorschau mehr.
9. **Leerlauf darf sichtbar sein** (Entscheidung des Owners vom 30.11.2026). Das ändert „Keine Bewegung ohne Ereignis“ im Masterplan: Pausen sind Stimmung, beanspruchen keine Aussage über Arbeit und kosten keinen Request. Seit Nachtrag 2 sind auch sie in jedem Browser gleich.

## Alternativen

- **Bewegung weiter auf dem Server:** braucht Wecker und Broadcasts (Durable-Objects-Kontingent) und doppelte Koordinaten.
- **Formel aus Uhrzeit und Agenten-ID in jedem Browser:** überall gleich, aber ohne Gedächtnis; jeder Wechsel der Tätigkeit wird ein Sprung.
- **Physik- oder Navigationsbibliothek:** für sieben Räume und wenige Figuren genügt ein Raster mit A*; jedes Paket wäre neuer Ballast.
- **GLTF-Modelle mit freier Lizenz:** verworfen mit der Freigabe der Gestaltung (E7, 30.11.2026). Eigene Möbel folgen dem Theme, haben Plätze und Standflächen und kosten keinen Download. Einzelne Modelle lassen sich später als weitere Teileform ergänzen.

## Konsequenzen

- Neue API und neues Office gehören zusammen ausgeliefert. Ein neues Office versteht auch den alten Schnappschuss; ein noch offener alter Tab muss neu geladen werden.
- `apps/api/src/office/layout.ts` und der Layout-Vergleich entfallen. Verglichen wird nur noch die Ereignistabelle.
- `/lab` zeigt die Welt lokal ohne API und Anmeldung, mit Knöpfen für Tätigkeiten und Übergaben. In Produktionsbuilds antwortet die Route mit 404.
- Arbeitsplätze aus Phase 2 (`seats`) ersetzen später die Zuordnung „Rolle → Raum“ in `world/rooms.ts`; der Rest bleibt.

## Verifikation

- `tests/office-world.test.ts`: ein Tempo bei 24, 60 und 144 Bildern, keine Sprünge, jeder Weg frei, jeder arbeitende Agent am eigenen Platz, kein freier Agent am Schreibtisch, Kaffee nach der Arbeit, Übergabe am Forumstisch, Anbau bei mehr Agenten.
- `tests/platform-seams.test.ts`: Präsenz ohne Koordinaten, ohne Wecker, Auftrag auf dem Rechner.
- Sichtprüfung auf `/lab` hell, dunkel, 2D und mit WebGL 2; im echten Office mit einem Lauf.

## Nachtrag 30.11.2026: Menschen, Wände, Kamera, ein Renderdurchgang

**Anlass:** Der Owner wünscht menschliche Figuren, warme Büroräume mit richtigen Wänden, eine bessere Kamera und flüssiges Bild. Die Messung auf seinem Laptop (Intel Iris Xe, 1600 × 1000, Entwicklungsmodus) gab ihm recht:

| | vorher | jetzt |
| --- | --- | --- |
| Bilder je Sekunde, ganzes Team läuft los | 42 | 60 |
| 99 % der Bilder in | 83 ms | 17 ms |
| Hänger über 50 ms in 15 s | 8 | 0 bis 1 |
| Kamera ziehen, drehen, zoomen | nicht gemessen | 17 ms, kein Ausreißer beim Ziehen und Zoomen |
| Renderdurchgänge je Bild | 19 | 1 |

**Entscheidung:**

- **Ein Durchgang.** Umgebungsverdeckung und Glühen als Bildeffekte entfallen. Der Schatten am Fuß von Möbeln und Wänden und die Lichtkreise der Lampen sind gemalt (`Ground.tsx`), weil sie sich nie bewegen. Die Schattenkarte der Sonne wird zu Beginn gezeichnet und behalten; Figuren haben einen weichen Fleck, alle in einem Aufruf.
- **React zeichnet die Szene nur** bei neuem Team, neuer Auswahl oder neuem Theme. Bewegung, Laptops, Beschriftung und Wände lesen die Simulation im eigenen Bildtakt. Jede Beschriftung hört nur auf ihren Agenten (`useCaption`).
- **Kein Ruck beim Losgehen:** Die Wegsuche nutzt wiederverwendete Felder, je Schritt geht höchstens einer los, und alle Materialien werden hinter dem Ladehinweis einmal gezeichnet.
- **Menschen statt Roboter.** Jede Figur ist ein Netz über einem Skelett (`ui/world/figure/`): Kopf mit Augen, Brauen, Mund und Wangen, acht Frisuren, sechs Outfits, fünf Hauttöne, Brille, Bart, Schal, Kopfhörer. Sie blinzeln, lächeln, sprechen, lachen, schauen traurig. Das Team hat feste Gesichter (`looks.ts`), neue Agenten bekommen eines aus ihrer ID.
- **Wände.** Außenwände mit Täfelung, Tapete in Raumfarbe, Fenstern mit Vorhängen, Bildern, Regalen, Pinnwand oder Ziegeln; zwischen Räumen Glas mit Holzportal. Was zwischen Kamera und Raum steht, versinkt, deshalb darf die Kamera ganz herum.
- **Kamera** (`CameraControls` aus `drei`): ziehen bewegt, rechte Taste oder zwei Finger drehen, Rad oder Finger zoomen zum Zeiger, Doppelklick fliegt in den Raum, dazu Knöpfe, Raumliste und Tasten (Pfeile oder WASD, Q und E, Plus und Minus, Pos1). Einem gewählten Agenten folgt sie, bis jemand sie übernimmt.
- **Alle Farben sind Tokens** (`--world-*`, `--room-*`, `--skin-*`, `--hair-*`, `--cloth-*` in `globals.css`), hell und dunkel.

**Verifikation:** `tests/office-figures.test.ts` (Aussehen, Skelett, Posen, Wände), `tests/office-world.test.ts`, Sichtprüfung auf `/lab` hell, dunkel, mobil, 2D und mit WebGL 2. Gestaltung vom Owner am 30.11.2026 freigegeben. Offen: das angemeldete Office mit einem echten Lauf und die Touch-Bedienung.

## Nachtrag 2, 30.11.2026: Neuladen ändert das Bild nicht

**Anlass:** Nach dem Neuladen standen pausierende Figuren woanders, weil jeder Browser den Leerlauf ab dem Moment des Ladens auslost.

**Änderung:**

- **Pausen aus der Uhr.** `PausePlan` (`world/routine.ts`) bestimmt aus Uhrzeit und Agenten-IDs, wer welche Minute wo verbringt, für das ganze Team. Wer zu arbeiten beginnt, verschiebt niemanden sonst.
- **Nachspielen beim Öffnen.** Die Simulation rechnet beim ersten Bild die letzte und die laufende Pause ungesehen nach (etwa 0,1 s, hinter dem Ladehinweis), mit Zeitschritten auf einem gemeinsamen Raster. Das gilt auch nach einem schlafenden Tab. Kein zusätzlicher Request.
- **Beginn einer Tätigkeit.** Der Schnappschuss trägt `since` (seit wann; 0, wenn unbekannt) und `seenAt` (zuletzt gehört). Spätere Ereignisse derselben Tätigkeit beginnen sie nicht neu; veraltet ist, wer lange nicht gehört wurde.
- **Neue Phasen** von `local_implementation`: `progress` heißt arbeitet, `lost` heißt frei.

**Grenze:** Eine Übergabe am Forumstisch, die vor dem Laden begann, wird nicht wiederholt. Zwei Geräte mit verstellter Uhr zeigen um diesen Abstand versetzte Wege.

**Verifikation:** `tests/office-world.test.ts` („same picture after every reload“), dazu zwei Browser und ein Neuladen auf `/lab`: gleiche Beschriftungen, 0,0 px Abstand.
