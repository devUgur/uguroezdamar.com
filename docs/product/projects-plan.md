# Projekte, Repositories und Variablen

- **Stand:** 03.12.2026, geprüft gegen den Code auf `dev` (`050283f`); P3 und P4 gebaut am 06.12.2026 als Schritt S5 des [Strukturplans](structure-plan.md)
- **Zweck:** Ein Projekt besitzt mehrere Repositories, hat eigene Umgebungsvariablen und lässt sich auf einer eigenen Seite ansehen und einstellen
- **Besitzer:** Owner (Ugur)
- **Entscheidungen:** [ADR 0064](../architecture/decisions/0064-a-project-owns-repositories.md) (Projekt mit Repositories, ersetzt ADR 0034), [ADR 0065](../architecture/decisions/0065-project-variables-vault.md) (Variablen-Tresor), beide angenommen am 03.12.2026
- **Verhältnis zu anderen Plänen:** Die [Umgebungen](environments-plan.md) E1 bis E4 sind gebaut; ihre Tafel steht im Reiter Übersicht. P2 gibt `project_apps` den Bezug auf ein Repository. Die [Projektfabrik](projektfabrik-plan.md) legt Variablen künftig im Tresor an (B4).

## 1. Befund vom 03.12.2026

| Thema | Stand | Beleg |
| --- | --- | --- |
| Projekt | Eine Zeile `projects` ist genau ein Repository; daran hängen Kürzel, Tickets, Sprints, Ziel, Richtlinien, Git-Spiegel (23 Tabellen) | `migrations/0009_project_repositories.sql` |
| Mehrere Repositories | nur `portfolio_projects` (ADR 0034): ein Datensatz, nur im Portal, ohne Tickets | `migrations/0020_portfolio_projects.sql`, `projects/portfolio.ts` |
| Projektseite | Office und Portal: eine lange Seite mit neun Blöcken; die API hat keinen Endpunkt für ein einzelnes Projekt | `features/projects/ui/ProjectPage.tsx`, `index.ts:648` |
| Umgebungsvariablen | gibt es nicht; ADR 0057 ließ es offen | ADR 0057, „Nicht entschieden“ |
| Verschlüsselung | AES-GCM je Mandant für Anbieter-Schlüssel, GitHub App, Werkzeug-Server | `models/credentials.ts` |
| Umgebungen | entschieden, nicht gebaut | ADR 0063 |

## 2. Zielbild

```
Projekt (Kürzel, Tickets, Sprints, Ziel, Richtlinien, Variablen)
  ├── Repository (Rolle, primär, Branch)      ADR 0064
  │     └── App × Stufe = Umgebung (URL)       ADR 0063
  └── Variablen je Stufe, dazu geteilte Gruppen  ADR 0065
```

**Projektseite im Office** (`/settings/projects/[id]?tab=…`):

| Reiter | Inhalt |
| --- | --- |
| Übersicht | Kurzbeschreibung, Kennzahlen (offene Tickets, Sprints, Repositories), Ziel, Repositories kurz, Umgebungen (ADR 0063) |
| Repositories | alle Repositories mit Rolle und primärem; hinzufügen aus der GitHub-Verbindung, Rolle ändern, entfernen |
| Planung | offene Sprints, Backlog, abgeschlossene Sprints; Sprung zur Tafel |
| Variablen (P3) | Tabelle Name × Stufe, Werte verdeckt, geerbt und fehlend markiert, Vergleich zweier Stufen, Fassungen |
| Verlauf | Commit-Graph (vorhanden, eigene Route) |
| Wissen | Wissen und Gedächtnis, Wissensgraph |
| Einstellungen | Name und Kurzbeschreibung, Kürzel, Profil, Datenrichtlinie, Umsetzung, Projekt entfernen |

## 3. Schritte

| Schritt | Inhalt | Abnahme auf dev | Stand |
| --- | --- | --- | --- |
| **P1 Projekt mit Repositories** | Migration `0072`, API für ein Projekt und seine Repositories, Portfolio aufgelöst, Projektseite mit Reitern, Projektliste als Karten | Ein zweites Repository an ein Projekt hängen; es erscheint mit Rolle, die Agenten schreiben weiter nur ins primäre | gebaut 03.12.2026 |
| P2 Git je Repository | `repository_id` im Git-Spiegel, an Tickets und an `project_apps`; Webhooks und Werkzeuge finden das Projekt über jedes seiner Repositories; Agenten schreiben in das Repository des Tickets; Primär wechselbar | Ein Commit im zweiten Repository mit `KEY-N` erscheint am Ticket und im Verlauf | offen |
| P3 Tresor | Tabellen, Verschlüsselung, API (`/api/projects/:id/variables`), Reiter *Variablen*, Protokoll | Variable je Stufe setzen, verdeckt sehen, aufdecken, Fassung vergleichen | gebaut 06.12.2026 (Strukturplan S5; Nachtrag zu ADR 0065). Der Reiter heißt in der Projektakte *Variablen* |
| P4 CLI und Tokens | `pnpm ugur vars ls|set|rm|diff|run|import|token`; Lese-Token je Projekt und Stufe für CI | `pnpm ugur vars run RC development -- node -e "…"` sieht die Variable; ein GitHub-Workflow liest mit Token | gebaut 06.12.2026. `token create` legt das Token als Actions-Secret ab und zeigt es nie; ein Workflow, der damit liest, ist als Muster beschrieben ([Secrets](../operations/secrets.md#der-tresor-der-projekte)), aber noch in keinem Repository in Betrieb |
| P5 Gruppen und Prüfschritt | geteilte Gruppen mit Reihenfolge; Prüfschritt bekommt nur `development`-Testwerte | Eine Gruppe in zwei Projekten; ein Ticket mit Datenbank-Test läuft grün | Gruppen mit Reihenfolge gebaut 06.12.2026 (mit S5); der Prüfschritt ist offen |
| P6 Aufräumen | Portfolio-Tabellen entfernen; Zusammenlegen zweier Projekte (Tickets, Kürzel als Alias, Git-Spiegel) als Aktion | Zwei Projekte zu einem zusammenführen, alte Kürzel lösen weiter auf | offen |

## 4. Sicherheit

- Weitere Repositories eines Projekts sind bis P2 nur zugeordnet. Alle Schreibwege der Agenten lesen `projects.repo`, das primäre (ADR 0064, Punkt 3).
- Variablenwerte sieht kein Modell und kein Agent (ADR 0065, Punkt 5). Der Wächter-Test aus P3 prüft, dass kein Werkzeug und kein Ereignis die Tabelle `variables` liest.
- Jede Änderung an Repositories und Variablen ist ein Ereignis mit Akteur; Werte erscheinen nie darin.

## 5. Bewusst nicht

- Kein Weiterreichen der Variablen an Vercel oder Cloudflare aus dem Office. Das macht der Deploy-Workflow aus ADR 0063 mit einem Lese-Token.
- Keine Migration der Plattform-Secrets aus Infisical.
- Kein automatisches Zusammenlegen bestehender Projekte durch die Migration.
