# uguroezdamar.com

## Zweck
Ugur betreibt auf uguroezdamar.com seine eigene KI-Entwicklungsfirma: Agenten planen, bauen, prüfen und liefern in seinen GitHub-Repositories, jede Handlung sichtbar und begrenzt im Office, und das öffentliche Portfolio belegt, was dabei entsteht.

Projektprofil: Typ `web-app` (Plattform führt, Portfolio als gepflegte Website), Phase `mvp`, Versionierung ohne SemVer: Release = Pull Request `dev` → `main` mit grüner CI, Version = Commit-SHA.

## Nutzer
- Ugur als Owner: setzt das Ziel, gibt Plan und Merge frei, sieht im Office zu und greift ein.
- Später weitere Mandanten (ADR 0032) mit eigenen Repositories, Modellen und Grenzen; nicht vor M5.
- Besucher der Website: Profil, Projektseiten, Blog, Kontakt.

Hauptablauf des Owners: Ziel (`PRODUCT.md`) → Vorhaben je Meilenstein → Sprint → Ticket auf Rechner oder Cloud → QA → Merge nach Freigabe → Rückblick mit Plan-Patch (ADR 0059).

## Erfolgskriterien
- Ein Vorhaben läuft vom Wunsch bis zum gemergten Ticket, ohne dass Ugur Code anfasst; seine Freigaben bleiben Ziel, Plan und Merge.
- Zwei Tickets aus zwei Projekten laufen gleichzeitig auf zwei gekoppelten Rechnern, keines doppelt: `tests/scenario-two-machines.test.ts` grün und einmal auf dev mit echten Tickets bestätigt.
- Jeder Lauf ist belegt: Platz, CLI, Modell, Tokens, Kosten und Dauer stehen in Gespräch, Protokoll und Verbrauch (ADR 0057); Stichprobe von 10 Läufen auf dev ohne Lücke.
- Arbeitsqualität wird gemessen (Seite *Qualität*): Anteil „im ersten Anlauf bestanden“ und Kosten je gemergtem Ticket über die ersten 20 Tickets erfasst; Zielwert wird danach festgelegt, nicht vorher.
- Grenzen halten ohne Nachfrage: Tagesbudgets und Abo-Kontingent (`apps/api/src/work/limits.ts`) werden in keinem Lauf überschritten; private Repositories gehen nie an Anbieter mit `trainsOnData: true` (ADR 0033).
- `pnpm check` ist vor jedem Push grün, die CI (`.github/workflows/ci.yml`) auf jedem PR nach `main`; Doku im selben Commit (`tests/docs-drift.test.ts`).
- Portfolio: keine erfundenen Angaben, Drafts nicht öffentlich; CLS 0 und Lighthouse-Performance ≥ 95 auf `/`, `/de`, `/projects`, `/de/projects` (Basis 21.10.2026: 97–98).
- Portfolio-Betrieb: eine echte Kontaktanfrage kommt an, eine Neon-Restore-Probe ist protokolliert, Impressum und Datenschutz sind vom Owner freigegeben.

## Nicht-Ziele
- Keine Komplettneuschreibung, kein Microservice-Split, keine neue Bibliothek, Schicht oder kein neues Paket ohne belegten Nutzen.
- Kein Merge nach `main` und kein Produktions-Deploy durch Agenten.
- Kein öffentliches SaaS-Angebot, solange ein Mandant (Ugur) nicht stabil läuft; Mandantenfähigkeit bleibt im Code, wird aber nicht ausgebaut.
- Keine Stimmen (ADR 0060), keine lokalen Modelle oder Egress-Proxy und keine Projektfabrik vor Abschluss von M3.
- Kein Ausbau des Portfolios über Pflege und freigegebene Case Studies hinaus.
- Keine neuen Funktionen, solange Gebautes aus dem Masterplan auf dev nicht abgenommen ist (M1 zuerst).

