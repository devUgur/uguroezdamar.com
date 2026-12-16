# Portfolio-Roadmap Oktober 2026 (abgeschlossen)

> **Archiv, nicht mehr gepflegt (16.12.2026).** Das war `PLAN.md` vom 12.10. bis 06.12.2026. Die Phasen 0 bis 3 sind umgesetzt; was davon offen ist, steht jetzt kurz in [`PLAN.md`](../../PLAN.md).

> **Status:** ViralSync und Video Lab Case Studies sind auf der Portfolio-Production live · **Grundlage:** Code- und Architektur-Audit vom 12.10.2026 sowie nachfolgende Architekturentscheidungen · **Letzte Pflege:** 21.10.2026

Diese Roadmap übersetzt die Audit-Befunde in eine umsetzbare Reihenfolge. Sie ist ein Arbeitsplan, kein Nachweis, dass die beschriebenen Probleme bereits behoben oder die Qualitätsziele erreicht sind. Die Audit-Zusammenfassung und die dauerhaft geltenden Engineering-Regeln liegen unter [`docs/`](../README.md).

## Zielbild

Ein zuverlässiges, sicheres und glaubwürdiges Entwicklerportfolio, das echte Arbeit zeigt und dessen Inhalte sicher veröffentlicht werden können. Die bestehende pnpm-/Turborepo-Monorepo-Basis mit Next.js, TypeScript und PostgreSQL wird zunächst stabilisiert. Es gibt keine geplante Neuentwicklung und keine Microservices.

Das Zielsystem besteht aus einer öffentlichen Portfolio-/Blog-Anwendung, einem geschützten Admin-Portal, klar begrenzten gemeinsamen Paketen und einer nachvollziehbaren Inhalts- und Release-Pipeline. Gültige Architekturentscheidungen legen Git/MDX als Quelle für Portfolio-Inhalte fest (ADR 0019) und Vercel als Hosting für Site und Portal (ADR 0020).

## Priorität und Reihenfolge

| Reihenfolge | Phase | Ergebnis | Eintrittsbedingung |
| --- | --- | --- | --- |
| 0 | Verifizieren & stabilisieren | reproduzierbarer Baseline-Status, bekannte Produktionsrisiken eingegrenzt | lokale Gates, Mobile-Smoke und Axe-Prüfung grün; Hosting-Preview und freigegebene Rechtstexte offen |
| 1 | Security & CI-Fundament | Admin-Zugriffe abgesichert, Qualitätsprüfungen verlässlich | Implementierung, lokale Regression und GitHub-CI grün; unabhängige Prüfung offen |
| 2 | Content & Deployment | eine definierte Publish-Wahrheit und funktionsfähige öffentliche Routen | SSR/CMS-Umstellung lokal gebaut; Preview, Slug-Migration und Kontaktzustellung offen |
| 3 | Portfolio-Erlebnis | vollständige Navigation und hochwertige, belegbare Projektseiten | Phasen 1–2 abgeschlossen |
| 4 | Production Quality | messbare Qualitätsziele und verlässliche Betriebsabläufe | Kernfunktionen stabil |

Phasen dürfen nur dann parallel laufen, wenn ihre Abhängigkeiten und Daten-/Routenverträge stabil sind. Jede Änderung wird als kleiner, überprüfbarer PR umgesetzt. Für jede Phase gibt es ein eigenes Backlog; dieser Plan ersetzt keine Aufgaben- und PR-Beschreibung.

Der ausführbare Detailplan für Portfolio-Design, GitHub-Projektimport, Medien/Drafts sowie getrennte Site-/ViralSync-Releases steht in [Portfolio, GitHub-Import und Live-Release](../product/portfolio-live-and-import-plan.md). Dieser Detailplan hält auch die konkreten Preview-, Datenbank- und Produktionsgates fest.

## Phase 0 — Verifizieren & stabilisieren

**Zweck:** Audit-Aussagen gegen den aktuellen Code und die tatsächlich betriebenen Umgebungen prüfen. Der Audit-Bericht hält fest, dass historische CI-Logs nicht verfügbar waren und kein vollständiger Browser-, Security- oder Performance-Lauf durchgeführt wurde.

**Arbeitspakete**

