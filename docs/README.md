# Projektdokumentation

Diese Dokumentation ist die zentrale, gepflegte Referenz für Architektur, Engineering-Standards, Sicherheit, Inhalte und Betrieb von uguroezdamar.com. Der operative Umsetzungsplan steht in [`../PLAN.md`](../PLAN.md); Audit-Beobachtungen stehen im Audit-Archiv und gelten nicht automatisch als verifizierter Ist-Zustand.

## Dokumentenkarte

| Bereich | Inhalt |
| --- | --- |
| [Architektur](architecture/README.md) | Systemkontext, Anwendungen, Pakete, Abhängigkeitsregeln, Architekturentscheidungen |
| [Effizienz, Protokolle, Skills und Workflows](product/efficiency-and-workflows-plan.md) | Audit aller Schichten gegen Code und Laufdaten (12.12.2026), was gebaut ist (E1 bis E12), Plan E13 bis E20 mit eigenen Skills, Werkzeugen und Abläufen |
| [Autonomie härten](product/autonomy-hardening-plan.md) | Vergleich mit anderen Systemen (12.12.2026), Befunde aus dem Betrieb, was gebaut ist, Plan H1 bis H11 |
| [Masterplan Agentenplattform](product/platform-masterplan.md) | Gültiger Fahrplan seit 06.12.2026: drei Produkte auf einer Infrastruktur, Bestandsaufnahme, Phasen 1–6, Entscheidungen ([ADR 0070](architecture/decisions/0070-one-platform-three-products.md)) |
| [Strukturplan](product/structure-plan.md) | Vorgeschlagen 06.12.2026, S0 bis S3, S5 und S6 erledigt, S7 gebaut ([ADR 0072](architecture/decisions/0072-project-factory-and-state-after-deployment.md); der erste echte Lauf steht aus), Nachprüfung gegen die Ausgangstexte in Abschnitt 2.6; Phase S des Masterplans: Konto, Projekt, App, Umgebung; Verbindungen statt fünf Speichern; eine Projektakte; eine Betriebsart je Projekt; Schritte S0 bis S10 mit Abnahme ([ADR 0071](architecture/decisions/0071-account-project-app-connection.md)) |
| [Video-Plan](product/video-studio-plan.md) | Vorschlag 06.12.2026, Phase 5 des Masterplans: das Video Studio bleibt die Werkstatt, die Plattform bekommt es als Verbindung über den Rechner; Geld-Tor, Prüfungen, Vorschau im Office; Schritte M1 bis M9, Entscheidungen MD1 bis MD5 |
| [Masterplan Office](product/office-master-plan.md) | Verlauf und gebaute Bausteine von Office, Agenten und Rechnern bis 06.12.2026 |
| [Projektfabrik](product/projektfabrik-plan.md) | Vorschlag: neues Projekt vom Fragebaum über Repository, Umgebungen und Secrets bis zum Abbau automatisch |
| [Nachverfolgbarkeit](product/traceability-plan.md) | Freigegeben, N1 gebaut: Projektkürzel und Ticketnummern, Commits, PRs, CI und Deployments je Ticket, Commit-Graph im Office, automatische Statusübergänge |
| [Projekte, Repositories und Variablen](product/projects-plan.md) | Angenommen 03.12.2026, P1 gebaut, P3 und P4 (Tresor, CLI, Lese-Tokens) gebaut 06.12.2026: ein Projekt mit mehreren Repositories, Projektseite mit Reitern, Variablen-Tresor je Projekt und Stufe mit CLI ([ADR 0064](architecture/decisions/0064-a-project-owns-repositories.md), [ADR 0065](architecture/decisions/0065-project-variables-vault.md)) |
| [Umgebungen je Projekt](product/environments-plan.md) | Freigegeben 03.12.2026, Beginn nach H2 bis H4: je App und Stufe (Produktion, Dev, Vorschau je PR) eine URL, Pipeline mit Sicherheitsprüfungen, Links im Office ([ADR 0063](architecture/decisions/0063-environments-and-urls-per-project.md)) |
| [ViralSync in den Tresor der Plattform](product/viralsync-vault-plan.md) | Entschieden 14.12.2026: ViralSync bleibt vorerst in Infisical; zuerst sieben Bausteine, die den Tresor unabhängig machen (Sicherung, Schlüsselwechsel, Abgleich nach Vercel); der Umzug in acht Schritten ruht ([ADR 0074](architecture/decisions/0074-environment-profile-per-project.md)) |
| [Wissenssystem](product/knowledge-plan.md) | Angenommen 04.12.2026, W1 gebaut ([ADR 0069](architecture/decisions/0069-knowledge-system-stage-3.md)): Code-Graph, Kontext je Abschnitt, Reranker, Fakten mit Gültigkeit und Abruf-Messung auf D1 und Vectorize, kein Vertex, keine Graphdatenbank |
| [Office Brain – Planung](architecture/office-brain/README.md) | Vorschlag für ein modulares Agenten-Office mit Wissensbibliothek und interaktiver Graphansicht |
| [ADRs](architecture/decisions/) | datierte Architekturentscheidungen und deren Status |
| [Engineering-Qualität](engineering/quality.md) | Lint, Typecheck, Tests, Guards, CI und Merge-Gates |
| [Abhängigkeitsmatrix](engineering/dependency-matrix.md) | unterstützte Laufzeiten, Paketstände, Upgrade-Entscheidungen und Pflege |
| [Sicherheit](security/README.md) | Authentifizierung, Autorisierung, Daten, Uploads und Secrets |
| [Datenschutz- und Anbieterinventar](legal/privacy-and-provider-inventory.md) | technische Datenflüsse, Kontaktaufbewahrung und noch offene Betreiber-/Providerfreigaben |
| [Content & Portfolio](product/content-and-portfolio.md) | Inhaltsmodell, Publish-Entscheidung und redaktionelle Qualität |
| [Portfolio R3: Ladezeit, Interaktion und Lokalisierung](product/portfolio-r3-experience-plan.md) | Font-Performance, Cursorbewegung, zweisprachige Routen und Release-Abnahme |
| [Secrets & Entwicklungsumgebung](operations/secrets.md) | Infisical, Secrets-Manifest, `pnpm ugur`-CLI, Datenbank-Befehle, Rotation |
| [Coding-CLIs und Abos](operations/coding-clis.md) | Claude Code, Codex und Copilot auf einem Rechner anmelden, prüfen, abmelden |
| [MCP-Server der Plattform](operations/mcp.md) | Claude Code mit der Plattform verbinden: Gerät anlegen, Werkzeuge, Sicherheit |
| [Graphify-Pilot](operations/graphify.md) | Lokaler, code-only Repository-Graph ohne externe Modellverarbeitung |
| [Cloudflare und Kontotrennung](operations/cloudflare.md) | Wrangler-Profile je Repository, DNS-Zuständigkeit, Vercel-Cutover und minimale Berechtigungen |
| [Selbst hosten mit Docker](operations/self-hosting.md) | Postgres, Agenten-API, Portal und Office ohne Cloudflare und Vercel (ADR 0045) |
| [Cloudflare-Verbrauch](operations/cloudflare-usage.md) | Kontingent je Funktion, Abhängigkeiten je Port, Beobachtung |
| [Umgebungen für ein Projekt](operations/project-deploy.md) | Produktion, Dev und Vorschau je PR über den wiederverwendbaren Workflow, Adressen auf `workers.dev`, Secrets, Zugang |
| [Hosting, Preview und Release](operations/preview.md) | Vercel-Projekte, Vorschau je Pull Request, Health-Endpunkt, Smoke-Lauf, Freigabe in die Produktion |
| [Betrieb & Recovery](operations/release-and-recovery.md) | Build, Release, Rollback, Backups und Incident-Ablauf |
| [Audits](audits/2026-10-12-code-and-architecture-audit.md) | Befunde, Quellen und Verifikationsstatus des Audits vom 12.10.2026 |

