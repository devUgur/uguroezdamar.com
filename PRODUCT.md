# uguroezdamar.com

## Zweck
Ugur betreibt auf uguroezdamar.com seine eigene KI-Entwicklungsfirma, in der Agenten planen, bauen, prüfen und liefern. Nach Abschluss dieses Meilensteins arbeitet die Plattform stabil, fehlerresistent, rollenbasiert abgesichert und barrierefrei im Hauptablauf.

## Nutzer
- Ugur als Owner: setzt Ziele, steuert Freigaben (Ziel, Plan, Merge) und beobachtet Abläufe im Office.
- Autonome Agenten: planen, bauen, testen und liefern Tickets in Repositories.
- Besucher des Portfolios: betrachten Projekte, Blog und Kontaktinformationen.
- Hauptablauf: Authentifizierung über das Portal, Start und Ausführung von Aufgaben in Office und Agenten-API, Verwaltung von Projekten und Daten.

## Erfolgskriterien
- `pnpm check` ist vor jedem Push fehlerfrei grün und die GitHub-CI auf jedem PR nach `main` erfolgreich.
- Der Hauptablauf (Anmeldung, Datenzugriff, Ticket-Ausführung) verarbeitet Fehler ohne Absturz und loggt Ursachen verlässlich.
- Rollen und Rechte schützen geschützte Bereiche (Portal und Office) vollständig vor unbefugtem Zugriff.
- Barrierefreiheit (a11y) und Tastaturbedienbarkeit des Hauptablaufs erfüllen etablierte Standards.
- Portfolio-Präsenz: CLS 0 und Lighthouse-Performance ≥ 95 auf Hauptseiten.

## Nicht-Ziele
- Keine Unterstützung fremder Cloud-Anbieter ohne bestehende Plattform-Adapter (ADR 0040).
- Keine UI-Arbeiten ohne Verwendung der zentralen Tailwind-Tokens und umhüllter Primitives.
- Keine automatischen, ungesicherten Produktions-Deploys ohne Owner-Freigabe.

## Leitplanken
- Immer: `pnpm check` vor Push ausführen; Doku im selben Pull Request aktualisieren; Quellcode-Pakete ohne Build nutzen (ADR 0017).
- Erst fragen: Änderungen an Deployment, Datenmodell, Auth, Publishing oder Paketgrenzen; Budget- und Kontenänderungen.
- Nie: `.env`-Dateien verwenden; Secrets im Code oder Logs offenlegen; direkter Push auf `main`.

## Technik
- Plattform: Next.js 16 App Router (React 19.3), Cloudflare Workers (OpenNext für Office, Worker für Agenten-API).
- Sprache & Werkzeuge: TypeScript 5.9, pnpm 10.34.2, Turborepo Monorepo.
- Daten & Speicher: Neon PostgreSQL via Drizzle in `packages/server`; Infisical für Secrets.
- Tests & CI: Vitest für Unit- und Integrationstests, GitHub Actions (`.github/workflows/ci.yml`).

## Meilensteine
### M1: Version 1: Fehlerfälle, Rechte und Barrierefreiheit des Hauptablaufs
- Ergebnis: Der Kern- und Hauptablauf ist vollständig fehlerresistent, rollenbasiert abgesichert und barrierefrei bedienbar.
- Abnahmekriterien:
  - M1.1: Fehlersituationen im Hauptablauf (Datenbankfehler, ungültige UUIDs) werden abgefangen, protokolliert und für den Nutzer verständlich angezeigt.
  - M1.2: Authentifizierungs- und Autorisierungsprüfungen sichern alle geschützten Endpunkte und Portalseiten gegen unberechtigten Zugriff ab.
  - M1.3: Der Hauptablauf ist vollständig per Tastatur bedienbar und erfüllt grundlegende Barrierefreiheitsstandards.
  - M1.4: Alle Tests (`pnpm check` und Test-Suites) laufen auf `dev` erfolgreich durch.
- Appetit: zwei Sprints

## Offene Fragen
- Hosting-Erweiterung auf Multi-Cloud? – Vorschlag: Vorläufig bei Cloudflare Workers und Vercel bleiben (ADR 0020, 0039).
- Zusätzliche Mandanten über M6 hinaus? – Vorschlag: Erst nach stabilen M1-M5 Meilensteinen evaluieren (ADR 0032).
