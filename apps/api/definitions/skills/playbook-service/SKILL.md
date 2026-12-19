---
name: playbook-service
description: Spielbuch für Dienste und CLIs ohne Oberfläche: Schnittstelle zuerst, Verträge als Tests. Für den Planer, wenn das Projekt ein Dienst ist.
metadata:
  roles: product-owner
  steps: plan
  profiles: service
---
- Das erste Ticket legt die Schnittstelle fest (Endpunkte oder Befehle mit Ein- und Ausgabe) und belegt sie mit einem Test, der den Vertrag prüft.
- Jedes weitere Ticket ist ein Endpunkt oder Befehl von der Eingabe bis zur Antwort. Beispiel: „`repoan scan <pfad>` gibt JSON mit files und languages aus“.
- Fehlerfälle gehören in die Abnahme: ungültige Eingabe, fehlende Rechte, Zeitüberschreitung, je mit erwartetem Code oder Exit-Status.
