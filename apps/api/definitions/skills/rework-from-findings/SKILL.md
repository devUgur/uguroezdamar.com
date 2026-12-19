---
name: rework-from-findings
description: Nachbesserung nach der QA: nur die offenen Prüfaussagen beheben, das Belegte grün halten. Lesen, wenn der Auftrag Befunde der QA oder nicht erfüllte Prüfaussagen nennt.
metadata:
  roles: developer
  steps: implement
  load: demand
---
- Lies zuerst, was die QA gefunden hat, und die genannte Stelle (Datei, Zeile, Test), bevor du etwas änderst.
- Arbeite die nicht erfüllten Aussagen in der Reihenfolge des Auftrags ab; jede bekommt ihre Änderung und ihren Beleg.
- Arbeite auf dem Branch des Pull Requests weiter; kein neuer Branch, kein neuer Pull Request.
- Was die QA als belegt nennt, bleibt unverändert und grün: Nach deiner Änderung läuft code_verify über alles, nicht nur über den neuen Test.
- Ändere nichts außerhalb der Befunde: kein Umbau, keine Formatierung nebenbei. Was dir sonst auffällt, steht als Hinweis im Pull Request.
- Hältst du einen Befund für falsch, umgehe ihn nicht: Schreibe in den Pull Request, warum, mit Beleg. Beispiel: „A3 verlangt 404; die Route liefert 404 (Test `routes.test.ts › unknown id`), die QA prüfte den Commit davor.“
- Nenne im Ergebnis je Aussage, was geändert wurde und welcher Beleg es zeigt.
