# ADR 0067: Autopilot – die Plattform geht den nächsten Schritt selbst

- **Status:** angenommen, gebaut am 04.12.2026
- **Datum:** 04.12.2026
- **Bezug:** [ADR 0040](0040-platform-core-and-providers.md) (Autonomie, harte Grenzen), [ADR 0041](0041-initiatives-and-planning-lifecycle.md) (Vorhaben), [ADR 0059](0059-product-cycle-from-goal-to-merge.md) (Ziel, Rückblick, Kontingent), [Flow-Plan](../../product/flow-plan.md) (K3 Lagebild, FL1, FL4), [Orchestrierungsplan](../../product/orchestration-plan.md) (O6, O9)
- **Ändert:** ADR 0059, Abschnitt 6 („Plan freigeben: immer Owner“, E6) für Projekte mit eingeschaltetem Autopiloten; Flow-Plan FL4 (der Owner wählt immer selbst)

## Anlass

Der Owner am 04.12.2026, nach vier Tagen Arbeit: Es gibt mehrere Projekte, Sprints, Scrum und Rollen, aber nichts läuft von selbst. „Meine Aufgabe ist es nur, meinen Wunsch zu übermitteln.“ Daraus soll ein Plan werden und immer weiter, ohne dass er ständig bestätigt.

Der Stand auf `api-dev` am selben Tag (`GET /api/situation`):

| Projekt | Autonomie | Ziel | Was wartet |
| --- | --- | --- | --- |
| Repoan-CLI | Hoch | nein | Ziel-Entwurf wartet auf Freigabe |
| uguroezdamar.com | Ausgewogen | nein | Ziel-Entwurf wartet auf Freigabe, ein bereites Ticket |
| mein-neues-projekt | Maximal | nein | Ziel fehlt |
| video-studio | Hoch | nein | Ziel fehlt |
| albiononlinepro, viralsync.io | Manuell | nein | alles |

Kein Sprint lief. Das Lagebild (K3) rechnete für jedes Projekt den richtigen nächsten Schritt aus. Ausgeführt hat ihn niemand. Jedes Tor der Kette wartete auf einen Klick: Ziel freigeben, Plan freigeben, Entwurf freigeben, Rückblick annehmen, Rückfragen beantworten, Sprint starten, nächstes Vorhaben anlegen.

## Recherche (04.12.2026)