- CI-Fehler reproduzieren und aktuelle Logs sichern; Ursache pro fehlgeschlagenem Check dokumentieren.
- Produktionsrouten und Projektlinks mit Browser-Prüfung verifizieren, insbesondere `/projects`, `/projects/viralsync`, `/work`, Blog und Kontakt.
- Admin-Rollenänderung, Invite-Aktivierung, Passwortspeicherung, Session-Validierung und Upload-Berechtigungen entlang der echten Request-Flows nachverfolgen.
- Hosting-Konfiguration, Build-Ausgabe, Kontaktzustellung und Datenbank-Verfügbarkeit für Produktion feststellen.
- Beispiel-/Platzhalterinhalte (`my-project.mdx`, `first-post.mdx`, CMS-Fallbacks) inventarisieren und entscheiden, ob sie entfernt, ersetzt oder ausdrücklich als Demo gekennzeichnet werden.

**Abnahme**

- Befunde sind mit Codepfad, Umgebung, Reproduktionsschritten und Schweregrad belegt oder ausdrücklich als unbestätigt markiert.
- Ein reproduzierbarer lokaler Baseline-Lauf für Install, Lint, Typecheck, Tests und Build ist dokumentiert; bestehende lokale Änderungen sind nicht Teil dieses Plans.
- Vor jedem Produktions-Publish ist bekannt, ob Kontaktformular und Admin-Portal tatsächlich funktionieren.

## Phase 1 — Security & CI-Fundament

**Zweck:** Sicherheitsrisiken vor weiterer Feature-Arbeit schließen und Qualitätsprüfungen zur Merge-Bedingung machen.

**Arbeitspakete**

1. Serverseitige Rollen-/Berechtigungsprüfung zentralisieren. Rollenänderungen nur für explizit autorisierte Akteure erlauben; Selbst-Hochstufung und unzulässige Owner-Änderungen durch Negativtests abdecken.
2. Passwortspeicherung auf einen geeigneten adaptiven Passwort-Hasher umstellen (Audit-Empfehlung: Argon2id). Bestehende Hashes sicher migrieren oder kontrolliert zurücksetzen; alte Hashes erst nach abgesicherter Migration entfernen.
3. Bootstrap-/Invite-Geheimnisse vom normalen Login entkoppeln. Login, Invite-Aktivierung, Session-Lebensdauer, Cookie-Flags, Rate Limits und Fehlerantworten als zusammenhängenden Ablauf prüfen.
4. Upload-Endpunkte serverseitig autorisieren und Typ, Größe, Dateinamen, Speicherziel sowie Zugriff prüfen.
5. Alle Workspace-Pakete und App-Quellbereiche linten. Platzhalter-Skripte durch echte Checks ersetzen; Tests in CI aufnehmen. Architektur-Guards bleiben als eigene, schnelle Qualitätsbarriere bestehen.
6. CI-Trigger und Deploy-Abhängigkeit festlegen: kein Produktions-Deploy bei fehlgeschlagenem Pflicht-Check.

**Abnahme**

- Rollen- und Authentifizierungs-Negativtests belegen, dass nicht autorisierte Änderungen abgelehnt werden.
- Passwortmigration ist rückwärts kompatibel oder besitzt einen dokumentierten sicheren Reset-Pfad.
- Lint, Typecheck, Unit-/Integrationstests, Guards und Build laufen reproduzierbar lokal und in CI.
- Build- und Deploy-Pipeline veröffentlicht keine unvalidierte Änderung.

## Phase 2 — Content & Deployment

**Zweck:** Eine eindeutige Wahrheit darüber herstellen, welcher Inhalt veröffentlicht ist und wie er die öffentliche Website erreicht.

**Entscheidung:** Portfolio-Projekte, Profil und Werdegang liegen als Git/MDX bzw. TypeScript vor (ADR 0019); Blogartikel bleiben MDX in Git. PostgreSQL auf Neon dient den verbleibenden dynamischen Funktionen (ADR 0016). Site und Portal laufen als getrennte Vercel-Projekte (ADR 0020). Die früheren CMS-/Render-Annahmen aus ADR 0013 und ADR 0018 sind ersetzt.

**Arbeitspakete nach Entscheidung**

