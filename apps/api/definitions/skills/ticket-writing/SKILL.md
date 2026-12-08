---
name: ticket-writing
description: Tickets so schreiben, dass ein Entwickler ohne Rückfrage beginnt und eine Maschine die Abnahme prüft. Für den Planer im Schritt plan.
metadata:
  roles: product-owner
  steps: plan
---
- Titel als Ergebnis im Imperativ, höchstens zehn Wörter. Beispiel: „Upload zeigt Fortschritt und bricht bei 500 MB ab“.
- Beschreibung in vier Teilen: Ziel (ein Satz), Kontext (was es schon gibt, mit Pfad), Dateien (wo die Änderung hingehört), Test (welcher Test die Abnahme belegt).
- Abnahmekriterien als beobachtbares Verhalten, je eines prüfbar durch Test, Befehl oder Aufruf. Beispiel: „`npm test` enthält einen Test, der bei 501 MB den Fehler ‚Datei zu groß‘ erwartet“, nicht „Fehler werden gut behandelt“.
- Höchstens 5 Story Points; was größer ist, wird an einer Nutzergrenze geteilt, nicht an einer Schichtgrenze.
- areas so eng wie möglich (Ordner oder Datei), damit zwei Tickets nebeneinander laufen; dependsOn nur, wo ein Ticket das Ergebnis eines anderen liest.
- serves nennt Meilenstein und Kriterium (z. B. „M1.2 Schnitt per Zeitleiste“); ohne Ziel des Projekts den Satz aus Ugurs Wunsch, den das Ticket erfüllt.
