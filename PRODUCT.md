# uguroezdamar.com

## Zweck
Ugur betreibt auf uguroezdamar.com seine eigene KI-Entwicklungsfirma: Agenten planen, bauen, prüfen und liefern in seinen GitHub-Repositories, jede Handlung sichtbar und begrenzt im Office – und das öffentliche Portfolio belegt, was dabei entsteht.

## Nutzer
- Ugur als Owner: setzt das Ziel, gibt Plan und Merge frei, sieht im Office zu und greift ein.
- Später jeder Mandant (ADR 0032) mit eigenen Repositories, Modellen und Grenzen.
- Besucher der Website: Profil, Projektseiten, Blog, Kontakt.
Hauptablauf des Owners: Ziel → Vorhaben planen → Sprint → Ticket auf Rechner oder Cloud → Prüfung → Merge nach Freigabe.

## Erfolgskriterien
- Ein Vorhaben läuft vom Wunsch bis zum gemergten Ticket, ohne dass Ugur Code anfasst; seine Freigaben bleiben: Ziel, Plan, Merge.
- Jeder Lauf ist belegt: Platz, CLI, Modell, Tokens, Kosten und Dauer stehen in Gespräch, Protokoll und Verbrauch (ADR 0057).
- Zwei Tickets aus zwei Projekten laufen gleichzeitig auf zwei Rechnern, keines doppelt (`tests/scenario-two-machines.test.ts` grün und einmal auf dev bestätigt).
- Grenzen halten ohne Nachfrage: Tagesbudgets und Abo-Kontingent (`apps/api/src/work/limits.ts`), private Repositories nur bei Anbietern ohne Training (ADR 0033).
- `pnpm check` grün vor jedem Push; Doku im selben Commit (`tests/docs-drift.test.ts`).
- Portfolio: keine erfundenen Angaben, Drafts nicht öffentlich; CLS 0 und Lighthouse 97–98 auf den Kernrouten (Messung 21.10.2026, `PLAN.md`) halten.

## Nicht-Ziele
- Keine Komplettneuschreibung, kein Microservice-Split, keine neue Bibliothek oder Schicht ohne belegten Nutzen.
- Kein Merge nach `main` und kein Produktions-Deploy durch Agenten.
- Kein öffentliches SaaS-Angebot, solange ein Mandant (Ugur) nicht stabil läuft; Mandantenfähigkeit bleibt im Code.
- Keine Stimmen (ADR 0060) und keine Projektfabrik vor Meilenstein M3.
- `PLAN.md` wird nicht weiter als Fahrplan gepflegt; die Reihenfolge steht in `docs/product/office-master-plan.md` und hier.

## Leitplanken
- Immer: `AGENTS.md` des Ziel-Repositories lesen und befolgen; klein und nachvollziehbar ändern; Doku mitziehen; Tests dort ergänzen, wo Verhalten oder Risiko es verlangen.
- Erst fragen: Ziel und Plan freigeben, Merge, Schema-, Auth-, Deployment- und Publishing-Änderungen, neue Abhängigkeit oder Paket, Änderung an Autonomie, Budgets und Regeln der Plattform.
- Nie: Secrets ausgeben oder in Dateien, Logs und Antworten übernehmen; private Repositories an Anbieter mit `trainsOnData: true`; Projekte, Kunden, Zahlen oder Abschlüsse erfinden; `main` direkt beschreiben.

## Technik
- pnpm/Turborepo-Monorepo, TypeScript, Next.js App Router: `apps/site`, `apps/portal`, `apps/office`; `apps/api` als Cloudflare Worker, dessen Kern nur über Ports spricht (`apps/api/src/platform/ports.ts`, ADR 0040), `apps/node-host` als Node-24-Laufzeit (ADR 0045).
- `packages/server`, `packages/ui`, `packages/core` als Quellcode ohne Build (ADR 0017); Datenbankzugriff nur in `packages/server`, jede Schemaänderung mit Migration.
- Eine Umgebung zum Ansehen: `dev`. `main` nur per Pull Request von `dev` mit grüner CI.
- Entscheidungen als ADR mit Abschnitt „Rückprüfung“; Szenario-Tests mit simuliertem Rechner und GitHub statt Ausprobieren am lebenden System.

## Meilensteine

### M1: Zwei Rechner sind zwei Arbeitsplätze
- Ergebnis: Jeder gekoppelte Rechner erscheint als Arbeitsplatz mit eigenem Entwickler und dem Projekt seines Tickets; zwei Projekte laufen gleichzeitig.
- Abnahmekriterien: `tests/scenario-two-machines.test.ts` grün; auf dev ein echtes Ticket je Rechner gemergt; im Office zeigt jeder Platz Projekt und Ticket.
- Appetit: zwei Sprints.

### M2: Das Ziel steuert die Arbeit
- Ergebnis: Diese Datei ist freigegeben (`goal_sha` gesetzt), Vorhaben nennen ihren Meilenstein, und die Plattform schlägt aus offenen Kriterien das nächste Vorhaben vor.
- Abnahmekriterien: Ein Vorhaben ohne Kriterienbezug fällt bei der Planprüfung auf; ein Meilenstein mit offenen Kriterien erzeugt einen Vorschlag; der Meilenstein-Abgleich läuft nach dem letzten Kriterium einmal auf dev.
- Appetit: zwei bis drei Sprints.

### M3: Qualität ist messbar und abgenommen
- Ergebnis: Qualitätsseite, Rollen und Skills als Dateien, Gedächtnis mit Fassungen, Graph und Zeitleiste, MCP-Server und Regressionsrunden sind im Browser abgenommen; eine echte Runde ist gelaufen.
- Abnahmekriterien: Abnahme je Seite protokolliert; eine Regressionsrunde ohne Merge gelaufen; kein offener Punkt aus dem Audit vom 02.12.2026.
- Appetit: ein Sprint.

### M4: Oberfläche englisch, Plattform aktuell
- Ergebnis: Alle Texte englisch mit Wächter, Routen nach Masterplan Abschnitt 7; der Radar prüft halbjährlich Technik und Modellkatalog.
- Abnahmekriterien: kein deutsches Wort in der Oberfläche (Test); erster Radar-Lauf mit Ergebnis im Backlog.
- Appetit: ein bis zwei Sprints.

### M5: Ein Projekt aus dem Wunsch
- Ergebnis: Projektfabrik B1–B7: Fragebaum, Repository aus Vorlage in eigener Organisation, Umgebungen und Secrets je Projekt, Inventar und Abbau.
- Abnahmekriterien: ein neues Projekt in unter einer Stunde angelegt und wieder abgebaut, ohne Handarbeit in der Konsole (F0 vorher erledigt).
- Appetit: drei Sprints.

## Offene Fragen
- Ein Ziel für beide Hälften (Plattform und Portfolio)? Vorschlag: ja, die Plattform führt, das Portfolio wird gepflegt statt ausgebaut.
- Zahlen für „ohne Handanlegen“: Vorschlag: erste Messung nach M1, vorher keine Zielzahl erfinden.
- Autonomie für dieses Projekt (FL1 in `docs/product/flow-plan.md` offen): Vorschlag „Ausgewogen“ – Ziel, Plan und Merge bleiben bei Ugur.