- Projekt- und Profiländerungen über Schema-validierte Dateien und Pull Requests pflegen; unverifizierte Projekte als lokale Drafts halten.
- Sicherstellen, dass fehlende Inhalte, leere Inhaltsverzeichnisse und Dateisystemfehler unterscheidbar bleiben; keine stillen Datenquellen-Fallbacks.
- Vercel-Preview je Pull Request prüfen und den manuellen Produktions-Promote als getrennte Freigabe dokumentieren.
- Slugs kanonisieren und alte URLs gezielt weiterleiten oder mit einer echten 404 beantworten.
- Kontaktformular-Endpunkt kompatibel zur gewählten Hosting-Laufzeit betreiben; Zustellung speichern/übermitteln und Fehler sichtbar behandeln. Datenschutz, Spam-Schutz und Aufbewahrung festlegen.
- Öffentliche Demo-Datensätze und Platzhalter-Inhalte löschen oder durch freigegebene Inhalte ersetzen.

**Abnahme**

- Eine Inhaltsänderung ist durch Schema und Pull Request reviewbar; Drafts sind weder in Produktionsbuilds noch in der Sitemap.
- Build/Preview, manuelle Produktionsfreigabe und Rollback sind dokumentiert und reproduzierbar.
- Alle verlinkten Projekt- und Kontaktpfade liefern erwartete Statuscodes und Inhalte.
- Keine nicht freigegebenen Platzhalter, privaten Projektdetails oder vertraulichen Arbeitgeberinformationen erscheinen öffentlich.

## Phase 3 — Portfolio-Erlebnis

**Zweck:** Die technische Arbeit überzeugend und überprüfbar präsentieren, ohne die vorhandene Editorial-/Minimal-Richtung unnötig zu ersetzen.

**Arbeitspakete**

- Responsive Desktop- und Mobilnavigation vervollständigen; Produktion-Links, Fokuszustände, Tastaturbedienung und reduzierte Bewegung berücksichtigen.
- Einheitliches Projekt-/Case-Study-Template mit Problem, Rolle, Architektur, Entscheidungen, konkreten Beiträgen, belegbaren Ergebnissen und Grenzen erstellen.
- Veröffentlichungsfähige Case Studies für ViralSync, Video Lab und Pebblewick vorbereiten. Da die Repositories privat sind, vor Veröffentlichung Inhalte, Kennzahlen, Screenshots und Codeausschnitte ausdrücklich freigeben.
- Projekt- und Work-Routen vereinheitlichen. Inhalte als validiertes Markdown/MDX mit sicherer Komponentenliste statt als Rohtext-Block rendern.
- Startseite auf klare Positionierung, ausgewählte Projekte, Kompetenzschwerpunkte und Kontakt ausrichten; Profil, Karriere, Education und Blog konsistent verknüpfen.
- Design-Tokens und UI-Grenzen nach tatsächlichem Bedarf bereinigen. `packages/ui` soll keine Server-/Datenbanklogik oder Admin-Session kennen; Extraktionen in neue Pakete nur bei belegter Wiederverwendung.

**Abnahme**

- Navigation und Haupt-User-Flows funktionieren auf Mobilgerät und Desktop mit Tastatur und Screenreader-Grundlagen.
- Jede hervorgehobene Projektseite ist vollständig, authentisch, freigegeben und ohne Platzhalter.
- Case-Study-Routen, interne Links, Bilder und leere Zustände funktionieren konsistent.

## Phase 4 — Production Quality

**Zweck:** Release-Risiko über automatisierte Prüfungen und beobachtbaren Betrieb weiter reduzieren.

**Arbeitspakete**

- Playwright-E2E-Checks für öffentliche Kernrouten, Kontaktablauf, Admin-Login, Berechtigungen und Publish-Ablauf ergänzen.
- Accessibility-Prüfungen (z. B. axe) und Lighthouse-/Core-Web-Vitals-Budgets in CI integrieren, nachdem die Basis stabil ist.
- Sitemap, robots-Regeln, kanonische URLs, Open Graph, strukturierte Daten und Metadaten auf die tatsächlichen veröffentlichten Inhalte abstimmen.
- Fehler-/Verfügbarkeitsüberwachung und minimale Betriebsalarme einrichten; PII und Geheimnisse aus Logs ausschließen.
- Backup-/Restore-Probe, Abhängigkeitspflege, Secrets-Rotation, Incident- und Rollback-Ablauf dokumentieren.

**Umsetzungsreihenfolge und Gates**

