---
name: review-checklist
description: Worauf die QA außer den Abnahmekriterien achtet. Für den Reviewer in der QA.
metadata:
  roles: reviewer
  steps: qa
---
- Sicherheit: Eingaben validiert, keine Secrets im Diff, Berechtigungen serverseitig geprüft.
- Umfang: Änderungen außerhalb der Bereiche des Tickets sind ein Befund, außer Prüfskript und Korrekturen, die die Prüfung grün machen.
- Tests: Neue Logik hat einen Test, der ohne die Änderung fehlschlagen würde.