## Verbindlichkeit und Pflege

- **Normative Vorgaben** stehen in den Engineering-, Security- und Operations-Dokumenten. Begriffe wie „muss“ beschreiben verbindliche Anforderungen.
- **Roadmap-Einträge** in `PLAN.md` sind geplante Arbeit und werden erst nach Umsetzung und Prüfung als erledigt markiert.
- **Audit-Feststellungen** enthalten Datum und Beleglage. Vor einer Änderung wird geprüft, ob sie noch zutreffen.
- **Architekturentscheidungen** mit langfristigen Folgen werden als ADR mit Status, Kontext, Entscheidung und Konsequenzen dokumentiert. Überholte ADRs bleiben als „superseded“ auffindbar.
- Jede Änderung an Deployment, Datenmodell, Authentifizierung, Content-Publishing oder Paketgrenzen aktualisiert die betroffenen Dokumente im selben Änderungs-PR.
- Dokumentation beschreibt den realen Zustand. Keine unbelegten Leistungs-, Sicherheits- oder Verfügbarkeitsversprechen.

## Empfohlene Struktur

```text
docs/
├── README.md
├── audits/                 # datierte Prüfungen und Nachweise
├── architecture/           # Systemübersicht
│   └── decisions/          # ADRs (Architecture Decision Records)
├── engineering/            # Entwicklungs- und Qualitätsstandards
├── operations/             # Release, Betrieb und Recovery
├── product/                # Inhalte, Zielgruppen und Portfolio
└── security/               # Sicherheitsanforderungen und Verfahren
```

Neue Dokumente erhalten einen klaren Zweck, einen Besitzer (Rolle oder Team), einen Aktualisierungsanlass und Links zu verwandten Dokumenten. Duplikate und parallel gepflegte Wahrheiten werden vermieden.
