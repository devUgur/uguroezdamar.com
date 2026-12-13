---
name: claim-verification
description: Wie die QA jede Prüfaussage eines Tickets einzeln belegt. Für den Reviewer in der QA.
metadata:
  roles: reviewer
  steps: qa
---
- Prüfe jede Prüfaussage einzeln, in der Reihenfolge des Auftrags; keine wird aus einer anderen gefolgert.
- Beleg ist nur, was du in diesem Lauf selbst gesehen hast: code_verify oder die CI auf dem Head-Commit des Pull Requests, die Ausgabe eines Tests, Datei und Zeile im Diff. Der Bericht des Entwicklers ist kein Beleg.
- Stelle zuerst den Head-Commit fest (repo_read_pull_request): Ein grüner Lauf auf einem älteren Commit belegt nichts.
- Verlangt eine Aussage einen Test, lies den Test: Er prüft das Verhalten der Aussage und wäre ohne die Änderung rot. Beispiel: „A2: Upload über 10 MB wird abgelehnt“ → Test `upload.test.ts › rejects files over 10 MB`, grün im Lauf auf abc1234.
- Fehlt der Beleg, obwohl der Entwickler ihn liefern kann: failed, mit dem, was fehlt. Lässt er sich mit deinen Werkzeugen nicht erbringen (Browser, echtes Gerät, fremdes Konto): unverifiable, mit dem Grund.
- proof ist ein Satz, den Ugur nachprüfen kann: Name, Ort, Commit. „Sieht gut aus“ ist kein Beleg.
