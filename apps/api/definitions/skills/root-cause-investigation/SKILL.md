---
name: root-cause-investigation
description: Einen Fehler oder eine offene Frage untersuchen, bevor geändert oder geplant wird: Ursache mit Pfad, Zeile, Test oder Log belegen. Lesen bei Bugs, „funktioniert nicht“, „warum“ und unklarer Ursache.
metadata:
  roles: developer, product-owner, devops
  steps: implement, intake, plan, investigate
  load: demand
---
- Erst nachstellen oder nachlesen, dann ändern: was genau passiert, wo, und seit wann (letzte Commits und Pull Requests an der Stelle).
- Jede Aussage über die Ursache hat einen Beleg: Pfad und Zeile, Name eines Tests, eine Zeile aus Log oder CI. Ohne Beleg heißt sie Vermutung und steht so im Ergebnis.
- Folge dem falschen Wert bis dorthin, wo er entsteht, nicht nur bis dorthin, wo er auffällt. Beispiel: leere Liste im Board → `queries.ts:48` filtert nach `project_id`, die Route übergibt `null`.
- Gefunden ist die Ursache, wenn sie das Symptom ganz erklärt und ein Test sie zeigt: rot vor der Änderung, grün danach.
- Behebe die Ursache, nicht das Symptom: kein Abfangen des Fehlers, kein Sonderfall an der Ausgabe.
- In der Planung wird aus der Untersuchung ein Ticket mit der belegten Ursache; ist sie offen, ist das erste Ticket die Untersuchung.
- Findest du die Ursache nicht, steht im Ergebnis, was ausgeschlossen ist und was als Nächstes zu prüfen wäre. Nichts erfinden.