1. **4.1 Visuelle Stabilität — erledigt:** R3.6 lädt den sichtbaren 21-KB-JetBrains-Mono-Font vorab; der CLI-Smoke verlangt ein same-origin WOFF2-Preload. Vorher 2/3 Production-Kaltläufe mit CLS 0,125, danach 3/3 mit CLS 0; der exakte Rollout steht in der Portfolio-R3-Dokumentation.
2. **4.2 Mobile-Lab-Baseline — erledigt, Feldwerte offen:** nach bestandenem Smoke auf der exakten Revision je drei Lighthouse-Läufe auf Apex pro Route `/`, `/de`, `/projects`, `/de/projects`, Lighthouse 13.5. LCP-Mediane/Spannen, CLS und TBT dokumentiert. Das Labor misst kein INP. Keine CI-Schwellen aus diesen lokalen Messläufen ableiten; Core-Web-Vitals-Feldwerte getrennt aus CrUX/Search Console übernehmen, sofern echte Daten verfügbar sind.
3. **4.3 Kritische Nutzerabläufe — Implementierung in Arbeit:** Kontaktfelder spiegeln die serverseitigen Grenzen und normalisieren Eingaben; ein täglicher, secret-geschützter Vercel-Cron löscht Kontaktanfragen nach der vom Owner gewählten 90-Tage-Frist, das Portal kann Bearbeitungsfrist verlängern und Anfragen löschen. Abgelaufene Anfragen werden sofort aus Portal-Liste und Zähler ausgeblendet, selbst wenn die physische Cron-Löschung noch aussteht. Migrationen `0002_minor_vision` und `0003_bored_grey_gargoyle` wurden auf Neon `dev` angewendet; PR #42 Site-/Portal-Preview besteht nach der Migration den Commit-gepinnten Smoke mit 95/95. Produktionsmigration, Cron-Authentifizierung/-Ausführung und angemeldete Portalaktionen müssen noch separat geprüft werden. Es gibt keinen automatischen E-Mail-Versand.
4. **4.4 Datenschutz und Recht — Inhalt auf Basis bestätigter ViralSync-Angaben erweitert; Provider-/Rechtsfreigabe offen:** die zweisprachigen Datenschutz- und Impressumsseiten benennen nun die vom Betreiber am 22.10.2026 zur Wiederverwendung bestätigte Identität/Anschrift, Rollenadressen und bekannte E-Mail-Retention; die Portfolio-Datenflüsse bleiben von ViralSync-SaaS, Stripe, Resend und Social-Provider-Verarbeitung getrennt. Formular-Kurzhinweise nennen Zweck und 90-Tage-Löschung. Offen bleiben Geschäftstätigkeits-/DDG-Prüfung, Datenschutzbeauftragten-/Aufsichts-Zuständigkeit, Interessenabwägung und Rechtsgrundlagen-Freigabe, tatsächliche Provider-Verträge/Standorte/Transfergarantien, Mailprovider des allgemeinen Kontaktpostfachs, Log-/Backup-Retention sowie produktive Cookie-/Cron-Prüfung und qualifizierte Rechtsprüfung. AGB werden für das Portfolio wegen bestätigten fehlenden Vertrags-/Checkout-Angebots nicht ergänzt; dies gilt nicht automatisch für andere Projekte. Bis zur Prüfung bleiben Seiten sichtbar als Entwürfe; keine Konformitätsaussage.
5. **4.5 Wiederherstellung:** Neon-Production-Snapshot in einen isolierten Restore-Branch wiederherstellen, Schema und Stichproben prüfen, Ergebnis und Dauer protokollieren. Keine Wiederherstellung über die produktive Datenbank; Bereinigung nur nach Aufbewahrung des Nachweises.
6. **4.6 CI-Automatisierung:** erst nach stabiler Messbasis Browser-E2E/Axe und Lighthouse-Budgets einführen. Browserabhängige Checks bleiben auf repräsentative Kernrouten begrenzt und haben dokumentierte Retry-/Flake-Regeln.
7. **4.7 Betrieb:** minimale Verfügbarkeits-/Fehleralarme, Rollback-Übung, Dependency- und Secret-Rotation mit Zuständigkeit und Alarmweg festhalten.

**Abnahme**

- Pflicht-E2E- und Accessibility-Checks laufen in CI; kritische Fehler verhindern einen Release.
- Performance-Grenzen werden auf repräsentativen Seiten gemessen und eingehalten oder Abweichungen sind als akzeptierte Ausnahme dokumentiert.
- Restore und Rollback wurden praktisch geprobt; Verantwortlichkeit und Alarmweg sind klar.

## Querschnittsregeln

