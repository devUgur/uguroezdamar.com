# ADR 0064: Ein Projekt besitzt mehrere Repositories

- **Status:** angenommen (Owner, 03.12.2026); Schritt P1 gebaut
- **Datum:** 03.12.2026
- **Beteiligte:** Projektverantwortlicher
- **Ersetzt:** [ADR 0034](0034-portfolio-projects-and-repository-access.md) (Portfolio-Projekte als zweite Ebene über Repository-Freigaben)
- **Ergänzt:** [ADR 0029](0029-projects-as-repository-access.md) (Projekte als Repository-Freigabe), [ADR 0062](0062-project-keys-and-git-traceability.md) (Kürzel und Git-Spiegel), [ADR 0063](0063-environments-and-urls-per-project.md) (Apps und Umgebungen)
- **Umsetzung:** [Projekte, Repositories und Variablen](../../product/projects-plan.md), Schritte P1 bis P6

## Kontext

Der Owner am 03.12.2026:
- Ein Projekt soll mehrere GitHub-Repositories verbinden können.
- Unter einem Projekt sollen Umgebungsvariablen liegen (dazu [ADR 0065](0065-project-variables-vault.md)).
- Ein Projekt soll sich einzeln richtig ansehen und einstellen lassen.

Heute:
- Eine Zeile in `projects` ist genau ein Repository (`projects.repo`, Migration `0009`). Daran hängen Kürzel, Tickets, Sprints, Ziel, Richtlinien und der Git-Spiegel.
- `portfolio_projects` (ADR 0034) gruppiert Repository-Freigaben n:m. Es gibt einen Datensatz, die Ebene ist nur im Portal sichtbar, und an ihr hängen weder Tickets noch Kürzel.
- „Projekt“ bedeutet damit zwei verschiedene Dinge, und keine davon hat mehrere Repositories mit gemeinsamem Backlog.
- ADR 0063 legt `project_apps` an einem Projekt an (E1). Ohne Repository-Ebene weiß eine App nicht, aus welchem Repository sie kommt.

## Entscheidung

1. **Das Projekt ist die eine Ebene.** `projects` behält Kürzel, Tickets, Sprints, Ziel, Richtlinien, Platzierung und Profil. Dazu kommt `summary` als Kurzbeschreibung.
2. **Repositories gehören einem Projekt:** neue Tabelle `project_repositories` mit `repo` (owner/name), `role` (`web`, `api`, `mobile`, `infra`, `docs`, `library`, `other` oder leer), `is_primary`, Sichtbarkeit, Standardbranch und Status.
   - Ein Repository gehört höchstens einem aktiven Projekt.
   - Jedes Projekt mit Repository hat genau ein **primäres**.
3. **Schrittweise, ohne Bruch (Expand/Contract):**
   - Die Migration legt für jedes Projekt mit `repo` eine primäre Zeile an.
   - `projects.repo`, `visibility` und `default_branch` bleiben vorerst die Spiegelung des primären Repositorys. Alle Schreibwege der Agenten (Werkzeuge, Webhook-Zuordnung, Datenrichtlinie) lesen weiter nur sie.
   - **Weitere Repositories sind damit zunächst sichtbar und zugeordnet, aber für Agenten nicht beschreibbar.** Sie erweitern die Rechte nicht, bevor P2 den Git-Spiegel und die Werkzeuge je Repository umstellt.
4. **Die Repository-Freigabe aus ADR 0029 bleibt bestehen:** Agenten schreiben nur in registrierte Repositories, auf `agent/…`, per Pull Request. Ein neues Repository am Projekt prüft dieselben Dinge wie das Registrieren: freigegebener Besitzer, Zugang über die GitHub-Verbindung, nicht archiviert.
5. **Portfolio-Projekte gehen auf:**
   - Die Kurzbeschreibung der Portfolio-Projekte wird in `projects.summary` der zugeordneten Projekte übernommen.
   - Route `/api/portfolio-projects` und die Portal-Seite `/portfolio` entfallen.
   - Die Tabellen bleiben als Verlauf lesbar (Datenansicht) und werden in P6 entfernt.
   - Zwei bestehende Projekte zu einem zusammenzulegen (Tickets, Kürzel, Git-Spiegel) macht keine Migration von selbst. Das ist eine eigene Aktion (P6).
6. **API:**
   - `GET /api/projects` liefert je Projekt `summary` und die Repositories.
   - `GET /api/projects/:id` liefert ein Projekt mit seinen Repositories.
   - `PATCH /api/projects/:id` nimmt zusätzlich `name` und `summary`.
   - `POST /api/projects/:id/repositories` (`repo`, `role`), `PATCH /api/projects/:id/repositories/:repoId` (`role`), `DELETE /api/projects/:id/repositories/:repoId` (nicht für das primäre).
   - Alle Schreibwege brauchen den Owner-Scope `providers:write` und schreiben ein Ereignis.
7. **Office:** Die Projektseite bekommt Reiter (Übersicht, Repositories, Planung, Wissen, Einstellungen); die Projektliste zeigt Karten mit Kürzel, Kurzbeschreibung und Repositories.

## Alternativen

- **`portfolio_projects` zur führenden Ebene machen:** verworfen. Kürzel, Tickets, Sprints und Git-Spiegel hängen an `projects`. Sie umzuhängen wäre ein Umbau aller 23 Tabellen.
- **`projects.repo` als Liste (JSON):** verworfen. Keine Eindeutigkeit über Projekte, keine Rolle, kein Index.
- **Primär-Repository sofort frei wechselbar:** zurückgestellt bis P2. Ein Wechsel würde heute den Git-Spiegel zweier Repositories in einem Projekt mischen.

## Folgen

- Migration `0072_project_repositories.sql` und das nachgezogene Postgres-Schema.
- `project_repositories` steht in `TENANT_SCOPED_TABLES` und im Datenkatalog.
- P2 (Git-Spiegel, Webhooks und Werkzeuge je Repository) ist die Voraussetzung dafür, dass Agenten in weiteren Repositories eines Projekts arbeiten. P2 gibt auch `project_apps` aus ADR 0063 (E1, gebaut) den Bezug auf ein Repository; bis dahin gehören die Apps zum primären.

## Rückprüfung

Neu entscheiden, wenn ein Repository in mehreren Projekten gebraucht wird (zum Beispiel eine geteilte Bibliothek) oder Projekte mandantenübergreifend geteilt werden.
