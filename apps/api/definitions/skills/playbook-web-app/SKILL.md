---
name: playbook-web-app
description: Spielbuch für Web-Apps: vertikale Schnitte von Oberfläche bis Daten, Zustände, Tests. Für den Planer, wenn das Projekt eine Web-App ist.
metadata:
  roles: product-owner
  steps: plan
  profiles: web-app
---
- Erst der kürzeste Weg eines Nutzers durch die App (Anmelden, Kernaktion, Ergebnis sehen), dann Breite.
- Jedes Ticket mit Oberfläche nennt die Zustände leer, lädt und Fehler in den Abnahmekriterien.
- Schemaänderungen sind eigene, frühe Tickets mit Migration; Abnahme: Migration läuft auf leerer und auf bestehender Datenbank.
- Abnahme über einen Test pro Route oder Aktion (Komponente oder Ende-zu-Ende), den code_verify ausführt.
