# UGR-11 · Hänger nach dem Zuziehen einer Menü-Schublade (iPhone)

Zweck: Belegen, welche Codestelle die etwa eine Sekunde nach dem Zuziehen einer Menü-Schublade auf dem iPhone verursacht – aus dem Code hergeleitet, mit Dateipfad und Zeile. Diese Datei enthält die Herleitung, die Kandidatenbewertung, die Ergebnisnotiz und die Messanleitung für Ugurs Bestätigung am Gerät. Sie enthält keinen Messcode und keine Instrumentierung.

Bezug: `dev`-Commit `53f1657f18af2b5555c2f7b43d828f02f3205122` (Stand 05.12.2026). Alle Zeilenangaben beziehen sich auf diesen Commit.

## Ergebnisnotiz (Ticket)

Ursache: `apps/office/src/features/agents/ui/office/address.ts:75-77` – `changeAddress` ruft beim Schließen einer Menü-Schublade `history.pushState` auf (Zeile 75) und benachrichtigt alle `useAddressValue`-Listener synchron im selben Task (Zeile 77). Kette: `packages/ui/src/primitives/stage-dialog.tsx:68` (vaul meldet `onOpenChange(false)`) → `apps/office/src/ui/window/StageWindow.tsx:31` (`control.onClose()`) → `apps/office/src/features/agents/ui/office/useDesk.ts:76` (`setView("world")`) → `apps/office/src/features/agents/ui/inspector/useInspector.ts:15` (`changeAddress`) → `apps/office/src/features/agents/ui/office/address.ts:75-77`. Leitfrage: **nein** – Abbau der schweren Inhaltstruktur und Neuzeichnen der Welt liegen nicht im selben React-Commit; der Inhalt bleibt während vauls 500-ms-Animation gemountet, und die Welt bleibt über `apps/office/src/features/agents/ui/office/AgentOffice.tsx:87,119,123-126` (`DRAWER_GONE_MS = DRAWER_MS + 60` = 560 ms, `useLinger`, `holdWorld("menu", drawer)`) bis ~560 ms nach dem Zuziehen angehalten und läuft erst dann wieder an. Beide Teile liegen außerhalb der Schubladen-Animation. dev-Commit: `53f1657f18af2b5555c2f7b43d828f02f3205122`.

## Schließkette, Schritt für Schritt

1. **Drawer-Ereignis** – `packages/ui/src/primitives/stage-dialog.tsx:66-68`: Der Telefonpfad (`if (phone) {`, Zeile 66) rendert den vaul-`Drawer` mit `modal={false}` (Zeile 68). Zieht Ugur die Schublade zu, meldet vaul `onOpenChange(false)`.
2. **Sofortiger Close** – `apps/office/src/ui/window/StageWindow.tsx:30-31`: `open={control.state === "open"}` (Zeile 30); `onOpenChange={(next) => (next ? undefined : control.onClose())}` (Zeile 31) ruft bei `false` sofort `control.onClose()` – vor jeder Animation.
3. **Adresswechsel** – `apps/office/src/features/agents/ui/office/useDesk.ts:75-76`: Im Telefonpfad (`!windowed`) ist `state = view === id ? "open" : "closed"` (Zeile 75) und `onClose: () => setView("world")` (Zeile 76).
4. **History-Schritt** – `apps/office/src/features/agents/ui/inspector/useInspector.ts:14-15`: `setView("world")` (Zeile 14) löscht `view`/`thread` und ruft `changeAddress(..., { leave: true })` (Zeile 15).
5. **Synchroner Block** – `apps/office/src/features/agents/ui/office/address.ts:58-77`: `changeAddress` baut die URL, ruft `window.history.pushState(null, "", next)` (Zeile 75) und benachrichtigt danach alle Listener synchron (`for (const listener of listeners) listener();`, Zeile 77). `useAddressValue` (Zeile 84-87) liest per `useSyncExternalStore`, React rendert deshalb im selben Task nach.

