---
name: dependency-change
description: Pakete hinzufügen, anheben oder entfernen. Lesen, bevor package.json, ein Lockfile oder eine andere Abhängigkeitsdatei geändert wird.
metadata:
  roles: developer, devops
  steps: implement
  load: demand
---
- Ein neues Paket nur, wenn das Ticket es braucht und das Projekt es nicht schon kann: Suche zuerst, was vorhanden ist (repo_search_code, package.json).
- Schreibe die Version fest, wie das Projekt es tut; das Lockfile gehört in denselben Commit.
- Kannst du das Lockfile in deinem Lauf nicht erzeugen, ändere es nicht von Hand: Sag im Ergebnis, dass ein Rechner es erzeugen muss, oder frage mit ask_owner.
- Eine Abhängigkeit je Commit. Bei einer neuen Hauptversion suchst du jeden Aufruf des Pakets im Code und prüfst ihn.
- Nach der Änderung läuft code_verify über alles; ein roter Lauf wird behoben, nicht mit einer älteren Version versteckt, ohne es zu sagen.
- Vor dem Entfernen zeigt eine Suche, dass nichts das Paket mehr nutzt.
- Was du nicht prüfen kannst (Lizenz, Pflege, Skripte bei der Installation), steht als offene Frage im Pull Request. Nichts behaupten.
- Im Pull Request steht, wozu das Paket dient und was es ersetzt. Beispiel: „zod 4 statt eigener Prüfung in `validate.ts`; 14 Aufrufe umgestellt.“
