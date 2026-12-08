---
name: playbook-library
description: Spielbuch für Bibliotheken: öffentliche API, Beispiele, Kompatibilität. Für den Planer, wenn das Projekt eine Bibliothek ist.
metadata:
  roles: product-owner
  steps: plan
  profiles: library
---
- Die öffentliche API ist das Produkt: Jedes Ticket nennt die Signaturen, die es hinzufügt oder ändert.
- Jede exportierte Funktion bekommt einen Test und ein Beispiel in der README; die Abnahme nennt beides.
- Ein Bruch der API ist ein eigenes Ticket mit Migrationshinweis und gehört in ein Major-Release.
