# ADR 0080: Maschinen-Zugänge zum Tresor

- **Status:** gebaut am 15.12.2026 (API, CLI, Client, Tests); seit 14.12.2026 auf Dev ausgeliefert, Produktion folgt mit dem Release, im Office noch ohne Bedienung für Zweck, Umfang und Erneuern
- **Datum:** 15.12.2026
- **Beteiligte:** Projektverantwortlicher
- **Ergänzt:** [ADR 0065](0065-project-variables-vault.md) (Lese-Tokens), [ADR 0078](0078-vault-client-for-other-repositories.md) (Client)
- **Umsetzung:** Baustein B6 in [ViralSync in den Tresor der Plattform](../../product/viralsync-vault-plan.md), Abschnitt 9

## Anlass

Eine Auslieferung von Hand, ein Agent oder ein Skript auf einem Server braucht Variablen, ohne dass ein Mensch angemeldet ist. Bisher hing das an einer persönlichen Anmeldung, die abläuft. Die Lese-Tokens des Tresors sind dafür der richtige Baustein (ein Projekt, eine Stufe, mit Ablauf), ihnen fehlten aber drei Dinge: Man sah einem Token nicht an, wofür es ist; es las immer die ganze Stufe; und ein Wechsel hieß widerrufen und neu anlegen, also eine Lücke.

## Entscheidung

Ein Maschinen-Zugang ist ein Lese-Token mit drei Zusätzen. Es bleibt eine Tabelle und ein Weg hinein.

1. **Zweck** (`purpose`): `ci`, `deploy`, `agent` oder `local`. Er ändert nichts an den Rechten; er steht in der Liste und im Protokoll, damit klar ist, wer ein Token hält und was ein Widerruf trifft.
2. **Umfang** (`names`): eine Liste von Namen oder Anfängen mit `*` am Ende (`CLOUDFLARE_*`). Ein Zugang mit Umfang liest nur diese Namen; die anderen werden für ihn nicht einmal entschlüsselt. Ohne Umfang liest er die ganze Stufe wie bisher. Lässt sich ein gespeicherter Umfang nicht lesen, liest der Zugang nichts.
3. **Erneuern mit Übergang** (`POST …/variable-tokens/:id/renew`): Ein Nachfolger mit gleichem Namen, gleicher Stufe, gleichem Zweck und Umfang wird ausgestellt. Der Vorgänger gilt noch eine Frist weiter (Vorgabe 24 Stunden, höchstens 7 Tage, `0` beendet ihn sofort), nie länger, als er ohnehin gegolten hätte. Ein Token hat höchstens einen gültigen Nachfolger.
4. **Warnung vor Ablauf:** Die Antwort der API nennt, wann das Token abläuft. Der Client meldet es ab 14 Tagen vorher auf der Fehlerausgabe; `pnpm ugur vars token ls` zeigt es in der Liste.
5. **Die CLI legt ein Token dort ab, wo sein Halter es liest,** und zeigt es nie: als Actions-Secret (`--repo`) oder in der eigenen Token-Datei (`--local`). Schlägt das Ablegen fehl, wird das neue Token sofort widerrufen.

## Empfohlene Zugänge je Projekt

| Wer | Stufe | Zweck | Umfang | Gültigkeit |
| --- | --- | --- | --- | --- |
| Lokale Entwicklung | `development` | `local` | ganze Stufe | 90 Tage |
| CI außerhalb des Deploy-Ablaufs | `development` | `ci` | was die Tests brauchen | 90 Tage |
| Auslieferung von Hand | `production` | `deploy` | nur die Zugänge zum Hoster | 30 Tage |
| Agent | `development` | `agent` | was seine Aufgabe braucht | 30 Tage |

Der Deploy-Ablauf in GitHub Actions braucht keinen dieser Zugänge: Er liest mit GitHubs Signatur ([ADR 0079](0079-vault-stage-from-environment-profile.md)).

## Was es nicht ist

- **Kein Schreibzugang.** Auch ein Maschinen-Zugang liest nur.
- **Keine automatische Erneuerung.** Die Plattform kennt den Ort nicht, an dem ein Token liegt; erneuert wird mit einem Befehl, der es dort ablegt.

## Alternativen

- **Eigene Tabelle für Maschinen-Identitäten mit Rollen:** verworfen. Zwei Arten von Zugängen mit zwei Prüfwegen sind mehr Fläche für Fehler als drei Spalten.
- **Kurzlebige Tokens gegen ein langlebiges Geheimnis tauschen:** verworfen für jetzt. Es bräuchte doch wieder ein langlebiges Geheimnis beim Halter. Für GitHub Actions gibt es das Bessere schon (Signatur statt Geheimnis).

## Folgen

- Migration `0098_machine_access.sql`: Spalten `purpose`, `names`, `replaces` an `variable_tokens`.
- `deliver()` nimmt einen Filter; das Protokoll zählt, was geliefert wurde.
- Client-Fassung 2; Kopien in anderen Repositories sind damit veraltet (`pnpm ugur vars client check`).

## Schritte

| Schritt | Inhalt | Stand |
| --- | --- | --- |
| M1 | Zweck, Umfang, Erneuern in der API | gebaut |
| M2 | CLI: `--purpose`, `--only`, `token renew`, Warnung in `token ls` | gebaut |
| M3 | Client meldet den nahen Ablauf | gebaut |
| M4 | Ausliefern (Migration 0098) | Dev: 14.12.2026; Produktion offen (Release) |
| M5 | Office: Zweck und Umfang beim Anlegen, Erneuern, Warnung | offen |
| M6 | Erinnerung der Plattform vor Ablauf (Ereignis am Projekt) | offen |

## Rückprüfung

Neu entscheiden, wenn ein Zugang schreiben können soll oder wenn Halter außerhalb von GitHub eine eigene signierte Identität mitbringen (dann entfällt auch dort das Token).
