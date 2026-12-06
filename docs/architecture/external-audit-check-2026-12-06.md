# Gegenprüfung: externer Audit und Plattform-Vorschlag vom 06.12.2026

- **Stand:** 06.12.2026, geprüft gegen `dev` (`9462933`) und die laufende Arbeit an R1 (Autopilot, noch nicht committet)
- **Anlass:** Der Owner hat zwei Texte aus einem externen Gespräch eingebracht: einen Audit des Repositories und einen Vorschlag mit drei Ebenen (Plattform, Agenten-Laufzeit, Projekt-Laufzeit), Projekt- und Infrastrukturmodell, Domains und den Epics A0 bis A11. Der Auftrag: alles daraus planen und den Code danach ausrichten.
- **Ergebnis:** Es gibt keinen zweiten Fahrplan. Der [Masterplan Agentenplattform](../product/platform-masterplan.md) ([ADR 0070](decisions/0070-one-platform-three-products.md)) deckt den größten Teil der beiden Texte schon ab. Dieses Dokument sagt, was stimmt, was nicht stimmt, was fehlte und wo es im Masterplan steht.

## 1. Bestätigt

| Aussage des Audits | Beleg im Code | Im Masterplan |
| --- | --- | --- |
| Autopilot je Projekt, Vorgabe aus | `project_autopilot.enabled` Vorgabe 0 (`migrations/0075_autopilot.sql`) | U3, offene Entscheidung D1 |
| Takt alle 15 Minuten (Cloudflare), 30 Minuten (Node-Host), ein Schritt je Projekt und Takt | `wrangler.jsonc`, `apps/node-host/src/mode.ts` (`NODE_HOST_SWEEP_MS`), `work/autopilot.ts` | U3, R2 Weckruf nach Ereignis |
| Rückfragen 30 Minuten, 40 Schritte und 3 Fehlschläge je 24 Stunden, 2 Vorhaben je Tag | `autopilot-routes.ts` (Vorgaben), `autopilot-plan.ts` (`MOVES_PER_DAY`, `FAILURES_PER_DAY`) | ADR 0067, Grenzen |
| `pnpm dev:office` spricht mit `api-dev`; `UGUR_API=local` startet den Node-Host mit eigener, leerer Datenbank | `tooling/cli/src/lib/stages.ts` | – (so gewollt, siehe 2.1) |
| Node-Host ohne Workers AI und ohne Vektorindex | `apps/node-host`, Ports in `platform/ports.ts` | 3.2 Memory, Provider |
| Installierte Skills werden zur Laufzeit nicht geladen | `skills/catalog.ts` liest nur `SKILL_FILES`; ADR 0068: O7a und O7b gebaut, O7c bis O7e offen | Phase 2, A3 |
| Kein MCP-Plugin-System mit Version, Gesundheit und Kosten | `apps/api/src/mcp` | Phase 3, P2 |
| Keine Lizenz; Root-Paket privat und ISC | `package.json`, keine `LICENSE` | 3.3, G4 |

## 2. Nicht bestätigt oder korrigiert

### 2.1 „Autopilot hebt die Autonomie eigenmächtig an“ ist kein Widerspruch

`autopilot-routes.ts` hebt ein Projekt beim Einschalten des Autopiloten auf mindestens „Hoch“. Das ist **so entschieden und dokumentiert**: ADR 0067, Abschnitt *Grenzen* („Einschalten hebt die Autonomie auf mindestens ‚Hoch‘, sonst würde jeder Commit weiter warten“). Das Office sagt es am Schalter (`AutopilotBlock.tsx`: „Einschalten hebt die Stufe auf Hoch“). Der Audit behauptet das Gegenteil von ADR 0067; das stimmt nicht.

Es ist auch keine Sicherheitslücke. Zwischen „Ausgewogen“ und „Hoch“ ändert sich im Policy-Katalog (`policy/catalog.ts`) genau eine Klasse: **Pull Request öffnen** (`pr`) läuft dann ohne Freigabe. Abhängigkeiten (`deps`) warten auch bei „Hoch“, und die harten Klassen `pipeline`, `release` und `project` warten auf jeder Stufe. Merge nach `dev` gibt es erst ab „Maximal“, nie im Repository der Plattform und nie bei geschützten Dateien.

Die Tabelle „Ausgewogene Autonomie“ des Audits beschreibt fast genau, was die Policy bei „Hoch“ tut: Recherche, Planung, Tests, Arbeitszweig und interne QA automatisch, Pull Request nach Projektpolicy, `dev` verändern, Produktion, Secrets und Rechte nur mit Freigabe. Die Entscheidung G2 des Masterplans („hoch, innerhalb fester Grenzen“) ist dieselbe Haltung.

**Entscheidung des Owners, 06.12.2026:** Es bleibt bei „Hoch“. Das Einschalten des Autopiloten hebt ein Projekt weiter auf mindestens „Hoch“; die Haltung „Ausgewogen“ aus dem externen Text wird nicht übernommen (Masterplan, G2).

**Folge:** keine Codeänderung. Wer in einem Projekt jeden Pull Request selbst freigeben will, lässt den Autopiloten dort aus oder stellt die Stufe nach dem Einschalten zurück; der Autopilot hebt sie erst beim nächsten Einschalten wieder an.

### 2.2 „Hybrid: lokale Laufzeit mit gemeinsamer Dev-Datenbank“ geht so nicht

