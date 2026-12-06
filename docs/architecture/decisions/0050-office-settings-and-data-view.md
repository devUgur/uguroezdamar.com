# ADR 0050: Einstellungen im Office und Einblick in die Agenten-Datenbank

- **Status:** angenommen
- **Datum:** 30.11.2026
- **Bezug:** [ADR 0024](0024-agent-platform-on-cloudflare.md), [ADR 0033](0033-model-providers-and-tenant-keys.md), [ADR 0039](0039-office-as-own-app-on-workers.md), [ADR 0042](0042-hybrid-execution-nodes.md), [ADR 0045](0045-agent-runtime-independent-of-durable-objects.md), [ADR 0048](0048-seats-are-machines.md)

## Anlass

Wer mit den Agenten arbeitet, sitzt im Office. Modelle, Projekte, Limits, Rollen und Rechner ließen sich aber nur im Portal einstellen. Außerdem war von außen nicht zu sehen, ob und wo etwas gespeichert ist: Es gibt mehrere getrennte Datenbestände (dev, prod, lokal), und ein leeres Office sagt nicht, welcher davon gemeint ist.

## Entscheidung

1. **Alles, was die Entwicklung mit Agenten betrifft, ist im Office einstellbar** unter `/settings/…`: Darstellung, Mitarbeiter und Rollen, Autonomie, Projekte mit GitHub, Modelle und Schlüssel, Verbrauch und Limits, Rechner, Datenbank. Die Seiten liegen als Fenster über dem stehenden Büro; jede hat eine eigene Adresse.
2. **Das Office bleibt ohne Datenbank.** Jede Seite ist ein weiterer Client derselben Routen von `apps/api`, die auch das Portal nutzt. Es gibt keine zweite Wahrheit.
3. **Rechte wie bisher:** Ändern darf nur der Owner. Das Recht kommt beim Anmelden aus dem Portal (`canManage` in der signierten Session, ADR 0039) und wird in jeder Server Action geprüft; die API prüft zusätzlich den Scope. Entzogene Owner-Rechte wirken im Office damit spätestens nach Ablauf der Session (12 Stunden). Das galt schon für Autonomie und Mitarbeiter und gilt nun auch für Modellschlüssel, Projekte und Rechner.
4. **Einblick in die Datenbank:** `GET /api/data` zählt die Zeilen aller Tabellen, `GET /api/data/tables/:name` liest eine Tabelle seitenweise. Beides ist nur lesend und braucht den neuen Scope `data:read`, den nur das Office für den Owner setzt.
   - Die Tabellen stehen fest in `apps/api/src/data/catalog.ts`. Aus einer Anfrage wird nie SQL; es gibt keine freie Abfrage.
   - Zeilen anderer Mandanten werden nicht gelesen.
   - Spalten mit Schlüsseln, Hashes, Codes und Laufzeitwerten werden in der API durch eine Markierung ersetzt, auch wenn sie verschlüsselt sind.
   - Ein Test vergleicht den Katalog mit dem Schema: Eine neue Tabelle ohne Eintrag oder eine ungeschützte Geheimnis-Spalte schlägt fehl.
5. **Freigabe eines Rechners** geht auch im Office: `/settings/machines/link` hat denselben Pfad wie im Portal, der Befehl nennt mit `--portal` die Adresse des Office.
6. **Unschärfe über der Welt** ist nur erlaubt, solange die Welt steht. Tafel und Einstellungen halten das letzte Bild an; der Effekt kostet dann keine GPU-Zeit je Bild.
7. **Links überleben die Anmeldung:** Ohne Session liefert der Rahmen keine Daten, sondern schickt den Browser mit der ganzen Adresse über `/auth/login` zum Portal und zurück. Nötig für die Freigabe eines Rechners per Link.

## Nicht im Office

Konten und Einladungen (Team), Anfragen der Website und das öffentliche Portfolio bleiben im Portal: Sie gehören zur Website-Datenbank in Neon, nicht zu den Agenten.

## Folgen

- Das Portal behält seine Seiten. Was dort und im Office steht, ruft dieselben Routen; doppelt ist nur die Darstellung. Ob die Portal-Seiten entfallen, entscheidet der Owner, wenn er das Office abgenommen hat.
- Eine Zählung liest jede Zeile der Tabellen einmal. Sie läuft nur beim Öffnen der Seite, nicht im Hintergrund.

## Nachtrag (01.12.2026): Menüs auf einer Bühne

Die Welt steht hinter Tafel und Einstellungen nicht mehr still; der Owner will, dass alles weiterläuft. Die Unschärfe liegt dafür nur noch auf der Menüfläche und ist schwächer. Die Einstellungen behalten ihre Adressen, liegen aber wie Tafel, Projekte und Chats auf der Bühne links vom Inspector; Bereich und Auswahl des Büros bleiben dabei erhalten. Die Chats sind ein Menü (`?view=chats&thread=…`), die Seiten unter `/chat` leiten nur noch dorthin.
