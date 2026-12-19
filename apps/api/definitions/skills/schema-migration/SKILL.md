---
name: schema-migration
description: Änderungen am Datenbankschema: Migration schreiben und auf leerer und bestehender Datenbank prüfen. Lesen, wenn ein Ticket Tabellen, Spalten, Indizes oder gespeicherte Daten ändert.
metadata:
  roles: developer, product-owner
  steps: implement, plan
  load: demand
---
- Jede Schemaänderung ist eine neue Migration; eine angewendete Migration wird nie geändert.
- Lies zuerst, wie das Projekt migriert (Ordner, Nummerierung, Befehl in package.json oder AGENTS.md), und folge genau diesem Weg.
- Die Migration läuft auf einer Datenbank mit Daten: eine neue Spalte hat einen Standardwert oder erlaubt NULL; NOT NULL erst nach dem Auffüllen.
- Zerstörendes in Schritten: erst hinzufügen und umstellen, in einem späteren Ticket entfernen. Beispiel: `email` → `contact_email`: Spalte anlegen, Werte kopieren, Code umstellen; `email` bleibt bis zum Folgeticket.
- Der alte Code läuft mit dem neuen Schema: Migration und Code dürfen in beiden Reihenfolgen ausgerollt werden.
- Ein Test zeigt die Änderung auf leerer Datenbank (alle Migrationen von null) und, wo Daten umziehen, mit einer Zeile im alten Zustand.
- In der Planung ist eine Schemaänderung ein eigenes Ticket vor dem, das sie nutzt, mit der Prüfaussage „läuft auf leerer und bestehender Datenbank“.
- Im Pull Request steht, was sich ändert, ob es rückgängig zu machen ist und was vor dem Ausliefern zu sichern wäre.
