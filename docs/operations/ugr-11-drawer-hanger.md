# UGR-11 · Hänger nach dem Zuziehen einer Menü-Schublade (iPhone)

Zweck: Belegen, welche Codestelle die etwa eine Sekunde nach dem Zuziehen einer Menü-Schublade auf dem iPhone verursacht – aus dem Code hergeleitet, mit Dateipfad und Zeile. Diese Datei enthält die Herleitung, die Kandidatenbewertung und die Messanleitung für Ugurs Bestätigung am Gerät. Sie enthält keinen Messcode und keine Instrumentierung.

Bezug: `dev`-Commit `53f1657f18af2b5555c2f7b43d828f02f3205122` (Stand 05.12.2026, PR #66).

## Ergebnisnotiz (Ticket)

Ursache: `apps/office/src/features/agents/ui/office/address.ts:75-77` – `changeAddress` schreibt per `history.pushState` und benachrichtigt alle `useAddressValue`-Listener synchron im selben Task. Schließkette: `packages/ui/src/primitives/stage-dialog.tsx:66` (vaul meldet `onOpenChange(false)`) → `apps/office/src/ui/window/StageWindow.tsx:31` (`control.onClose()`) → `apps/office/src/features/agents/ui/office/useDesk.ts:77` (`setView("world")`) → `apps/office/src/features/agents/ui/inspector/useInspector.ts:14` (`changeAddress`) → `apps/office/src/features/agents/ui/office/address.ts:75-77`. Leitfrage: **nein** – die schwere Inhaltstruktur (Tafel-Liste, Filter, Chats) wird nicht im selben React-Commit abgebaut, und die Welt rendert nicht neu; der synchrone Adress-/History-Schritt ist der Block. Die Ursache liegt damit außerhalb der Schubladen-Animation. Eigenes Ticket vorgeschlagen: `Adress-/History-Schritt beim Schließen einer Menü-Schublade entkoppeln` (keine ID; entsteht im Planungslauf). `drawer-beheben` (UGR-12) startet erst danach. dev-Commit: `53f1657f18af2b5555c2f7b43d828f02f3205122`.

## Schließkette, Schritt für Schritt

1. **Drawer-Ereignis** – `packages/ui/src/primitives/stage-dialog.tsx:66`: Der Telefonpfad rendert den vaul-`Drawer` mit `modal={false}`. Zieht Ugur die Schublade zu, meldet vaul `onOpenChange(false)`.
2. **Sofortiger Close** – `apps/office/src/ui/window/StageWindow.tsx:30-31`: `open={control.state === "open"}`; `onOpenChange={(next) => (next ? undefined : control.onClose())}` ruft bei `false` sofort `control.onClose()` – vor jeder Animation.
3. **Adresswechsel** – `apps/office/src/features/agents/ui/office/useDesk.ts:76-77`: Im Telefonpfad (`!windowed`) ist der Zustand `view === id ? "open" : "closed"`, und `onClose: () => setView("world")`.
4. **History-Schritt** – `apps/office/src/features/agents/ui/inspector/useInspector.ts:13-19`: `setView("world")` löscht `view`/`thread` und ruft `changeAddress(..., { leave: true })`.
5. **Synchroner Block** – `apps/office/src/features/agents/ui/office/address.ts:58-77`: `changeAddress` baut die URL, ruft `window.history.pushState(null, "", next)` (Zeile 75) und benachrichtigt danach alle Listener synchron (`for (const listener of listeners) listener();`, Zeile 77). `useAddressValue` (Zeile 84-87) liest per `useSyncExternalStore`, React rendert deshalb im selben Task nach.

## Leitfrage

**Wird beim Schließen die gesamte schwere Inhaltstruktur (Tafel-Liste, Filter, Chats) im selben Frame abgebaut, während die Welt neu rendert?**

**Nein.** Im selben React-Commit liegt nur der Adress-/History-Schritt (oben, Schritt 4–5) plus die `control.state`-Umstellung auf `"closed"` (`useDesk.ts:76-77`). Der Abbau des Inhalts liegt nicht im selben Commit:

- `apps/office/src/ui/window/StageWindow.tsx:43` reicht `children` im Telefonpfad unverändert an `StageDialog` weiter.
- `packages/ui/src/primitives/stage-dialog.tsx:78` übergibt `children` an `DrawerContent`; `packages/ui/src/primitives/drawer.tsx:43-65` hat im `DrawerContent` keine `data-[state=closed]`-Ausblendung (nur `DrawerOverlay` hat `data-[state=closed]:animate-out`, Zeile 35). vaul hält den Inhalt während der Schließanimation gemountet und baut erst nach `DRAWER_MS = 500` (`apps/office/src/ui/menuFrame.ts:9`) ab.
- Die drei Menüs sind `memo` und übergeben ihre Inhalte unverändert: `BoardDialog.tsx:38` (`memo`), `ChatsDialog.tsx:44` (`memo`), `ProjectsDialog.tsx:41` (`memo`).
- Die Welt rendert nicht neu: `apps/office/src/features/agents/ui/hud/OfficeWorld.tsx:104` ist `memo`; `apps/office/src/features/agents/ui/hud/StageLayout.tsx:61` hält `world` dauerhaft gemountet.

## Kandidaten

1. **Telefonpfad `StageWindow.tsx`** – bestätigt als Auslöser, nicht als Ursache: `StageWindow.tsx:30-31` leitet `onOpenChange(false)` sofort an `control.onClose()` weiter; dort beginnt die Kette, es ist kein teurer Block.
2. **`stage-dialog.tsx` + `drawer.tsx`** – bestätigt als Ort, an dem der Inhalt während der Schließanimation gemountet bleibt; `DrawerContent` hat kein `data-[state=closed]`-Ausblenden (`drawer.tsx:43-65`). Als Ursache des 1-s-Hängers verworfen, weil der Abbau erst nach der 500-ms-Animation geschieht; der späte vaul-Unmount ist Messpunkt, nicht der synchrone Schließ-Commit.
3. **`useDesk.ts` / `setView("world")` / History** – **bestätigt als Ursache**: `useDesk.ts:77` → `useInspector.ts:14` → `address.ts:75-77` (`pushState` + synchrone Listener). Das ist der einzige synchrone, nicht animierte Block im Schließpfad.
4. **`world/`** – verworfen: `OfficeWorld.tsx:104` ist `memo`, `StageLayout.tsx:61` hält die Welt dauerhaft gemountet; die Props bleiben beim `view`-Wechsel referenziell stabil, es gibt keinen Render von `OfficeWorld`/`OfficeScene` im Schließ-Commit.
5. **`InspectorDrawer.tsx`** – verworfen für die Menü-Schublade: `LOW = 0.55`, `HIGH = 1`, `SNAPS = [LOW, HIGH]` (`InspectorDrawer.tsx:9-11`) betreffen nur den Inspector-Drawer, nicht die Menü-Schublade aus `StageDialog`.
6. **`menuFrame.ts`** – verworfen: `menuDrawer` (`menuFrame.ts:5-6`) setzt nur `--stage-edge`/`--stage-top`-Insets als CSS-Klassen; `DRAWER_MS = 500` (`menuFrame.ts:9`) ist die reine Schließanimation. Kein synchroner JS-Block.
7. **`StageBackdrop`** – verworfen: Im Telefonpfad rendert `StageDialog` keinen `StageBackdrop`; der Backdrop des Drawers ist `DrawerOverlay` (`drawer.tsx:27-40`) mit `data-[state=closed]:animate-out`/`fade-out-0`. `StageBackdrop` selbst (`stage-dialog.tsx:142-150`, `transition-opacity duration-300`) gehört zum Fenster-/Rechnerpfad und wird beim Zuziehen der Menü-Schublade nicht angetastet.

## Messanleitung zur Bestätigung (Ugur am Gerät, höchstens fünf Minuten)

### 1. Vorbereitung

1. iPhone per Kabel an den Mac anschließen.
2. iPhone: Einstellungen → Safari → Erweitert → **Web Inspector** = AN.
3. Mac: Safari → Einstellungen → Erweitert → **„Entwicklermenü in der Menüleiste anzeigen“** = AN.
4. Office im Safari am Gerät öffnen: lokal `pnpm dev:office` im Checkout oder die tatsächlich verwendete dev-URL; die verwendete URL im Ticket vermerken. (`office-dev.uguroezdamar.com` ist im Repo nicht als URL belegt; im Zweifel lokal messen.)

### 2. Aufnahme

1. Mac: **Entwickeln → [Gerätename] → office…** öffnen.
2. Tab **Timelines** wählen; **JavaScript & Events** und **Layout & Rendering** aktivieren.
3. Aufnahme starten, **Tafel** öffnen (Firma, ohne Projektfilter, damit viele Karten im Inhalt liegen), warten bis die Liste steht, Schublade am Griff nach unten zuziehen und Finger abheben, **2–3 s warten**, Aufnahme stoppen.
4. Mindestens 3 Wiederholungen mit der Tafel, je 1–2 mit **Chats** und **Projekte**.

Hinweis: Safari zeigt Long Tasks unter **„JavaScript & Events“**, nicht als eigenes Panel „Long Tasks“.

### 3. Metadaten und Ablage

- iPhone-Modell, iOS-Version, Safari-Version (Gerät), Safari-Version (Mac).
- Commit-SHA auf `dev` (`git rev-parse dev`) und Umgebung/URL.
- Datum und Uhrzeit.
- Export oder Fotos: Gesamt-Timeline mit markiertem längstem Balken und Detailansicht mit **„Heaviest Stack Trace“** (Dateipfade/Funktionsnamen lesbar). Ablage als `ugr-11-timeline-<lauf>-<menue>.<json|png>` am Ticket.

### 4. Was bestätigt oder widerlegt

- **Bestätigt die Herleitung:** Der längste Block liegt im Fenster `setView`/`changeAddress`/`pushState`/Listener; im selben Fenster erscheint **kein** Render von `OfficeWorld`/`OfficeScene`; der DOM-Abbau (`TaskBoard`/`TaskCard`, `BoardFilterMenu`, `ThreadList`/`Conversation`, `ProjectCard`) liegt erst nach der 500-ms-Schließanimation.
- **Widerlegt die Herleitung:** Der längste Block ist ein Render von `OfficeWorld`/`OfficeScene`/`FigureLabels` oder der Abbau der Inhalte liegt im selben Frame wie `setView`. Dann geht das Ticket mit diesem Messwert zurück an das Team.

## Umfang

- Nicht-Umfang: keine Behebung (Ticket `drawer-beheben`), kein Umbau der Optik, keine neue Bibliothek, keine Änderung an bestehenden Tickets, kein Messmittel im Repo.