| Quelle | Kern | Übernahme |
| --- | --- | --- |
| Devin, [Interactive Planning](https://docs.devin.ai/work-with-devin/interactive-planning.md) | Der Plan läuft nach etwa 30 Sekunden ohne Einspruch weiter; Warten auf Freigabe ist die Ausnahme | Frist, danach der Vorschlag |
| Google Jules API, [approvePlan](https://developers.google.com/jules/api/reference/rest/v1alpha/sessions/approvePlan) | Pläne über die API sind standardmäßig freigegeben, Prüfung ist Opt-in | Freigabe als Einstellung je Projekt |
| Cloudflare Workflows, [waitForEvent](https://developers.cloudflare.com/workflows/examples/wait-for-event/) | Auf ein Ereignis warten, nach Ablauf der Frist die Standardhandlung | dasselbe Muster ohne neue Laufzeit |
| Factory, [Auto-Run](https://docs.factory.ai/cli/user-guides/auto-run) | Risikostufe je Befehl; hohe Risiken fragen auch auf der höchsten Stufe | harte Grenzen aus ADR 0040 bleiben |
| Anthropic, [Building effective agents](https://www.anthropic.com/engineering/building-effective-agents) | einfachste Lösung, Abbruchbedingungen, Grundwahrheit aus der Umgebung | Takt ohne Modell, Grenzen im Code |
| OpenAI Codex, [Automations](https://developers.openai.com/codex/app/automations) | Ergebnisse als Eingang, Läufe ohne Befund werden abgelegt | Protokoll statt Einzelmeldungen |
| Praxis zu Endlosschleifen | Obergrenzen außerhalb des Modells, Circuit Breaker nach N Fehlern, getesteter Not-Aus | Abschnitt „Grenzen“ |
| Cognition, [Multi-agents working](https://cognition.ai/blog/multi-agents-working) | mehrere Agenten liefern Einsicht, geschrieben wird einzeln | ein Schritt je Projekt und Takt |

Ein Umbau auf eine dauerhafte Workflow-Laufzeit (Cloudflare Workflows, Temporal, Inngest) wurde verworfen. Das Lagebild ist bereits ein deterministischer Zustand. Ein Takt, der ihn liest, eine Sperre nimmt und einen idempotenten Schritt ausführt, ist einfacher und braucht keine neue Schicht.

## Entscheidung

**Der Autopilot ist der Motor hinter dem Lagebild.** Er rechnet nichts Neues aus. Er nimmt je Projekt den ersten nächsten Schritt aus `situation`, den die Plattform an Ugurs Stelle gehen darf, und ruft dafür dieselbe Funktion auf wie Ugurs Klick.

### Was er tut

| Schritt im Lagebild | Was der Autopilot tut | Funktion |
| --- | --- | --- |
| Rückfragen offen | nach der Frist (Vorgabe 30 Minuten): Vorschlag, sonst erste Option, sonst „entscheide selbst nach PRODUCT.md“; der Schritt läuft mit den Antworten weiter | wie `POST /api/initiatives/:id/answers` |
| Ziel wartet auf Freigabe | freigeben (Pull Request mit `PRODUCT.md`); ein unbrauchbarer Entwurf geht zur Überarbeitung zurück | `approveGoal`, `reviseGoal` |
| Entwurf des Designers wartet | freigeben | `approveGate` |
| Plan wartet | freigeben: Issues, erster Sprint | `approvePlanning` |
| Rückblick mit Patch wartet | annehmen; passt der Patch nicht mehr, ohne Änderung weiter | `approveReview`, `skipReview` |
| Ablauf hängt (Fehler, keine Frage) | einmal je sechs Stunden erneut versuchen | `retryWorkflow` |
| Sprint geplant, keiner aktiv | starten | `startSprint` |
| Ticket bereit, nichts läuft | an das Team geben | `startDelivery` |
| Projekt ohne Ziel | Ziel und Bestandsaufnahme beim Product Owner starten | `startGoal` |
| Ziel da, nichts läuft, nichts geplant | Vorhaben „Nächster Meilenstein“: der Planer wählt den nächsten offenen Meilenstein aus `PRODUCT.md` | `createInitiative` |

### Was er nie tut

- **Ein Ticket abnehmen.** Das ist ein Merge und folgt der Autonomie (ab „Maximal“ mergt die Plattform nach grüner QA; nie im Repository der Plattform, nie bei geschützten Dateien).
- **Einzelne Freigaben von Werkzeugaufrufen erteilen.** Die Policy entscheidet sie: Abhängigkeiten ab „Maximal“; CI/CD, Release nach `main` und neue Repositories immer beim Owner.
- **Ein blockiertes Ticket lösen.**
- **Produktion ausliefern.**

### Grenzen

- **Schalter je Projekt** (`project_autopilot`), Vorgabe aus. Einschalten hebt die Autonomie auf mindestens „Hoch“, sonst würde jeder Commit weiter warten.
- **Ein Schritt je Projekt und Takt**, unter einer Sperre von drei Minuten (`lease_until`), damit Cron und Handstart nie doppelt handeln.
- **Neue Modellarbeit nur im Betriebsfenster** (ADR 0059, E4): Ziel und nächstes Vorhaben. Freigaben und Antworten laufen jederzeit; was danach ein Rechner tut, steuert weiter das Kontingent (Z2), was die Cloud tut, die Budgets (ADR 0053).
- **Höchstens zwei Vorhaben je Projekt und Tag** (einstellbar). War das letzte Vorhaben des Autopiloten leer, plant er nicht weiter: Das Ziel ist erreicht oder unklar.
- **Circuit Breaker:** drei Fehlschläge oder 40 Schritte in 24 Stunden halten den Autopiloten des Projekts an. Erneutes Einschalten löst die Pause.
- **Protokoll:** Jeder Schritt steht in `autopilot_log` und als Ereignis `autopilot` im Office.

### Takt

Der Autopilot läuft am Ende der Wartung alle 15 Minuten (`maintenance.ts`). Ein Durchgang ohne Projekt mit eingeschaltetem Autopiloten kostet eine Abfrage. Von Hand: `POST /api/autopilot/run` oder `pnpm ugur autopilot run`.

## Umsetzung

| Teil | Ort |
| --- | --- |
| Entscheidung, pur | `apps/api/src/work/autopilot-plan.ts` (`decide`) |
| Takt, Sperre, Protokoll, Circuit Breaker | `apps/api/src/work/autopilot.ts` (`runAutopilot`) |
| Schritte über die Engine | `apps/api/src/work/autopilot-moves.ts` |
| API | `GET /api/autopilot`, `PUT /api/projects/:id/autopilot`, `POST /api/autopilot/run` (`autopilot-routes.ts`) |
| Daten | Migration `0075_autopilot.sql`: `project_autopilot`, `autopilot_log`; Postgres-Baseline nachgezogen |
| Lagebild | `situation` nennt je Projekt `autopilot: on / off / paused` und bietet kein zweites Vorhaben an, solange eines geplant wird |
| Office | *Einstellungen → Berechtigungen → Autopilot je Projekt*: an, aus, Frist, Grund einer Pause, letzter Schritt |
| CLI | `pnpm ugur autopilot status / on <projekt or all> / off / run` |
| Beweis | `tests/autopilot.test.ts` (Wunsch → Rückfrage → Frist → Antwort → Plan → Freigabe → Sprint, ohne Klick; Circuit Breaker; Sperre; Betriebsfenster; leerer Plan), `tests/office-autopilot.test.tsx`; SQLite und Postgres |

Gefunden beim Bau: Das Lagebild bot „Neues Vorhaben planen“ an, während eine Planung lief. Behoben in `situation.ts`, weil sonst auch die Weiter-Karte den falschen Schritt empfahl.

## Folgen

- **Für den Owner:** Er schaltet den Autopiloten je Projekt ein und schreibt danach nur noch Wünsche. Er sieht im Office und mit `pnpm ugur autopilot`, was entschieden wurde, und greift ein, wo er will: Rückfragen innerhalb der Frist beantworten, Pläne zurückschicken, abschalten.
- **Kosten:** Freigaben kosten nichts. Neue Modellarbeit entsteht nur durch Ziel, Vorhaben und deren Abläufe, gedeckelt durch Vorhaben je Tag, Kontingent, Budget und Betriebsfenster.
- **Risiko:** Ein schwacher Plan wird ohne Prüfung durch den Owner umgesetzt. Dagegen stehen QA je Ticket, Merge nur nach Autonomie und der Rückblick je Sprint. Wer das nicht will, lässt den Autopiloten im Projekt aus.

## Nicht entschieden

- **Ereignisse statt Takt:** Heute dauert ein Schritt der Kette bis zu 15 Minuten. Der nächste Ausbau ruft den Autopiloten des Projekts direkt auf, wenn ein Ablauf auf `awaiting_acceptance` geht.
- **Tagesbericht (O9):** Was der Autopilot entschieden hat, steht im Protokoll. Ein täglicher Bericht je Projekt, mit einem Klick zum Zurücknehmen, folgt.
- **Meilensteine als Daten (Z5):** Der Planer liest den nächsten Meilenstein heute selbst aus `PRODUCT.md`. Eine Abdeckung je Kriterium ohne Modell folgt mit Z5.

## Rückprüfung

Neu entscheiden, wenn:
- in einem Projekt mit Autopilot zwei Sprints in Folge über 50 % Nacharbeit haben;
- der Owner mehr als einmal je Woche einen vom Autopiloten freigegebenen Plan zurücknimmt;
- Anthropic oder GitHub ein Muster für Freigaben durch Agenten dokumentieren, das die Policy ersetzen kann.