## Leitfrage

**Wird beim Schließen die gesamte schwere Inhaltstruktur (Tafel-Liste, Filter, Chats) im selben Frame abgebaut, während die Welt neu rendert?**

**Nein.** Im selben React-Commit liegt nur der Adress-/History-Schritt (Schritte 4–5) plus die `control.state`-Umstellung auf `"closed"` (`useDesk.ts:75-76`). Der Abbau des Inhalts und ein Neuzeichnen der Welt liegen nicht im selben Commit:

- `apps/office/src/ui/window/StageWindow.tsx:43` reicht `children` im Telefonpfad unverändert an `StageDialog` weiter.
- `packages/ui/src/primitives/stage-dialog.tsx:80` übergibt `children` an `DrawerContent`; `packages/ui/src/primitives/drawer.tsx:49-74` hat im `DrawerContent` keine `data-[state=closed]`-Ausblendung (nur `DrawerOverlay` hat `data-[state=closed]:animate-out`, `drawer.tsx:41`). vaul hält den Inhalt während seiner Schließanimation (`DRAWER_MS = 500`, `apps/office/src/ui/menuFrame.ts:10`) gemountet.
- Die drei Menüs sind `memo` und übergeben ihre Inhalte unverändert: `BoardDialog.tsx:37`, `ChatsDialog.tsx:35`, `ProjectsDialog.tsx:38`.
- Die Welt rendert im Schließ-Commit nicht neu: `apps/office/src/features/agents/ui/hud/OfficeWorld.tsx:102` ist `memo`; `apps/office/src/features/agents/ui/hud/StageLayout.tsx:63` hält `world` dauerhaft gemountet.
- Der spätere Teil des ~1-s-Fensters ist das Linger-Ende: `apps/office/src/features/agents/ui/office/AgentOffice.tsx:87` (`DRAWER_GONE_MS = DRAWER_MS + 60`), `:119` (`drawer = useLinger(phone && (desk.visible || settings), DRAWER_GONE_MS)`), `:123-126` (`holdWorld("menu", drawer)`). `useLinger.ts:9-17` hält den Rückgabewert nach dem Ende von `desk.visible` noch 560 ms lang `true`; erst dann wird `holdWorld("menu", false)` gerufen und die Szene wieder freigegeben.

## Kandidaten

