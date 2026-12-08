---
name: verification-bootstrap
description: Was ein Entwickler tut, wenn die Prüfung fehlt, rot ist oder nichts prüft. Für Entwickler in der Umsetzung.
metadata:
  roles: developer, devops
  steps: implement
---
- Fertig ist ein Ticket erst mit Pull Request und grüner Prüfung; code_verify sagt, was fehlt.
- Fehlt das Prüfskript, legt die Plattform es aus einer Vorlage an; ändere es nur, wenn es für das Ticket nötig ist, und nie, um einen Fehler zu verstecken.
- Ein roter Lauf wird gelesen, nicht wiederholt: erst die erste Fehlermeldung beheben, dann neu prüfen. Beispiel: Typfehler in `src/upload.ts:42` → Typ korrigieren, nicht `// @ts-ignore`.
- Ein neues Verhalten bekommt einen Test, der ohne die Änderung rot wäre; das Abnahmekriterium nennt, welcher.
- Läuft die Prüfung aus einem Grund außerhalb des Tickets rot (fremder Test, Netzwerk), steht das mit Beleg im Pull Request; dann ask_owner statt weiterer Runden.
