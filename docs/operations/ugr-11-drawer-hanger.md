# UGR-11: Ergebnisnotiz – Hänger nach Zuziehen der Menü-Schublade

## Ziel
Belegen, welche Codestelle den ~1 s Hänger nach dem Zuziehen einer Menü-Schublade auf dem iPhone verursacht (Code-Herleitung mit Dateipfad und Zeile; Messung nur noch Bestätigung).

## Ergebnis (Kern)
- **Ursache**: `apps/office/src/features/agents/ui/office/address.ts:75-77` – pushState + synchrone Listener im Schließ-Commit.
- **Kette**: stage-dialog.tsx:68 → StageWindow.tsx:31 → useDesk.ts:76 → useInspector.ts:15 → address.ts:75-77.
- **Leitfrage**: Nein – Abbau der Inhalte und Welt-Render liegen nicht im selben React-Commit; Inhalt bleibt in vaul gemountet, Welt bis ~560 ms gehalten.
- **Späterer Teil**: AgentOffice.tsx:87 (DRAWER_GONE_MS=560), :119 (useLinger), :123-126 (holdWorld); useLinger.ts:9-17; world/hold.ts:13-18. Welt läuft erst ~560 ms nach Zuziehen wieder an.

## Kandidaten (alle bestätigt/verworfen mit Zeilen)
- StageWindow.tsx:30-31/43
- stage-dialog.tsx:66-68/80
- StageBackdrop.tsx:143-155 (transition 152)
- drawer Overlay:33-47/41, Content:49-74
- useDesk.ts:75-76
- useInspector.ts:14-15
- OfficeWorld.tsx memo:102
- StageLayout.tsx world-Div:63
- InspectorDrawer.tsx:9-11
- menuFrame.ts:6-7/10
- BoardDialog.tsx memo:37
- ChatsDialog.tsx memo:35
- ProjectsDialog.tsx memo:38

## Messanleitung
Web Inspector am iPhone/Safari. Fenster ~0,5–1,0 s nach Loslassen prüfen. Gerät, iOS-/Safari-Version, dev-Commit-SHA und Zeitpunkt eintragen. Bei Widerspruch: Ticket mit Messwert zurück ans Team.

## Offen
- Ergebnisnotiz ins Ticket übernehmen (Plattform/QA).
- Ugurs Messung am iPhone als Bestätigung.
- PR-Beschreibung #65 aktualisieren (aktueller Stand: wartet auf Messung).
- Folgeticket vorgeschlagen (ohne ID, ADR 0054): Adress-/History-Schritt beim Schließen entkoppeln + Linger-Freigabe prüfen; UGR-12 startet erst danach.