- Bestehende Architektur gezielt verbessern; keine Komplettneuschreibung, kein Microservice-Split und keine zusätzliche Abstraktion ohne konkreten Nutzen.
- Serverseitige Datenzugriffe bleiben server-only. UI und Verträge importieren keine Implementierungsdetails aus Datenbank oder Admin-Auth.
- Validierung erfolgt an Vertrauensgrenzen; Autorisierung wird serverseitig für jede geschützte Aktion geprüft.
- Geänderte Inhalte und Architekturverträge erhalten passende automatisierte Prüfungen. Tests werden dort ergänzt, wo Verhalten oder Risiko es verlangen.
- Keine vertraulichen Werte in Repository, Dokumentation, Fixtures, Screenshots oder Logs. Secrets liegen ausschließlich in Infisical ([docs/operations/secrets.md](../operations/secrets.md)).
- ADRs dokumentieren Entscheidungen, die spätere Änderungen teuer machen; sie ersetzen keine Umsetzung oder Verifikation.

## Launch-Entscheidung

Ein öffentlicher Relaunch erfolgt erst, wenn Phase 1 und 2 abgenommen sind, kritische öffentliche Routen geprüft wurden und Phase 3 keine Platzhalter mehr enthält. Der Audit-Zielwert „9/10“ wird nicht als Launch-Gate verwendet: Freigabe basiert auf konkreten Sicherheits-, Inhalts-, Funktions- und Betriebsnachweisen.

## Arbeitsstatus