Die Daten von `api-dev` liegen in **D1** auf Cloudflare, nicht in Postgres (ADR 0024). Neon gehört zu Site und Portal (`packages/server`). Ein lokaler Node-Host kann deshalb nicht dieselbe Datenbank benutzen, ohne dass dev erst auf Postgres umzieht. Und selbst dann liefen zwei Laufzeiten auf denselben Daten: Cron in Cloudflare und `NODE_HOST_SWEEP_MS` lokal würden beide Wartung, Sprints und Autopilot fahren, also doppelte Züge und doppelte Starts.

Das Hybrid, das der Audit beschreibt („Office lokal, Agenten auf meinem Rechner, andere in der Cloud“), **gibt es schon**: Office und Portal laufen lokal gegen `api-dev`, und Tickets laufen auf den eigenen Rechnern mit dem Coding-CLI des Abos (ADR 0042, 0052; Automatik `local` ab „Ausgewogen“ in `policy/catalog.ts`). Es bleibt bei zwei Profilen:

| Profil | Befehl | Daten |
| --- | --- | --- |
| Normal (Hybrid) | `pnpm dev:office`, Rechner mit `pnpm ugur node …` | `api-dev` (D1), Arbeit auf Rechnern oder in der Cloud |
| Ganz lokal | `UGUR_API=local pnpm dev:office` | eigener Node-Host mit eigener Datenbank, ohne Netz |

Eine selbst gehostete Laufzeit gegen Postgres ist der Weg von ADR 0045 (R5) und gehört zu Phase 6, nicht zur täglichen Arbeit auf dev.

### 2.3 Domains wie `video-studio.dev.uguroezdamar.com` widersprechen ADR 0063

ADR 0063 (UV1, geändert am 03.12.2026) legt fest: Nicht-produktive Umgebungen liegen **nicht** unter einer Produktionsdomain, damit keine Cookies geteilt werden; Dev und Vorschau laufen auf `workers.dev`, ohne Kauf und ohne eigene Zone. Das Modell Projekt → App → Umgebung (`production`, `dev`, `preview` je `pr-<n>`) mit `project_apps`, `environments` und `deployments` ist dort schon entschieden; die Unterscheidung „Projekt ist nicht Anwendung“ aus dem Vorschlag gilt also bereits.

Pfade wie `uguroezdamar.com/projects/video-studio` passen ebenfalls nicht: `apps/site` ist das Portfolio und gehört zu keinem der drei Produkte (ADR 0070). Die Projektansicht gehört ins Office (`office.uguroezdamar.com`, ADR 0039).

### 2.4 Was der Vorschlag größer macht, als es heute nützt

- **Zwölf Module und eine lange Liste von Providern** (Railway, Fly.io, S3, Remote Browser …): Die fünf Schichten von ADR 0070 sind dieselben Grenzen. Neue Pakete oder Adapter entstehen erst, wenn ein zweiter Nutzer sie braucht (ADR 0017, G6). Phase 3 baut die Provider, die Video Studio wirklich braucht (P4, P5).
- **Infrastructure Provisioning Engine**: steht als Projektfabrik (B2 bis B7) und Umgebungen (E5 bis E8) im Masterplan, Phase 3. Sie braucht zuerst `SecretPort`, Tresor je Projekt (ADR 0065) und `GitPort`.

## 3. Was gefehlt hat und jetzt im Masterplan steht

| Punkt | Wo |
| --- | --- |
| Aktionsklassen für Außenwirkung: `publish` (je Kanal, Vorgabe Freigabe, G3) und `secrets` (immer beim Owner) im Policy-Katalog, bevor ein Plugin nach außen veröffentlicht oder Werte setzt. Heute gibt es keines von beiden als Klasse | Phase 3, P8 |
| Projektansicht im Office: dieselben Mitarbeiter, Abläufe und Umgebungen, gefiltert auf ein Projekt. Ein Mitarbeiter bleibt eine Identität, seine Arbeit ist projektbezogen; keine zweite Agentenverwaltung je Anwendung | Phase 4, O7 |

## 4. Die Epics des Audits in den Phasen

| Epic | Phase im Masterplan |
| --- | --- |
| A0 Runtime Reliability | Phase 1: R1, R2, R4, R5 |
| A1 Autonomy Correction | entfällt, „Hoch“ bleibt (2.1, Owner 06.12.2026); Außenwirkung als P8 |
| A2 Project Autopilot | Phase 1: R1 bis R3, R7; Entscheidung D1 |
| A3 Local Hybrid Runtime | entfällt in dieser Form (2.2) |
| A4 Skill Execution | Phase 2: A3 (O7c) |
| A5 Capability Registry | Phase 1: R6; Phase 3: P1 |
| A6 Provider SDK | Phase 3: P2 |
| A7 Event Orchestration | Phase 1: R2, R4 |
| A8 Workflow Extensions | Phase 2: A1, A2; Phase 4: O5 |
| A9 Memory & Knowledge | Phase 2: A6 |
| A10 Video Production | Phase 5 |
| A11 Open Source Extraction | Phase 6 |

Die Abnahme-Vorlage des Audits (Ausgangszustand, Zielverhalten, Module, Abnahme, Tests, Abhängigkeiten, Risikoklasse, Nachweis) entspricht dem, was jede Phase des Masterplans schon verlangt: grünes `pnpm check`, ein Szenario-Test und eine Abnahme, die der Owner im Office sieht.