1. **Telefonpfad `StageWindow.tsx`** – bestätigt als Auslöser, nicht als Ursache: `StageWindow.tsx:30-31` leitet `onOpenChange(false)` sofort an `control.onClose()` weiter; dort beginnt die Kette, es ist kein teurer Block.
2. **`stage-dialog.tsx` + `drawer.tsx`** – bestätigt als Ort, an dem der Inhalt während der Schließanimation gemountet bleibt: `stage-dialog.tsx:66-68` (Telefonpfad, vaul-`Drawer`), `stage-dialog.tsx:80` (`{children}`), `drawer.tsx:49-74` (`DrawerContent` ohne `data-[state=closed]`-Ausblenden). Als Ursache des 1-s-Hängers verworfen: vaul hält den Inhalt nur für seine eigene 500-ms-Animation; der zusätzliche, spätere Freigabeschritt kommt aus `AgentOffice.tsx`, nicht aus dem Drawer.
3. **`useDesk.ts` / `setView("world")` / History** – **bestätigt als synchroner Block**: `useDesk.ts:76` → `useInspector.ts:15` → `address.ts:75-77` (`pushState` + synchrone Listener). Das ist der einzige synchrone, nicht animierte Block im Schließpfad (Long Task im Schließ-Commit).
4. **`world/`** – differenziert: Im Schließ-Commit **kein** Render (`OfficeWorld.tsx:102` `memo`, `StageLayout.tsx:63` hält `world` gemountet, `view` ist keine Prop von `OfficeWorld`). Der spätere Teil liegt in `AgentOffice.tsx:87,119,123-126` + `world/hold.ts:13-18`: `holdWorld("menu", drawer)` hält die Szene an, bis `useLinger` nach `DRAWER_GONE_MS = 560` ms (`DRAWER_MS + 60`) endet; erst dann läuft die 3D-Szene wieder an. Das ist der Messpunkt für das berichtete ~1-s-Fenster, nicht der Schließ-Commit.
5. **`InspectorDrawer.tsx`** – verworfen für die Menü-Schublade: `LOW = 0.55`, `HIGH = 1`, `SNAPS = [LOW, HIGH]` (`InspectorDrawer.tsx:9-11`) betreffen nur den Inspector-Drawer, nicht die Menü-Schublade aus `StageDialog`.
6. **`menuFrame.ts`** – verworfen: `menuDrawer` (`menuFrame.ts:6-7`) setzt nur `--stage-edge`/`--stage-top`-Insets als CSS-Klassen; `DRAWER_MS = 500` (`menuFrame.ts:10`) ist die reine Schließanimation. Kein synchroner JS-Block. Der verzögerte Abbau-/Freigabeschritt kommt nicht aus `DRAWER_MS`, sondern aus `DRAWER_GONE_MS` in `AgentOffice.tsx:87`.
7. **`StageBackdrop`** – verworfen: Im Telefonpfad rendert `StageDialog` keinen `StageBackdrop`; der Backdrop des Drawers ist `DrawerOverlay` (`drawer.tsx:33-47`) mit `data-[state=closed]:animate-out`/`fade-out-0` (`drawer.tsx:41`). `StageBackdrop` selbst (`stage-dialog.tsx:143-155`, `transition-opacity duration-300` in Zeile 152) gehört zum Fenster-/Rechnerpfad und wird beim Zuziehen der Menü-Schublade nicht angetastet.

## Vorgeschlagenes Folge-Ticket

- **Titel:** Adress-/History-Schritt beim Schließen einer Menü-Schublade entkoppeln und Welt-Freigabe (Linger) prüfen.
- **Umfang:** `address.ts:75-77` so ändern, dass `pushState` und die Listener-Benachrichtigung nicht mehr synchron im selben Task den Schließ-Commit blockieren; prüfen, ob das Wiederanlaufen der Szene am Linger-Ende (`AgentOffice.tsx:87,119,123-126`) zusätzlich entkoppelt werden muss.
- **Bezug auf UGR-12:** `drawer-beheben` (UGR-12) startet erst nach diesem Ticket, weil die Ursache außerhalb der Schubladen-Animation liegt (Adress-/History-Schritt und Welt-Freigabe).
- **Keine ID:** entsteht im Planungslauf; bis zur Freigabe nicht stabil (ADR 0054).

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

- **Bestätigt die Herleitung:** Der längste Block im Schließfenster liegt in `setView`/`changeAddress`/`pushState`/Listener; im selben Fenster erscheint **kein** Render von `OfficeWorld`/`OfficeScene`. Zusätzlich das Zeitfenster **~0,5–1,0 s nach dem Loslassen** prüfen: Dort enden vauls Schließanimation und das Linger (`DRAWER_GONE_MS = 560` ms, `holdWorld("menu", false)`); ein dort erscheinender Block ist das Wiederanlaufen der Szene, nicht der Schließ-Commit.
- **Widerlegt die Herleitung:** Der längste Block ist ein Render von `OfficeWorld`/`OfficeScene`/`FigureLabels` **im selben Frame wie `setView`**, oder der Abbau der Inhalte (`TaskBoard`/`TaskCard`, `BoardFilterMenu`, `ThreadList`/`Conversation`, `ProjectCard`) liegt im selben Frame wie `setView`. Dann geht das Ticket mit diesem Messwert zurück an das Team.

## Umfang

- Nicht-Umfang: keine Behebung (Ticket `drawer-beheben`), kein Umbau der Optik, keine neue Bibliothek, keine Änderung an bestehenden Tickets, kein Messmittel im Repo.