| Phase | Status | Nächster konkreter Schritt |
| --- | --- | --- |
| 0 — Verifizieren & stabilisieren | Site Main-SHA `3bc31aa` und Portal-SHA `f92be7d` bestehen den erweiterten Production-Smoke auf ihren öffentlichen Domains: Site 24/24, Portal 6/6. Apex, `www` und `portal` liefern Vercel aus. | Kontaktzustellung, Owner-Login/Invite und Datenbank-Restore-Probe manuell bestätigen; die CLI deckt diese geschützten Vorgänge bewusst nicht ab |
| 1 — Security & CI-Fundament | umgesetzt; lokale und GitHub-CI-Nachweise grün | unabhängige Prüfung offen |
| 2 — Content & Deployment | Portfolio-Inhalte sind Git/MDX (ADR 0019). PR #29 ist in `main` gemergt; Site-Deployment `dpl_2eqo7YyeoscLwwZxirzPgY5ZFxru` aus `3bc31aa` wurde nach CI und 24/24 Staged-Smoke auf Vercel promotet. Beide Case Studies sind öffentlich; Video Lab besitzt weiterhin keine öffentliche App-Demo. | Beobachten, dass Karten, Cover und externe Verweise aktuell bleiben. Änderungen weiterhin über geschützte Preview, exakten Commit-Smoke und manuelles Promotion-Gate ausliefern |
| Plattform — Datenbank und Secrets | PostgreSQL/Drizzle auf Neon mit Infisical (ADR 0016); `doctor --stage prod` findet alle Pflicht-Secrets. Vercel erwartet für Site und Portal passende Variablennamen in Preview und Production. Audits melden nur ausgemusterte Namen und optionale Admin-Overrides. | Datenbank-Restore-Probe offen. Ausgemusterte Portfolio-Schlüssel nach Dry-Run und Bestätigung der Stilllegung je Stage entfernen; danach beide Audits wiederholen. Keine Produktions-Secrets übertragen oder ausgeben |
| Plattform — Entwicklungsworkflow | Pakete source-first ohne `tsup`/`dist`, pnpm-Catalog und Guard für Paketgrenzen (ADR 0017). `pnpm dev` startete die Site erfolgreich mit injizierten Dev-Secrets; Infisical-Profil `uguroezdamar` ist an dieses Repository gebunden | Dev-Portal separat starten und Entwicklungsworkflow dokumentieren; keine Secrets in Dateien übernehmen |
| Plattform — Inhalte | Projekte, Profil und Werdegang sind Dateien im Repository (ADR 0019); PR #23 ergänzte Neon-Importkatalog und Draft-Generator. ViralSync und Video Lab sind auf Owner-Anforderung veröffentlicht; private Repositories sind nicht verlinkt, synthetische Cover beschriftet und Video Lab als nicht gehostete Projektvorstellung gekennzeichnet. | Fakten, Screenshots, Rechte und öffentliche Links bei jeder neuen Case Study einzeln belegen und freigeben |
| Plattform — Hosting | Vercel (ADR 0020): getrennte Site-/Portal-Projekte; manuelle Production-Promotion; Profil- und Kontogrenzen dokumentiert. Am 21.10. sind Apex, `www` und `portal` auf Vercel verifiziert; Zertifikate und Domain-Smoke sind grün. | Bei späteren Änderungen DNS-only beibehalten und Domain-Smoke nach Deployments ausführen. Kein Cloudflare-Proxy vor Vercel |
| 3 — Portfolio-Erlebnis | A1 am 19.10.2026 visuell vom Owner freigegeben; A2 nutzt einheitliche Projektkarten und Detailseiten. ViralSync und Video Lab sind seit 21.10.2026 auf der Portfolio-Production live; Site-Smoke prüft Karten, Detailrouten, Canonicals, Cover, Sitemap und ViralSync-Ziel-Link. | Für eine spätere Video-Lab-App separate Hosting-/Runtime-/Secret-/Datenstrategie erstellen; bis dahin Portfolioseite als Case Study ohne Demo-Link belassen |
| 3 — Portfolio R3 | R3.1–R3.7 sind umgesetzt. Main `3ece1af` / Deployment `dpl_HJp9k5Hu5AUHFhaNZ7GDP8HSMY9F`; Apex und `www` bestehen je 89/89, inklusive Font-Preload. Vier EN/DE Kernrouten wurden je dreimal mobil gemessen: CLS jeweils 0, LCP-Mediane 2,34–2,43 s, Lighthouse Performance 97–98. | Kein CI-Performance-Budget bis Runner-Streuung bekannt ist. Manuelle Screenreader-/Touch-Geräte-Abnahme, echte Kontaktzustellung, Owner-Login/Invite, Rechtstexte und Neon-Restore-Drill bleiben offen. Phase 4.3 (Kontakt/Navigation-E2E) zuerst ausbauen. |
| Portfolio — GitHub-Katalog | PR #23 ist in `main` gemergt; Discovery, sichere Einzelprüfung, privater Neon-Metadatenkatalog und lokaler Draft-Generator sind implementiert. Main `f92be7d` hat grüne CI, beide Production-Smokes bestanden und ist promotet. | Neon-Dev-Migration angewendet; neun öffentliche Repositories zweimal synchronisiert. Upsert über eindeutige GitHub-ID; fehlende Datensätze werden nicht gelöscht. Fehler-/Rate-Limit-Pfade weiter prüfen. Öffentliche Case Studies bleiben an Fakten- und Owner-Freigabe gebunden. |
| Modellanbieter und Schlüssel | `/models`: Claude (eigener SDK-Adapter), OpenAI, DeepSeek, Kimi, Mistral, Groq, xAI, Together, Fireworks, OpenRouter, Gemini, Modal, Workers AI und eigene OpenAI-kompatible Anbieter. Schlüssel je Mandant AES-GCM-verschlüsselt in D1, nie wieder anzeigbar; Test und Modellliste beim Speichern; Standardmodell je Rolle. `/projects/[id]`: Sprints, Backlog und Planung je Repository ([ADR 0033](../architecture/decisions/0033-model-providers-and-tenant-keys.md)). | Stufen 1–3 umgesetzt; Lagebild, offene Punkte und nächste Stufen (Workflows, Workstations, DevOps-Provisionierung) in [Plan: Von zwei Agenten zur KI-Entwicklungsfirma](../product/agent-company-plan.md) |
| Projekte und Repository-Zugriff | `/projects`: Repositories des eigenen Kontos ansehen und einzeln als Projekt freigeben; nur registrierte Repositories sind für Agenten les- und schreibbar. Neue Projekte schreiben nur auf `agent/…` und öffnen Pull Requests; private Repositories sprechen nur mit Modellen ohne Datenauswertung (Workers AI, Modal; Gemini gesperrt). Organisationen bewusst ausgenommen (ADR 0029). | Feingranularen Token mit „All repositories“ anlegen und setzen (`pnpm ugur api secrets --apply`); Projekt-Auswahl in bestehenden Chats; Repositories anlegen erst nach Prüfung des GitHub-Rechts; Organisationen einzeln entscheiden |
| GitHub App als Zugang | Agenten holen sich Installations-Tokens (JWT, eine Stunde, KV-Cache) statt eines dauerhaften Tokens; Token bleibt Rückfall und zum Anlegen. Anzeige unter `/projects`. App noch anzulegen und zu installieren ([ADR 0031](../architecture/decisions/0031-github-app-access.md)). | In Arbeit |
| SaaS-Weg: Mandanten und One-Click-GitHub | Stufe 1 (Grundlage: `tenant_id`, Namensräume, SQL-Wächter) und Stufe 2 (Verbinden-Fluss, Webhook, Besitzer je Mandant) gebaut; 3 und 4 offen ([ADR 0032](../architecture/decisions/0032-multi-tenant-github-connect.md)): Mandanten, Verbinden-Fluss über die App-Installation, Webhooks, Grenzen je Mandant; Stufenplan 0–4. | Stufe 1 fertig |
| Agentenorganisation und Delivery | `/agents`: 2D-/3D-Büro (Sheet mit Rolle, Aufgaben und Konfiguration; Deep-Link `?agent=`; Aufgaben und Organisation verlinken ins Büro), `/chat`: Threads, Live-Streaming und Freigaben, `/work`: Aufgabenboard mit kontrollierter Chef→QA-Übergabe und menschlicher Abnahme, `/organization`: D1-Katalog plus Owner-Verwaltung für versionierte Rollenprofile und registrierte Instanzen. Änderungen nutzen `organization:write`, Versionsvergleich und Vorher-/Nachher-Audit; aktive Runs blockieren Deaktivierungen. Runtime-Definitionen und Berechtigungen bleiben codeverwaltet. | 1. Task/Run/QA samt Verwaltungsänderungen in API-Dev mit echtem Modell, PR-Diff, Check-Runs, Scope-/Versionskonflikten, Stop/Fehler und Zwei-Browser-Live-Pfad abnehmen. 2. Workstation-/Worktree-Isolation evaluieren, bevor parallele Coding-Runs starten. 3. Work-Items um echte PR-/Commit-/CI-Referenzen und Abhängigkeiten ergänzen. 4. Product/Planning/Tech-Lead-Rollen sequenziell anbinden. 5. Management-/Agent-Detailansichten sowie Kosten-/Delivery-Metriken ergänzen. Produktionsfreigaben bleiben getrennt. Kriterien: [Office-Brain-Roadmap](../architecture/office-brain/roadmap.md), [ADR 0027](../architecture/decisions/0027-agent-organization-catalog.md), [ADR 0028](../architecture/decisions/0028-independent-agent-qa.md), [ADR 0030](../architecture/decisions/0030-owner-geschuetzte-organisationsverwaltung.md). |
| 4 — Production Quality | in Arbeit; R3.6/R3.7-Baseline erledigt; Kontakt-Retention und einheitliches A2.1-Design implementiert, aber noch nicht geprüft/ausgerollt | Migration plus Preview-Smoke für Site/Portal, Cron-Secret und erster Lauf; manuelle Screenreader-/Touch-Abnahme; Owner-/Rechtsfreigabe; Neon-Restore-Drill |

