# UGR-11 · Messung: Hänger nach dem Zuziehen einer Menü-Schublade (iPhone)

Zweck: Belegen, welche Codestelle die etwa eine Sekunde nach dem Zuziehen einer Menü-Schublade auf dem iPhone verursacht – mit Messung, nicht mit Vermutung. Ergebnis ist eine Ergebnisnotiz im Ticket, kein Produktivcode. Diese Datei ist die Messanleitung und der Auswertungsrahmen; sie enthält keinen Messcode.

## Umfang

- Messanleitung für Ugur am Gerät (iPhone/Safari, Web Inspector am Mac).
- Auswertungsrahmen für den Entwickler (Trace/Bildschirmfotos deuten).
- Kandidatenliste mit Codepfad und Messkriterium.
- Leitfrage und Vorlage für die Ergebnisnotiz.
- Nicht-Umfang: keine Behebung (Ticket `drawer-beheben`), kein Umbau der Optik, keine neue Bibliothek, keine Änderung an bestehenden Tickets.

## Messanleitung (Ugur am Gerät)

### 1. Vorbereitung

1. iPhone per Kabel an den Mac anschließen.
2. Auf dem iPhone: Einstellungen → Safari → Erweitert → **Web Inspector** = AN.
3. Auf dem Mac: Safari → Einstellungen → Erweitert → **„Entwicklermenü in der Menüleiste anzeigen“** = AN.
4. Das Office in Safari am Gerät öffnen – die Umgebung, die auf dem zu notierenden dev-Commit läuft (lokal `pnpm dev:office` im Checkout oder die dev-Instanz `office-dev.uguroezdamar.com`). Anmelden und warten, bis die Welt steht.

### 2. Web Inspector öffnen

1. Am Mac: Menü **Entwickeln → [Gerätename] → office…** (die am Gerät geöffnete Seite).
2. Tab **Timelines** (Uhr-Symbol) wählen.
3. Oben die Spuren aktivieren:
   - **JavaScript & Events** – zeigt Main-Thread-Arbeit und Long Tasks.
   - **Layout & Rendering** – zeigt Layout-, Paint- und Composite-Phasen im selben Zeitstrahl.

### 3. Aufnahme

Je Lauf:

1. Aufnahmeknopf (roter Kreis) drücken.
2. Menü-Schublade öffnen: über die untere Leiste/Dock die **Tafel** öffnen (schwerster Inhalt: Filter + Aufgabenkarten). Warten, bis die Liste steht.
3. Die Schublade am Griff/Kopf nach unten zuziehen, bis sie einrastet; Finger abheben.
4. **2–3 s warten**, damit der Hänger vollständig im Zeitstrahl liegt, dann Aufnahme stoppen.
5. Mindestens **3 Wiederholungen** mit der Tafel; zusätzlich je 1–2 Aufnahmen mit **Chats** (offene Conversation) und **Projekte**.

Hinweis: Für die Tafel auf Unternehmensebene („Firma“, ohne Projektfilter) messen, damit möglichst viele Karten im Inhalt liegen.

### 4. Export / Fotos und Ablage

- Im Timelines-Tab den **Export**-Knopf verwenden und die Aufnahme als Datei sichern.
- Falls kein Export möglich ist, pro Aufnahme **Bildschirmfotos**:
  1. Gesamt-Timeline, längster roter Balken (Long Task) markiert.
  2. Detailansicht des Balkens mit **„Heaviest Stack Trace“** (unterer Bereich), sodass Dateipfade und Funktionsnamen lesbar sind.
- Ablage: Anhänge/Kommentare am Ticket UGR-11; Dateinamen `ugr-11-timeline-<lauf>-<menue>.<json|png>`.

### 5. Metadaten (ins Ticket)