## Leitplanken
- Immer: `AGENTS.md` des Ziel-Repositories lesen und befolgen; kleine, nachvollziehbare Commits; Doku im selben Commit; jeder Schritt mit Szenario-Test (simulierter Rechner, simuliertes GitHub), der in `pnpm check` läuft; abnehmbar auf dev (`office-dev.uguroezdamar.com`, `api-dev`, Portal-Preview).
- Erst fragen: Ziel und Plan, Merge, Änderungen an Schema, Auth, Deployment, Publishing oder Paketgrenzen, neue Abhängigkeit oder neues Paket, Autonomie, Budgets und Regeln der Plattform, jede Änderung an einer Sicherheitsregel aus ADR 0042, Veröffentlichung von Texten zu privaten Repositories.
- Nie: Secrets ausgeben oder in Dateien, Logs, Issues und Antworten übernehmen; private Repositories an Anbieter mit `trainsOnData: true`; Projekte, Kunden, Zahlen, Screenshots oder Abschlüsse erfinden; `main` direkt beschreiben; angewendete Migrationen editieren.

## Technik
- pnpm/Turborepo-Monorepo, TypeScript 5.9, Node 24.21.0 (`.nvmrc`), pnpm 10.34.2, Next.js 16 App Router, React 19.3, Tailwind 4.
- `apps/site` und `apps/portal` auf Vercel (ADR 0020), Daten in Neon Postgres über Drizzle, Zugriff nur in `packages/server`; jede Schemaänderung mit Migration (`pnpm db:check` in CI).
- `apps/api` als Cloudflare Worker mit D1; der Kern spricht nur über Ports (`apps/api/src/platform/ports.ts`, ADR 0040), Cloudflare-Code nur in `src/cloudflare/` (Wächter in `pnpm guard`). `apps/node-host` als dieselbe API auf Node 24 mit Postgres (ADR 0045); neue D1-Migration zieht `pg:schema` nach.
- `apps/office` als Worker per OpenNext (ADR 0039), ohne eigene Datenbank.
- `packages/server`, `packages/ui`, `packages/core` als Quellcode ohne Build (ADR 0017).
- Secrets in Infisical, Namen in `tooling/cli/src/secrets-manifest.ts`; API-Secrets als GitHub-Actions-Secrets (ADR 0024).
- Prüfung: `pnpm check` (Guards, Lint, `db:check`, Typecheck, Vitest); `pnpm test:pg` für den Postgres-Pfad. CI: Lint, Migrationscheck, Typecheck, Tests, Build bei Push auf `main`/`dev` und jedem PR.
- Entscheidungen als ADR mit „Rückprüfung“; Reihenfolge im Masterplan (`docs/product/office-master-plan.md`) und in dieser Datei.

## Meilensteine

### M1: Gebautes ist abgenommen und gemessen
- Ergebnis: Was laut Masterplan gebaut, aber nicht abgenommen ist, läuft auf dev mit echten Rechnern und echten Tickets: zwei Arbeitsplätze, Live-Protokoll, Verbrauch, Einstellungen, Lagebild und Weiter-Karte (K1–K4). Die erste Qualitätsmessung liegt vor.
- Abnahmekriterien:
  - `pnpm check` ist auf `dev` grün; nötige Korrekturen sind Teil des ersten Tickets.
  - Je Rechner ist ein echtes Ticket auf dev gemergt, beide liefen gleichzeitig; im Office zeigt jeder Platz Projekt und Ticket.
  - Ein Cloud-Lauf und ein Rechner-Lauf zeigen im Protokoll Text, Werkzeuge, Tokens und Kosten.
  - Abnahme je Seite (Verbrauch, Einstellungen, Qualität, Aktivität, Lagebild) im Masterplan protokolliert.
  - Eine Regressionsrunde ist ohne Merge gelaufen.
  - Anteil „im ersten Anlauf bestanden“ und Kosten je Merge für mindestens 10 Tickets stehen auf der Seite *Qualität*.
  - Entscheidung FL1 (Autonomie-Vorgabe) ist getroffen und in `docs/product/flow-plan.md` eingetragen.
- Appetit: zwei Sprints.

### M2: Das Ziel steuert die Arbeit
- Ergebnis: Diese Datei ist freigegeben (`goal_sha` gesetzt), Vorhaben nennen ihren Meilenstein, und die Plattform schlägt aus offenen Kriterien das nächste Vorhaben vor (ADR 0059, Z5).
- Abnahmekriterien:
  - Ein Vorhaben ohne Bezug zu einem Kriterium fällt bei der Planprüfung auf (Test).
  - Ein Meilenstein mit offenen Kriterien und ohne offenes Vorhaben erzeugt einen Vorschlag (Test).
  - Der Abgleich nach dem letzten Kriterium eines Meilensteins läuft einmal auf dev.
  - Ein überschrittener Appetit hält das Vorhaben an und fragt den Owner (Test).
  - `PLAN.md` verweist nur noch auf diese Datei und den Masterplan; kein zweiter Status.