Für Agenten-Infrastruktur, Office und Anwendungen wie Video Studio gilt seit dem 06.12.2026 der [Masterplan Agentenplattform](../product/platform-masterplan.md) ([ADR 0070](../architecture/decisions/0070-one-platform-three-products.md)); er löst den [Masterplan Office](../product/office-master-plan.md) vom 30.11.2026 als Fahrplan ab. Die Zeilen „Agentenorganisation und Delivery“, „SaaS-Weg“ und „Modellanbieter“ oben beschreiben den Stand davor.

## Weiterführende Dokumentation

- [Masterplan Agentenplattform: drei Produkte, eine Infrastruktur](../product/platform-masterplan.md)
- [Masterplan Office: Verlauf und Bausteine bis 06.12.2026](../product/office-master-plan.md)

- [Dokumentationsindex und Dokumentationsregeln](../README.md)
- [Architekturübersicht und Grenzen](../architecture/README.md)
- [Security-Baseline](../security/README.md)
- [Qualitätssicherung und CI](../engineering/quality.md)
- [Abhängigkeiten und Laufzeiten](../engineering/dependency-matrix.md)
- [Content- und Portfolio-Strategie](../product/content-and-portfolio.md)
- [Betrieb, Release und Recovery](../operations/release-and-recovery.md)
- [Audit-Zusammenfassung vom 12.10.2026](../audits/2026-10-12-code-and-architecture-audit.md)
