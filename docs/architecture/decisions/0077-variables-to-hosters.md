# ADR 0077: Der Tresor gibt Variablen an Vercel weiter

- **Status:** gebaut am 14.12.2026 (API, Zeitplan, CLI, Tests gegen ein nachgebautes Vercel); seit 14.12.2026 auf Dev ausgeliefert, Produktion folgt mit dem Release und noch nie gegen das echte Vercel gelaufen
- **Datum:** 14.12.2026
- **Beteiligte:** Projektverantwortlicher
- **Entscheidet:** [ADR 0065](0065-project-variables-vault.md), Rückprüfung („wenn Werte an Hoster weitergegeben werden sollen“)
- **Ergänzt:** [ADR 0063](0063-environments-and-urls-per-project.md) (Apps und Ziele im Manifest), [ADR 0072](0072-project-factory-and-state-after-deployment.md) (Zugang zum Hoster liegt im Tresor)
- **Umsetzung:** Baustein B3 in [ViralSync in den Tresor der Plattform](../../product/viralsync-vault-plan.md), Abschnitt 9

## Anlass

Eine App auf Vercel wird mit den Variablen gebaut und betrieben, die ihr Vercel-Projekt trägt. Wer die Werte im Tresor pflegt, musste sie dort ein zweites Mal von Hand eintragen. Der Owner hat am 14.12.2026 entschieden, den Abgleich zu bauen, automatisiert und in der Cloud.

## Entscheidung

1. **Die API schreibt die Variablen einer Stufe in das Vercel-Projekt jeder App**, die im Manifest `target: vercel` und ein Vercel-Projekt nennt. Es läuft auf der Plattform, nicht auf einem Rechner.
2. **Wohin eine Stufe geht:**

   | Stufe im Tresor | bei Vercel |
   | --- | --- |
   | `production` | Ziel `production` |
   | `development` | Ziel `preview`, nur Branch `dev` |
   | `preview` | Ziel `preview`, alle Branches |

3. **Der Zugang liegt selbst im Tresor:** `VERCEL_TOKEN`, für ein Team-Projekt dazu `VERCEL_TEAM_ID`, am Projekt oder in einer Gruppe, die es einbindet. So teilt eine Gruppe „Vercel“ einen Zugang über mehrere Projekte. Zugänge zu Hostern (`VERCEL_TOKEN`, `VERCEL_TEAM_ID`, `CLOUDFLARE_API_TOKEN`, `CLOUDFLARE_ACCOUNT_ID`) werden nie als Variable der App weitergegeben.
4. **Art bei Vercel:** Was im Tresor `plain` ist oder `NEXT_PUBLIC_` heißt, wird lesbar abgelegt; alles andere als `sensitive`, bei Vercel also nur schreibbar.
5. **Die Plattform merkt sich je Name, was sie geschrieben hat** (`variable_sync_state`: App, Stufe, Name und ein Kennzeichen aus Zeile und Fassung, nie ein Wert). Daraus folgt:
   - Geschrieben wird nur, was neu ist oder sich im Tresor geändert hat.
   - **Entfernt wird bei Vercel nur, was die Plattform selbst geschrieben hat** und der Tresor für diese Stufe nicht mehr führt. Was jemand dort von Hand gesetzt hat, bleibt und wird als fremd genannt.
6. **Trockenlauf ist die Vorgabe.** Ohne `apply` nennt die Antwort je App, was gesetzt und entfernt würde; dafür wird kein Wert der App geöffnet.
7. **Automatisch nur, wo der Owner es einschaltet** (`variable_sync_settings`, je Projekt, mit den Stufen). Die Uhr der Plattform prüft dann, ob sich im Tresor etwas geändert hat, ohne einen Wert zu öffnen und ohne Vercel zu fragen, und gibt nur dann weiter.
8. **Protokoll:** Jeder Abgleich steht im Protokoll des Tresors (`sync`, mit Vercel-Projekt und Anzahlen) und als Ereignis am Projekt.

## Was es nicht ist

- **Kein neues Deployment.** Ein laufendes Deployment behält seine Werte; das nächste nimmt die neuen.
- **Kein Abgleich zurück.** Was bei Vercel von Hand geändert wird, kommt nicht in den Tresor. Ein Wert, den die Plattform geschrieben hat und den jemand bei Vercel überschreibt, wird erst beim nächsten Wechsel im Tresor wieder gleichgezogen; `sensitive` Werte lassen sich bei Vercel nicht zurücklesen und damit nicht vergleichen.
- **Nur Vercel.** Cloudflare Workers bekommen ihre Secrets bei der Auslieferung (ADR 0072), Pages ist nicht gebaut.

## Alternativen

- **Abgleich vom Rechner des Owners** (wie `pnpm ugur hosting env` für die Plattform selbst): verworfen als einziger Weg. Er hängt an einer Anmeldung auf einem Rechner und läuft nicht von selbst.
- **Werte bei Vercel als Quelle, Tresor nur Kopie:** verworfen. Der Tresor ist die eine Stelle mit Fassungen, Protokoll und Sicherung.
- **Alles bei Vercel entfernen, was der Tresor nicht kennt:** verworfen. Ein Abgleich, der fremde Werte löscht, bricht Projekte, die zum Teil von Hand eingerichtet sind.

## Folgen

- Migration `0097_variable_sync.sql`: `variable_sync_settings` und `variable_sync_state`; beide in `TENANT_SCOPED_TABLES` und im Datenkatalog.
- Routen mit `variables:write`: `GET|PUT /api/projects/:id/variable-sync` (Einstellung), `POST` (Plan, mit `apply` ausführen).
- Das ist die zweite Stelle neben dem Abbau der Projektfabrik, an der Werte die API verlassen. Der Wächter (`tests/api-variables-guard.test.ts`) verlangt, dass `variables/sync.ts` genau einen Aufruf nach außen hat und dass der nur `api.vercel.com` kennt.
- Ein Vercel-Token im Tresor ist ein mächtiger Zugang. Empfohlen: ein Token nur für das eine Team, mit Ablauf.

## Schritte

| Schritt | Inhalt | Stand |
| --- | --- | --- |
| H1 | Plan, Übertragung, Merken und Entfernen, Protokoll | gebaut |
| H2 | Automatik durch die Uhr | gebaut |
| H3 | CLI `pnpm ugur vars sync` | gebaut |
| H4 | Ausliefern (Migration 0097) | Dev: 14.12.2026; Produktion offen (Release) |
| H5 | Erster echter Lauf als Trockenlauf gegen ein Vercel-Projekt des Owners; die Aufrufe an Vercel sind bisher nur nachgebaut geprüft | offen, braucht ein Vercel-Token |
| H6 | Bedienung im Office | offen |

## Rückprüfung

Neu entscheiden, wenn ein zweiter Hoster dazukommt (dann wird aus dem einen Ziel eine Liste von Anbietern) oder wenn Werte auch zurück in den Tresor fließen sollen.