- iPhone-Modell, iOS-Version, Safari-Version (Gerät), Safari-Version (Mac).
- Commit-SHA auf `dev` (`git rev-parse dev` im Checkout) und Umgebung (lokal `pnpm dev:office` oder dev-Instanz/URL).
- Datum und Uhrzeit der Aufnahme.

## Auswertungsrahmen (Entwickler, nach der Messung)

- **Zeitfenster:** vom Adresswechsel `view`→entfernt (im Stack sichtbar als `setView`/`changeAddress`) bis etwa 1,5 s danach.
- **Längster Block:** größter Long Task in diesem Fenster, in ms.
- **Was abgebaut wird:** im „Heaviest Stack Trace“ und in „Layout & Rendering“ (Remove/Detach) nach dem Unmount der Inhalte suchen: `TaskBoard`/`TaskCard`, `BoardFilterMenu`, `ThreadList`/`Conversation`, Inhalte des `ProjectsDialog`.
- **Was neu gezeichnet wird:** Paint/Layout-Einträge der Welt (`OfficeScene`/Canvas/WebGL, `FigureLabels`, `OfficeMap`) im Vergleich zu `StageBackdrop` (opacity-Transition) und der vaul-Transform des Drawers.

## Kandidaten (Codepfad → Messkriterium)

1. **Telefonpfad** `apps/office/src/ui/window/StageWindow.tsx` – `onOpenChange(false)` ruft sofort `control.onClose()`. Messkriterium: Liegt `setView("world")`/`changeAddress` im selben Task wie der Long Task?
2. **`packages/ui/src/primitives/stage-dialog.tsx` + `drawer.tsx`** – vaul-`Drawer` (`modal={false}`) ohne `data-[state=closed]`-Ausblenden im `DrawerContent`. Messkriterium: Wann unmountet vaul den Inhalt (DOM-Remove), und fällt der Unmount mit dem Long Task zusammen?
3. **`apps/office/src/features/agents/ui/office/useDesk.ts`** – `onClose: () => setView("world")` = History-/Adressschritt (`pushState` + Listener). Messkriterium: Anteil von `changeAddress` und der Listener-Benachrichtigung im Stack.
4. **`apps/office/src/features/agents/ui/world/`** – Welt neu rendern. Messkriterium: Erscheint ein Render von `OfficeWorld`/`OfficeScene`/`FigureLabels` im Flame Chart? (`OfficeWorld` ist `memo`; erwartet: nein.)
5. **`apps/office/src/features/agents/ui/hud/InspectorDrawer.tsx`** – Snap-Points `[0.55, 1]`. Messkriterium: Nur beim Zuziehen des Inspectors relevant; bei der Menü-Schublade verworfen, sofern nicht im Stack.
6. **`apps/office/src/ui/menuFrame.ts`** – `--stage-edge`/`--stage-top`-Insets. Messkriterium: reiner Layout-Anteil; verworfen, wenn kein nennenswerter Layout-/Paint-Anteil.
7. **`StageBackdrop`** (`packages/ui/src/primitives/stage-dialog.tsx`) – `transition-opacity duration-300`. Messkriterium: Paint-Anteil der opacity-Transition; verworfen, wenn klein.

## Leitfrage (zu beantworten)

Wird beim Schließen die gesamte schwere Inhaltstruktur (Tafel-Liste, Filter, Chats) im selben Frame abgebaut, während die Welt neu rendert? → **ja/nein**, mit Messwert belegt (Frame-Zeitpunkt + Long Task).

## Ergebnisnotiz (nach der Messung hier ausfüllen, dann ins Ticket)

- Gerät/iOS/Safari/Commit/Zeitpunkt: …
- Längster Block: … ms
- Verursachende Codestelle: … (Dateipfad)
- Im Zeitfenster abgebaut: … / neu gezeichnet: …
- Kandidaten: je bestätigt oder verworfen, mit Wert
- Leitfrage: ja/nein (Messwert)
- Ursache außerhalb der Schublade? → eigenes Ticket vorgeschlagen: …
