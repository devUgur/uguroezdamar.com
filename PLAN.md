# Plan

> **Stand:** 16.12.2026. Kurz mit Absicht (Audit 16.12.2026, E2): Was hier steht, liest jeder Agent bei jeder Aufgabe mit.

## Wo der Fahrplan steht

- **Agentenplattform, Office, Anwendungen:** [Masterplan Agentenplattform](docs/product/platform-masterplan.md) ([ADR 0070](docs/architecture/decisions/0070-one-platform-three-products.md)). Phase 1: Die Agenten arbeiten von selbst.
- **Letzter Befund:** [Audit 16.12.2026](docs/audits/2026-12-16-plattform-und-portfolio-audit.md) mit dem Stand jeder Empfehlung.
- **Bis ein Projekt eine Woche allein läuft** (Audit E1; Kriterium: `pnpm ugur report <projekt> --days 7` zeigt jeden Tag gemergte Tickets ohne Eingriff des Owners), kommen keine neuen Bausteine dazu, nur Arbeit an diesem Ziel.
- **Abgeschlossen:** die [Portfolio-Roadmap vom Oktober 2026](docs/product/portfolio-roadmap-2026-10.md) (Phasen 0 bis 3).

## Offen beim Owner

| Punkt | Warum es wartet |
| --- | --- |
| Release `dev` → `main` (PR #71) | `dev` ist weit vor `main`; Merge und Promote sind Entscheidungen des Owners |
| Ständiger Ausführungsort in der Cloud (Masterplan E1, Audit D1) | kostet monatlich; ohne ihn hängt das Programmieren am Rechner des Owners |
| Fünf Fallstudien im Entwurf (Spotlees, La Barberia, Atiye, CarXperts, Fluffy Strays) | Texte und Live-Vorschauen sind fertig; `draft: false` nur nach Freigabe |
| Rechtstexte (Datenschutz, Impressum) | Provider- und Rechtsprüfung, siehe [Anbieterinventar](docs/legal/privacy-and-provider-inventory.md) |
| Eigenes Budget für die Plattform (Audit B2) | Sitzungen des Owners und Tickets teilen ein Abo |

## Offen im Portfolio

- Kontaktzustellung, Login und Einladung im Portal einmal echt durchspielen; Neon-Restore-Probe.
- Ende-zu-Ende-Test für Kontakt und Navigation (früher Phase 4.3); manuelle Prüfung mit Screenreader und Touch-Gerät.
- Live-Vorschauen auf der Projektliste als Standbild, das Iframe erst auf der Fallstudie (Audit, Abschnitt 7).
- Weitere Fallstudien: `Repoan-CLI` und die Agentenplattform selbst (beide öffentlich).

## Regeln

Die Arbeitsregeln stehen in [`AGENTS.md`](AGENTS.md), die Doku in [`docs/`](docs/README.md). Ein erledigter Punkt verschwindet hier; die Geschichte steht in Git und in den ADRs.
