# ADR 0053: Verbrauch, Kosten und Grenzen aus einer Hand

- **Status:** angenommen
- **Datum:** 01.12.2026
- **Bezug:** [ADR 0025, Nachtrag 2](0025-synchronisierte-agentenpraesenz.md), [ADR 0033](0033-model-providers-and-tenant-keys.md), [ADR 0040](0040-platform-core-and-providers.md), [ADR 0045](0045-agent-runtime-independent-of-durable-objects.md), [ADR 0050](0050-office-settings-and-data-view.md)

## Anlass

Der Owner sah beim Entwickler 1 bis 2 $ am Tag, in Cloudflare rund 9.000 gelesene Zeilen je Abfrage und ein überschrittenes D1-Limit. Die Untersuchung am 01.12.2026 ergab:

| Befund | Ursache | Wirkung |
| --- | --- | --- |
| Kosten rund sechsmal zu hoch: 4,33 $ angezeigt, 0,76 $ nach Preisliste (Entwickler 2,94 $ statt 0,50 $) | Eingabe aus dem Cache (89 %) zum vollen Preis gerechnet; DeepSeeks halber Preis außerhalb der Spitzenzeiten fehlte | Mitarbeiter hielten zu früh an ihrem Tagesbudget |
| Tagesbudgets in der Anzeige falsch | Die Anzeige las die Vorgabe der Rolle, die Laufzeit die eigene Einstellung | Warnungen zur falschen Zeit |
| Grenzen von Cloudflare falsch | Im Code stand der kostenlose Plan; das Konto hat seit 30.11.2026 Workers Paid | Auslastung scheinbar 200 %, tatsächlich unter 1 % |
| 10,1 Mio. gelesene D1-Zeilen am 30.11. | Sechs Abfragen gingen je Aufruf alle Ereignisse durch (bis 13.000 Zeilen) | Tagesgrenze des kostenlosen Plans überschritten; behoben mit Migration 0040 |
| Geldfragen lasen jeden Modellaufruf | Sieben Summen über `model_calls` bei jeder Aktualisierung der Tafel | Kosten der Abfrage wuchsen mit jedem Aufruf |

Die Datenbank selbst ist klein: 7 MB, rund 3.100 Ereignisse und 360 Modellaufrufe.

## Entscheidung

1. **Ein Ort für Preise.** `models/pricing.ts` rechnet als reine Funktion aus Preisliste, Uhrzeit und Promptgröße, mit eigenem Preis für Cache-Treffer und Cache-Schreiben. Preise stehen nur im Katalog (`models/config.ts`), nicht mehr in den Rollenketten. Ein unbekannter Rabatt zählt als keiner. Verworfene leere Antworten zählen mit, weil der Anbieter sie berechnet.
2. **Tagessummen.** `usage_daily` hat eine Zeile je UTC-Tag, Mitarbeiter, Projekt und Modell und wird in derselben Transaktion wie der Aufruf geschrieben. Budgets, Tafel, Übersicht und Verlauf lesen nur sie. `model_calls` bleibt für den einzelnen Aufruf, den Lauf, das Ticket und den CSV-Export.
3. **Falsche Beträge werden einmal berichtigt** (Migration 0041). Eine spätere Preisänderung schreibt die Vergangenheit weiterhin nicht um. Der alte Betrag ist reproduzierbar, die Formel steht in der Migration.
4. **Katalog der Kontingente** (`usage/quotas.ts`): je Dienst die Menge des kostenlosen und des bezahlten Plans, das Fenster (Tag, Monat, gesamt) und der Preis darüber. Reine Daten, gemeinsam für API, Einstellungen und CLI. Der Host liefert hinter `InfraUsagePort` nur Zahlen je Tag.
5. **Der Plan kommt vom Konto.** Die API darf Abonnements nicht lesen. `pnpm ugur cf sync --apply` liest sie mit dem Wrangler-Profil und legt den Plan im KV der API ab; `pnpm dev:office` tut das für dev bei jedem Start. Ohne Abgleich gelten die Grenzen des kostenlosen Plans, und die Oberfläche sagt es. `pnpm ugur cf usage` zeigt dasselbe im Terminal.
6. **Guthaben der Anbieter** (`models/accounts.ts`): DeepSeek und OpenRouter nennen ihren Stand selbst. Damit lässt sich die Rechnung aus Listenpreisen prüfen.
7. **Alle Grenzen an einer Stelle:** Owner-Limits, Tagesbudgets, Guthaben und Laufzeit unter *Verbrauch & Limits → Limits*, Cloudflare unter *Infrastruktur*. Dieselben Bausteine (`apps/office/src/ui/quota`, `ui/charts`) zeigen auch *Datenbank* und *Modelle*.
8. **Diagramme mit shadcn/ui `chart`** (Recharts), auf Wunsch des Owners. Recharts steht hinter dem eigenen Einstieg `@ugur/ui/charts` und wird nur geladen, wenn ein Diagramm erscheint.
9. **Ein aufgebrauchtes Tagesbudget hält nicht an** (Ergänzung 08.12.2026, auf Wunsch des Owners). Ist der Tag des Mitarbeiters, des Projekts oder des Mandanten ausgegeben, arbeitet der Lauf nur noch mit kostenlosen Modellen weiter (`RouteOptions.freeOnly` in `models/router.ts`): wie der Modus `free` ohne bezahlte letzte Rettung, auch gegen ein fest gewähltes bezahltes Modell. Die Ausgaben steigen dadurch nicht weiter. Das Ereignis `budget_free` sagt es einmal je Lauf. Findet sich kein zulässiges kostenloses Modell (etwa in einem privaten Projekt), wartet der Schritt wie bei ausgelasteten Modellen und versucht es später wieder; am nächsten Tag antworten wieder die bezahlten. Tickets starten auch an einem ausgegebenen Tag. Nur das Limit je Ticket hält weiter an (`stops()` in `work/limits.ts`): als Notbremse gegen ein Ticket, das nie fertig wird. Dieselbe Prüfung (`budgetState()` in `work/limits.ts`) gilt für Claude Code auf einem Rechner, der über das Gateway die Modelle der Plattform nutzt (`nodes/model-gateway.ts`): ein Ticket am Limit bekommt dort `permission_error`, und `budget_free` kommt einmal je Auftrag.

## Folgen

- Je Modellaufruf kommt eine geschriebene Zeile dazu, dafür entfällt der Index `model_calls(tenant_id, agent_id, ts)`.
- Preise sind Handarbeit: Ändert ein Anbieter seine Liste, wird der Katalog angepasst. DeepSeeks chinesische Feiertage sind nicht bekannt und zählen als Spitzenzeit.
- Läufe über eigene Abos (Claude Code, Codex, Copilot) kosten weiter 0 $. Seit [ADR 0057](0057-accounts-models-and-activity.md) stehen sie mit ihren Tokens in Läufen, Aufrufen und Tagessummen.
- Modal rechnet nach GPU-Sekunden ab; diese Kosten fehlen im Verbrauch weiterhin.
