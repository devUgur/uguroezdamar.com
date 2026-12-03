# ADR 0062: Projektkürzel, Ticketschlüssel und Nachverfolgung in Git

- **Status:** angenommen mit den Empfehlungen zu NV1 bis NV10 (Owner, 03.12.2026); N1 bis N5 und H1 gebaut. Entscheidungen NV1 bis NV13 im [Plan](../../product/traceability-plan.md), Abschnitt 12
- **Datum:** 03.12.2026
- **Beteiligte:** Projektverantwortlicher
- **Ergänzt:** [ADR 0026](0026-agent-work-management.md) (Aufgabenfluss), [ADR 0046](0046-one-github-app-from-a-manifest.md) (GitHub App), [ADR 0059](0059-product-cycle-from-goal-to-merge.md) (Produktzyklus)
- **Ändert nach Annahme:** [ADR 0035](0035-github-issue-and-project-sync.md), Punkt 2 („GitHub darf … keine Aufgabe auf Done setzen“)
- **Umsetzung:** [Nachverfolgbarkeit](../../product/traceability-plan.md), Schritte N1 bis N8

## Kontext

Der Owner am 03.12.2026:
- Jedes Projekt hat ein Kürzel, jedes Ticket eine Nummer.
- Ein Commit nennt sein Ticket, und das System erkennt daran, dass ein Ticket fertig ist.
- Je Projekt soll ein Commit-Graph wie in VS Code zeigen, welcher Commit wohin gehört.

Heute:
- Tickets haben nur UUIDs.
- Git-Daten werden nicht gespeichert. Der Webhook verwirft `pull_request` und `check_suite`.
- Ein vom Owner auf GitHub gemergter Pull Request lässt sein Ticket stehen.
- Statusänderungen sind als rohes SQL an acht Stellen verteilt.

## Entscheidung

1. **Schlüssel:**
   - `projects.key` mit 2 bis 6 Zeichen (`^[A-Z][A-Z0-9]{1,5}$`), eindeutig je Mandant. Alte Kürzel bleiben als Alias gültig.
   - `tasks.number` fortlaufend je Projekt über alle Arten, atomar über einen Zähler am Projekt vergeben, nie neu vergeben.
   - Angezeigt wird `KEY-N`.
2. **D1 bleibt führend** (ADR 0026). Git-Daten sind ein **Spiegel** in D1: Commits mit Eltern, Refs, Pull Requests, CI-Zustand, Deployments und die Verknüpfung Ticket ↔ Git-Objekt (`work_links`).
   - Diffs und E-Mail-Adressen werden nicht gespeichert. Diffs werden je SHA bei Bedarf geladen und gecacht.
3. **Füllen über Ereignisse, Uhr als Fangnetz:** Webhooks `push`, `pull_request`, `check_suite`, `deployment_status` (`push` meldet auch angelegte und gelöschte Refs, `create` und `delete` sind deshalb nicht nötig; Stand N3 im Plan). Dazu Nachladen beim Verbinden (begrenzt) und ein Abgleich der Branch-Köpfe im vorhandenen 15-Minuten-Cron.
4. **Bezüge** stehen in Branchname, Commit-Text, Git-Trailern (`Refs:`, `Closes:`), PR-Titel und PR-Text.
   - Ein reiner Parser erkennt nur Kürzel des Mandanten.
   - Für Agenten schreibt die Plattform Branch, Trailer und PR-Titel deterministisch, nicht das Modell.
5. **Alle Statusübergänge laufen durch eine Funktion** `transitionTask` mit Quelle (`owner`, `workflow`, `git`), Beleg und Ereignis. Ein Wächter-Test verbietet rohe Statusänderungen.
6. **Regeln aus Git ohne Modell** (R1 bis R9 im Plan):
   - Ein Branch startet ein Ticket.
   - Ein offener PR setzt es in Prüfung.
   - Ein **Merge oder Push in den Integrationsbranch mit schließendem Bezug schließt es, sobald die CI auf diesem Commit grün ist.**
   - Ein Revert öffnet es wieder.
   - Leitplanken:
     - Nachladen ändert keinen Status.
     - Die Hand des Owners gewinnt.
     - `blocked`, Vorhaben und Epics bleiben unberührt.
     - Jede Regel wirkt höchstens einmal je Ticket und SHA.
     - Eine Richtlinie je Projekt (`trace_policy`) kann Regeln abschalten.
7. **Nachtrag zu ADR 0035:**
   - Ein Issue setzt weiter keinen Status.
   - Ein Merge in den Integrationsbranch mit grüner CI ist eine Abnahme und darf `done` setzen.
8. **Ort im Code:**
   - Der Kern liegt in `apps/api/src/trace/`, nur über `SqlPort`, `KeyValuePort` und `fetch` (ADR 0040, ADR 0045). Kein Cloudflare-Code.
   - Die Oberfläche ist das Office-Feature `history` (Seite *Verlauf*) und der Block *Entwicklung* am Ticket. Das Portal zeigt nur das Kürzel.

## Alternativen

- **Ticketsystem auslagern (Jira, Linear, GitHub Projects):** verworfen. D1 ist führend (ADR 0026, 0035), und ein zweites System bräuchte eine Synchronisation in beide Richtungen.
- **GitHub-Issue-Nummer als Ticketnummer:** verworfen. Issues entstehen erst nach der Planfreigabe, nicht jedes Ticket hat eines, und die Nummer gilt nur je Repository.
- **Git-Daten bei jeder Anzeige live von GitHub:** verworfen. Ohne Spiegel gibt es keine Regeln, keine Filter über Tickets und keine Kennzahlen, und jede Ansicht kostet Ratenlimit.
- **Zuordnung durch ein Modell:** verworfen. Regeln sind testbar, kostenlos und erklärbar.
- **Conventional Commits als Pflicht:** verworfen. Der Schlüssel genügt für die Zuordnung; Typen helfen nur bei SemVer-Projekten.
- **Fertige Graph-Bibliothek:** verworfen. Die bekannten Pakete sind archiviert oder groß, und ein Spuren-Layout ist eine kleine, testbare reine Funktion.

## Folgen

- Migration `0059_traceability.sql` und das nachgezogene Postgres-Schema.
- Das Manifest der GitHub App ändert Ereignisse und Rechte (`deployments: read`, für den Check `checks: write`). Der Owner bestätigt das einmal auf GitHub.
- `webhook.ts` wird je Ereignis aufgeteilt; Signatur, Duplikate und Mandantenprüfung bleiben an einer Stelle.
- Der Branch der Agenten heißt künftig `agent/KEY-N-<slug>`. Laufende Branches nach altem Muster bleiben über die Ticket-ID des Laufs zugeordnet.
- Die Deploy-Workflows bekommen GitHub-Umgebungen, damit Deployments am Ticket sichtbar werden.

## Rückprüfung

Neu entscheiden, wenn eines davon eintritt:
- Ein Projekt braucht ein anderes Ticketsystem als führende Quelle.
- Der Spiegel überschreitet sichtbar die Grenzen von D1.
- GitHub bietet schließende Bezüge für beliebige Branches und Autolinks für Apps ohne Verwaltungsrecht an.