- Appetit: zwei Sprints.

### M3: Portfolio rechtlich und betrieblich sauber
- Ergebnis: Die offenen Pflichten aus `PLAN.md` Phase 4 und `audit.md` sind erledigt, ohne die Gestaltung umzubauen.
- Abnahmekriterien:
  - Eine echte Kontaktanfrage auf Production ist im Portal angekommen; Cron-Löschung nach 90 Tagen einmal ausgeführt und protokolliert.
  - Neon-Restore in einen isolierten Branch geprobt, Dauer und Stichprobe dokumentiert.
  - Impressum und Datenschutz vom Owner freigegeben; Entwurfskennzeichnung entfernt.
  - Playwright-Smoke für `/`, `/projects`, eine Projektseite und Kontakt läuft in CI.
  - Lighthouse-Performance ≥ 95 und CLS 0 auf den vier Kernrouten nachgemessen.
- Appetit: ein Sprint.

### M4: Oberfläche englisch, Plattform aktuell
- Ergebnis: Alle Texte in Office und Portal englisch mit Wächter, Routen nach Masterplan Abschnitt 7; Abhängigkeiten werden laufend gepflegt (Z7).
- Abnahmekriterien:
  - Ein Test findet kein deutsches Wort in der Oberfläche.
  - Renovate (oder gleichwertig) ist konfiguriert, mit gruppierten Minor-Updates und einzelnen Major-PRs.
  - TypeScript 7, ESLint 10 und lucide-react 1 sind je als eigener PR migriert oder als bewusste Ausnahme in `docs/engineering/dependency-matrix.md` begründet.
  - Die Matrix nennt die tatsächlichen Versionen aus `pnpm-lock.yaml`.
  - Der erste Radar-Lauf hat ADR-Kandidaten mit Quellen ins Backlog gelegt.
- Appetit: ein bis zwei Sprints.

### M5: Ein Projekt aus dem Wunsch
- Ergebnis: Projektfabrik B1–B7 (`docs/product/projektfabrik-plan.md`): Fragebaum, Repository aus Vorlage in eigener Organisation, Umgebungen und Secrets je Projekt, Inventar und Abbau.
- Abnahmekriterien:
  - F0 (Zugänge des Owners) ist erledigt.
  - Ein neues Projekt ist in unter einer Stunde angelegt und wieder abgebaut, ohne Handarbeit in einer Konsole.
  - Das Inventar listet nach dem Abbau keine verwaiste Ressource.
- Appetit: drei Sprints.

## Offene Fragen
- Ein Ziel für Plattform und Portfolio? Vorschlag: ja; die Plattform führt, das Portfolio wird gepflegt (M3) statt ausgebaut.
- FL1, die Autonomie-Vorgabe für neue Projekte? Vorschlag: „Hoch“ für Fremdprojekte; für dieses Repository gelten weiter die Regeln aus `AGENTS.md`, Ziel, Plan und Merge bleiben bei Ugur.
- E6: Plan-Patch innerhalb eines Meilensteins ohne Freigabe? Vorschlag: ja ab „Hoch“, nach M2.
- Zielwerte für Qualität (Anteil im ersten Anlauf, Kosten je Merge)? Vorschlag: nach der Messung in M1 festlegen, vorher keine Zahl erfinden.
- Rolle von `PLAN.md`? Vorschlag: auf einen Verweis kürzen (in M2); die Portfolio-Pflichten wandern nach M3.
- Rechtsprüfung von Impressum und Datenschutz durch eine Fachperson? Vorschlag: ja, vor der Abnahme von M3; Agenten schreiben nur Entwürfe.
- Reihenfolge M3 vor M2? Vorschlag: nein; M3 ist klein und kann parallel laufen, wenn ein Rechner frei ist.
- Doppelte ADR-Nummer 0022 und die Lücke 0044? Vorschlag: so lassen und im ADR-Index erklären; nicht umnummerieren.
