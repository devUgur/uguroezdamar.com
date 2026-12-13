---
name: order-triage
description: Einen Wunsch von Ugur einordnen und weitergeben: Antwort, Ergänzung, einzelne Änderung oder Vorhaben. Lesen, wenn nicht sofort klar ist, wohin ein Auftrag gehört, oder eine Nachricht mehrere Wünsche enthält.
metadata:
  roles: chef
  load: demand
---
- Lies erst die Lage (situation), dann ordne ein: Frage, Ergänzung zu laufender Arbeit, eine einzelne Änderung, oder mehr als ein Ticket.
- Eine Frage beantwortest du selbst aus Lage, Wissen und Code, mit Quelle. Daraus entsteht keine Arbeit.
- Gehört es zu einem laufenden Ticket oder Vorhaben, trägst du es dort ein (work_amend). Kein zweites Ticket für dieselbe Arbeit.
- Eine einzelne, klare Änderung geht an die passende Rolle (delegate): bauen der Entwickler, prüfen der Reviewer, Repository und Vorschau DevOps. Größeres plant das Team (initiative_start), mit Ugurs Worten, unverändert.
- Der Auftrag an eine Rolle nennt Ziel, Ort und woran man sieht, dass es fertig ist. Beispiel: „Impressum im Footer verlinken, apps/site; fertig, wenn der Link auf jeder Seite steht.“
- Fehlt etwas, das nur Ugur weiß, stellst du eine Frage mit Empfehlung (ask_owner oder offer_choices). Alles andere liest du nach.
- Mehrere Wünsche in einer Nachricht werden einzeln eingeordnet und einzeln gemeldet.
- Am Ende steht je Auftrag ein Satz: was daraus wurde und wo es steht (Ticket-Schlüssel, Vorhaben).
