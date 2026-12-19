# Nachverfolgbarkeit: Projektkürzel, Ticketnummern, Commit-Graph und Pipeline

- **Stand:** 03.12.2026, geprüft gegen den Code auf `dev` (`4191189`)
- **Zweck:** Jedes Projekt bekommt ein Kürzel und jedes Ticket eine Nummer (`UGR-42`). Commits, Branches, Pull Requests, CI-Läufe und Deployments werden diesen Tickets automatisch zugeordnet. Das Office zeigt je Projekt einen Commit-Graphen wie VS Code und je Ticket, was in Git dazu geschah. Merges und grüne CI führen Tickets ohne Handgriff weiter.
- **Besitzer:** Owner (Ugur)
- **Entscheidung dazu:** [ADR 0062](../architecture/decisions/0062-project-keys-and-git-traceability.md) (angenommen 03.12.2026, mit den Empfehlungen zu NV1 bis NV10)
- **Verhältnis zum Masterplan:** Freigegeben am 03.12.2026; N1 ist gebaut. Er ergänzt die Kette **Ziel → Plan → Ticket → Code → QA → Merge** ([ADR 0059](../architecture/decisions/0059-product-cycle-from-goal-to-merge.md)) um die Spur, die jedes Glied in Git hinterlässt. Die Schritte N1 bis N8 kommen erst nach Freigabe in die Reihenfolge des [Masterplans](office-master-plan.md).

## 1. Kurz

Heute weiß die Plattform, *dass* ein Agent committet und gemergt hat. Sie kann aber nicht zeigen, *welcher* Commit zu *welchem* Ticket gehört, und sie bemerkt nichts, was außerhalb ihrer eigenen Läufe in Git passiert. Merged der Owner einen Pull Request auf GitHub selbst, bleibt das Ticket stehen.

Der Plan schließt diese Lücke mit sechs Bausteinen. Keiner braucht ein neues Framework, eine neue Datenbank oder ein Modell.

| Nr. | Baustein | Kern |
| --- | --- | --- |
| A | **Schlüssel** | `projects.key` (z. B. `UGR`), `tasks.number` je Projekt fortlaufend, Anzeige `UGR-42` überall |
| B | **Konvention** | Kürzel in Branch, Commit, PR-Titel. Schlüsselwörter („Closes UGR-42“) und Git-Trailer (`Refs:`, `Closes:`). Die Plattform schreibt sie für Agenten selbst, ohne Modell |
| C | **Git-Spiegel** | Commits mit Eltern, Branches, Tags, Pull Requests, CI-Zustand und Deployments in D1. Gefüllt über Webhooks, Nachladen beim Verbinden und Abgleich alle 15 Minuten. Diffs werden nicht gespeichert, nur bei Bedarf von GitHub geladen |
| D | **Regeln** | Deterministische Statusübergänge aus Git-Ereignissen über eine zentrale Funktion, mit Protokoll und Beleg (SHA, PR) |
| E | **Oberfläche** | Office: Seite *Verlauf* mit Commit-Graph, Details, Diff und Filtern. Am Ticket ein Block *Entwicklung*, auf der Tafel das Kürzel |
| F | **Pipeline** | GitHub-Umgebungen in den Deploy-Workflows, Check „Nachverfolgung“ an Pull Requests, Release-Notizen für `dev` → `main`, Kennzahlen nach DORA |

## 2. Was heute da ist

Geprüft im Code am 03.12.2026:

| Glied | Stand | Beleg |
| --- | --- | --- |
| Projekt | Eine Zeile je Repository. Die ID ist ein Slug des Repository-Namens (`uguroezdamar`). Es gibt kein Kürzel | `migrations/0001_init.sql:3`, `projects/repositories.ts:136-176` |
| Ticket | UUID, Art `initiative`/`epic`/`story`/`task`, `parent_id`, Status `backlog` … `done`. Keine Nummer je Projekt | `work/tasks.ts:31-46`, Migration `0026` |
| Statusübergänge | Von Hand geprüft im PATCH (`TRANSITIONS`). Automatische Übergänge stehen als rohes SQL an acht Stellen | `workflow/engine.ts` (5×), `workflow/steps.ts:106`, `runtime/task-outcome.ts:122,153`, `work/tasks.ts:651-683`, `workflow/complete.ts:122` |
| GitHub App | Ein Manifest, Rechte `contents`, `pull_requests`, `issues`, `workflows` schreibend, `checks`, `actions`, `statuses` lesend. Ereignisse `issues`, `pull_request`, `check_suite`. **`push` fehlt im Manifest**, obwohl der Webhook ihn verarbeitet | `github/manifest.ts:8-19` |
| Webhook | Signatur in konstanter Zeit, Duplikate über KV (24 h; seit H1 über `github_inbox`). `issues` spiegelt Titel und Text, `push` auf den Zielbranch startet den Indexer und markiert eine geänderte `PRODUCT.md`. **`pull_request` und `check_suite` werden angenommen und verworfen** | `github/webhook.ts:55-178` |
| Issue-Sync | D1 führt. Ein Ticket ↔ ein Issue, Marker `<!-- ugur-task:<id> -->` im Text. GitHub darf weder QA überspringen noch `done` setzen | `github/issues.ts:28`, [ADR 0035](../architecture/decisions/0035-github-issue-and-project-sync.md) |
| Branch und Commit der Agenten | Branch `agent/<slug(titel)>-<taskId[0..6]>`, Commit-Text = Ticket-Titel, Squash-Merge ab Autonomie „Maximal“, danach Issue schließen und Ticket `done` | `nodes/implement.ts:267,465`, `workflow/complete.ts` |
| Gespeicherte Git-Daten | Nur Kanten im Wissensgraphen (`committed`, `opened`, `touches`), `previews.commit_sha`, Ereignis `code_verified`. Check-Runs werden live gelesen, nicht gespeichert | `tools/github.ts:303-324`, `tools/verify.ts:91` |
| Hintergrund | Cron alle 15 Minuten (`runMaintenance`), Durable Objects, `scheduled_jobs`. Keine Queues | `wrangler.jsonc:16`, `maintenance.ts` |
| Office | Projektseite aus `Page`/`Block`, Unterseiten nach dem Muster `/settings/projects/[id]/<sub>` (Beispiel `graph`). Ticketdetail `board/TaskDetail.tsx` im Inspector. Keine Commit-, Branch- oder PR-Felder an `OfficeTask` | `apps/office/src/features/projects/ui/ProjectPage.tsx`, `agents/ui/board/` |
| UI-Bausteine | `table`, `tabs`, `badge`, `scroll-area`, `resizable`, `drawer`, `tooltip`, `kbd`, `avatar`, Recharts. **Keine** Virtualisierung, kein Syntax-Highlighter, keine Diff-Bibliothek | `packages/ui/src/primitives` |
| CI und Commits | `ci.yml` (Lint, Migrationen, Typecheck, Tests, Build), `api-deploy.yml`, `office-deploy.yml`, `node-host-image.yml`. Kein commitlint, keine Hooks, keine Release-Automatik. Commits frei auf Deutsch („Office: …“) | `.github/workflows/` |

**Daraus folgt:** Das Fundament trägt: signierter Webhook, App-Token, Tenant-Prüfung, Ereignisse, Live-Hub, Cron und Szenario-Tests auf SQLite und Postgres. Es fehlen Schlüssel, Spiegel, Regeln und Ansicht. Und die Statusübergänge müssen an eine Stelle, bevor eine dritte Quelle (Git) sie auslöst.

## 3. Vorbilder

| Quelle | Kern | Übernahme |
| --- | --- | --- |
| Jira | Projektschlüssel + fortlaufende Nummer, Smart Commits, Bereich *Development* am Ticket (Branches, Commits, PRs, Builds, Deployments) | Schlüssel und Nummer, Block *Entwicklung* am Ticket. Keine Smart-Commit-Befehle wie `#time`: Die Plattform misst Zeit selbst |
| Linear | Ticket-ID im Branchnamen, Schlüsselwörter („Fixes ENG-123“), Status folgt dem Pull Request: Branch → in Arbeit, PR offen → in Prüfung, Merge → erledigt | Regeln R1 bis R5 (Abschnitt 6) |
| GitHub | Schließende Schlüsselwörter, aber nur in PRs in den Standardbranch. Autolinks (`UGR-<num>` → URL). Seitenleiste *Development* | Autolinks je Repository. Eigene Regeln, weil hier `dev` integriert und nicht der Standardbranch |
| Azure DevOps | `AB#123` verknüpft Commits und PRs mit Work Items; Deployments je Stufe am Work Item | Deployment-Stand je Umgebung am Ticket (N6) |
| Git selbst | Trailer (`Refs:`, `Closes:`, `Co-authored-by:`), lesbar mit `git interpret-trailers` und `%(trailers)` | Trailer als maschinenlesbare Form; Schlüsselwörter im Text als menschliche Form |
| Conventional Commits 1.0 | `typ(bereich): text`, Grundlage für SemVer und Changelogs | Nicht Pflicht (Entscheidung NV6). Nur für Projekte mit `versioning = semver` sinnvoll |
| VS Code „Git Graph“, `git log --graph --topo-order` | Topologische Reihenfolge, Spuren (lanes) je Branchlinie, farbige Kanten, Klick → Details und Diff | Eigener Layout-Algorithmus als reine Funktion (Abschnitt 7) |
| DORA (Four Keys) | Durchlaufzeit, Deploy-Häufigkeit, Fehlerquote von Änderungen, Wiederherstellungszeit | N8, ohne Modell aus dem Spiegel gerechnet |

## 4. Schlüssel (Baustein A)

### 4.1 Projektkürzel

- **Spalte** `projects.key`, Format `^[A-Z][A-Z0-9]{1,5}$` (2 bis 6 Zeichen), eindeutig je Mandant.
- **Vorschlag ohne Modell** aus dem Namen: Anfangsbuchstaben der Wörter, sonst die ersten drei Konsonanten (`uguroezdamar.com` → `UGR`, `ViralSync` → `VS`). Bei Kollision eine Ziffer anhängen. Der Owner bestätigt oder ändert ihn beim Verbinden eines Repositorys und in der Projektseite.
- **Umbenennen** ist erlaubt (Entscheidung NV1). Das alte Kürzel bleibt als Alias in `project_key_aliases`, damit alte Commits weiter auflösen. Ein Alias wird nie an ein anderes Projekt vergeben.
- **Gesperrt** sind Kürzel, die in Commits ständig falsch treffen würden: `UTF`, `SHA`, `ISO`, `HTTP`, `RFC`, `CVE`, `ADR`, `PR`, `CI`. Die Liste steht im Code, nicht im Prompt.

### 4.2 Ticketnummer

- **Spalte** `tasks.number`, fortlaufend je Projekt über alle Arten (Vorhaben, Epic, Story, Task; Entscheidung NV2). Eindeutiger Index `(tenant_id, project_id, number)`.
- **Vergabe atomar** über einen Zähler am Projekt: `UPDATE projects SET next_number = next_number + 1 WHERE … RETURNING next_number - 1`. Das läuft in D1 und Postgres gleich, ohne Lücken bei parallelen Anlagen. Eine Nummer wird nie neu vergeben, auch nicht nach dem Löschen.
- **Rückfüllen** in der Migration: bestehende Tickets je Projekt nach `created_at` durchnummeriert, danach `next_number` gesetzt.
- **Tickets ohne Projekt** bekommen keine Nummer und zeigen weiter ihre Kurz-ID.
- **Auflösen:** `GET /api/tasks/by-key/UGR-42` (auch über Aliase, Groß- und Kleinschreibung egal), im Office die Route `/t/UGR-42` als Weiterleitung zum Ticket.

### 4.3 Wo der Schlüssel erscheint

Tafel (`TaskCard`, `TaskLine`), Ticketdetail, Vorhaben und Plan, Chat (ein `UGR-42` im Text wird ein Link), Freigabekarten, Läufe unter *Verbrauch*, Protokoll und Figuren im Office (S3 im Masterplan: „an jeder Figur das Ticket“). GitHub-Issues heißen `UGR-42: Titel` (Entscheidung NV9). Die Suche springt bei einem Schlüssel direkt zum Ticket.

## 5. Konvention in Git (Baustein B)

### 5.1 Formen eines Bezugs

| Ort | Form | Wirkung |
| --- | --- | --- |
| Branch | `agent/UGR-42-kurzer-titel` (Agenten), `UGR-42-…` oder `<präfix>/UGR-42-…` (Menschen) | Bezug; der Branch gehört dem Ticket |
| Commit-Betreff oder -Text | `UGR-42` irgendwo | Bezug |
| Commit-Text | `Closes UGR-42`, `Fixes …`, `Resolves …`, `Schließt …`, `Behebt …`, auch Listen (`Closes UGR-42, UGR-43`) | Schließender Bezug |
| Git-Trailer | `Refs: UGR-42` / `Closes: UGR-42` am Ende der Nachricht | wie oben, maschinenlesbar |
| PR-Titel | `UGR-42: Titel` | Bezug |
| PR-Text | `Closes UGR-42` | Schließender Bezug für den Merge |
| Revert | `This reverts commit <sha>` | Rücknahme (R7) |
| Cherry-Pick | `(cherry picked from commit <sha>)` | Bezug wird vom Original übernommen |

### 5.2 Ein Parser, rein und getestet

- `parseRefs(text, keys) → { key, number, action: "ref" | "close", source }[]` in `apps/api/src/trace/refs.ts`.
- **Er erkennt nur Kürzel, die es im Mandanten gibt**, einschließlich Aliasen. `UTF-8` oder `SHA-256` treffen deshalb nie.
- Wortgrenzen, keine Treffer in Code-Blöcken und URLs.
- Bezüge über Projekte hinweg im selben Mandanten sind erlaubt: Ein Commit im Repository A darf `VS-12` nennen.
- Tests mit Tabellen aus echten Nachrichten, auch Grenzfällen (Satzzeichen, Listen, Klammern, Großschreibung, Revert, Cherry-Pick).

### 5.3 Wer die Konvention schreibt

- **Agenten:** Die Plattform schreibt sie selbst, deterministisch, nicht das Modell.
  - Branch `agent/<KEY-N>-<slug>` in `nodes/implement.ts` und im Werkzeug `repo_commit_files`.
  - `Refs: UGR-42` als Trailer an jeder Commit-Nachricht der Plattform.
  - Auf dem Rechner hängt `tooling/cli` (node-implement) vor dem Push den Trailer mit `git interpret-trailers` an, falls das CLI ihn vergessen hat.
  - PR-Titel `UGR-42: <Titel>`, PR-Text mit `Closes UGR-42` und Link ins Office.
  - Laufende Branches nach altem Muster bleiben gültig: Die Zuordnung über `tasks.id` im Lauf bleibt der Rückfall.
- **Owner und Menschen:**
  - `pnpm ugur ticket UGR-42` zeigt das Ticket und merkt es sich je Checkout (`git config ugur.ticket`).
  - Ein optionaler `prepare-commit-msg`-Hook unter `tooling/git-hooks/`, eingeschaltet mit `pnpm ugur setup` über `core.hooksPath`, hängt `Refs:` an, wenn noch kein Schlüssel in der Nachricht steht. Er hat keine Abhängigkeit und blockiert nie.
  - Ohne Hook genügt `UGR-42` im Betreff.
- **GitHub:** Autolinks je Repository (`UGR-<num>` → `https://office.uguroezdamar.com/t/UGR-<num>`), angelegt mit `pnpm ugur github autolinks` über die Anmeldung des Owners (Entscheidung NV4). Dann ist jeder Schlüssel in Commits, PRs und Issues auf GitHub ein Link ins Office.

## 6. Git-Spiegel und Regeln (Bausteine C und D)

### 6.1 Datenmodell (D1-Migrationen `0059_project_keys.sql`, `0062_task_transitions.sql`, `0063_git_mirror.sql`, `0066_trace_rules.sql`; Postgres-Schema nachgezogen)

| Tabelle | Inhalt | Schlüssel |
| --- | --- | --- |
| `projects` (+) | `key`, `next_number`, `trace_policy` (JSON, Abschnitt 6.4) | eindeutig `(tenant_id, key)` |
| `project_key_aliases` | altes Kürzel → Projekt | `(tenant_id, key)` |
| `tasks` (+) | `number` | eindeutig `(tenant_id, project_id, number)` |
| `git_commits` | `sha`, `parents` (JSON), `author_name`, `author_login`, `author_hash`, `committer_login`, `authored_at`, `committed_at`, `subject` (300), `body` (4 KB), `co_authors`, `ci_state`, `ci_url`, `run_id` (Agentenlauf, falls bekannt) | `(tenant_id, project_id, sha)` |
| `git_refs` | Branch- und Tag-Köpfe: `kind`, `name`, `sha`, `updated_at` | `(tenant_id, project_id, kind, name)` |
| `pull_requests` | `number`, `title`, `state` (`open`/`closed`/`merged`), `draft`, `head_ref`, `head_sha`, `base_ref`, `merge_commit_sha`, `author_login`, `url`, Zeitstempel | `(tenant_id, project_id, number)` |
| `deployments` | GitHub-Deployment: `environment`, `sha`, `state`, `url`, Zeitstempel | `(tenant_id, project_id, id)` |
| `work_links` | Ticket ↔ Git-Objekt: `kind` (`commit`/`branch`/`pull_request`/`deployment`), `ref`, `action` (`ref`/`close`), `source` (`trailer`/`message`/`branch`/`pr_title`/`pr_body`/`agent`/`manual`), `state` (`linked`/`pending`/`applied`/`rejected`) | eindeutig `(task_id, kind, ref, action)` |
| `git_sync_state` | Fortschritt des Nachladens je Ref: Cursor, fertig, letzter Fehler | `(tenant_id, project_id, ref)` |

**Bewusst nicht gespeichert:**
- **Diffs und Dateiinhalte:** Sie werden bei Bedarf von GitHub geladen. Ein Commit ist unveränderlich, also wird die Antwort je SHA dauerhaft im KV zwischengespeichert.
- **E-Mail-Adressen der Autoren:** Nur Login, Anzeigename und ein Hash mit Mandanten-Salz für die Zuordnung zu Personen ([ADR 0051](../architecture/decisions/0051-every-developer-is-a-person-and-agents-know-the-team.md)). Die Adresse selbst wird nicht gespeichert (NV7).

### 6.2 Füllen: Ereignisse zuerst, Uhren als Fangnetz

| Weg | Auslöser | Was passiert |
| --- | --- | --- |
| Webhook `push` | jeder Push | Commits hinter dem neuen Kopf über die REST-Commit-Liste laden, bis bekannte Geschichte erreicht ist (gebaut statt Compare-API: deckt Force-Push und neue Branches ohne Sonderfall ab). Ohne Antwort von GitHub die Commits des Payloads ohne Eltern. Ref setzen, Bezüge parsen, Regeln nur mit den Commits des Payloads, Live-Ereignis `git_updated` |
| Webhook `create`/`delete` | Branch oder Tag angelegt oder gelöscht | `git_refs` pflegen |
| Webhook `pull_request` | `opened`, `edited`, `reopened`, `ready_for_review`, `converted_to_draft`, `synchronize`, `closed` | PR speichern. Beim Merge die Commits des PR laden (`/pulls/{n}/commits`) und verknüpfen, weil ein Squash-Merge sie aus dem Branch entfernt. Regeln anwenden |
| Webhook `check_suite` | `completed` | CI-Zustand des Commits aus allen Suites (`/commits/{sha}/check-suites`), offene `pending`-Übergänge auflösen |
| Webhook `deployment_status` | Deployment fertig oder fehlgeschlagen | `deployments` pflegen. Vercel meldet seine Deployments schon an GitHub; die eigenen Workflows bekommen `environment:` (N6) |
| Nachladen | Repository verbunden oder Knopf *Neu einlesen* | REST-Commit-Liste des Integrations- und Standardbranchs, 100 je Seite, bis 2.000 Commits oder 12 Monate (NV8). In Abschnitten über `git_sync_state`, fortgesetzt im Cron. GraphQL bleibt eine Option, falls das Ratenlimit drückt |
| Abgleich | Cron alle 15 Minuten (vorhanden) | `GET /repos/{r}/branches` gegen `git_refs`. Abweichungen über die REST-Commit-Liste nachholen, wie beim Push. Ein Request je Projekt. Fängt verlorene Webhooks und Repositories ohne App-Ereignisse |

**Aufbau im Code:**
- `webhook.ts` hat heute 178 Zeilen und wird je Ereignis aufgeteilt: `github/events/push.ts`, `pull-request.ts`, `check-suite.ts`, `deployment-status.ts`. Signatur, Duplikate und Mandantenprüfung bleiben an einer Stelle.
- Der Spiegel lebt in `apps/api/src/trace/`: `mirror.ts` (schreiben), `sync.ts` (nachladen, abgleichen), `refs.ts` (Parser), `rules.ts` (Regeln), `routes.ts` (HTTP).
- Er spricht nur über `SqlPort`, `KeyValuePort` und `fetch` und läuft damit im Worker wie im Node-Host ([ADR 0040](../architecture/decisions/0040-platform-core-and-providers.md), [ADR 0045](../architecture/decisions/0045-agent-runtime-independent-of-durable-objects.md)). Es entsteht kein Cloudflare-Code.
- **Manifest:**
  - neue Ereignisse `push`, `create`, `delete`, `deployment_status`
  - neue Rechte `deployments: read`, für N7 zusätzlich `checks: write`
  - Der Owner muss die geänderten Rechte auf GitHub einmal bestätigen ([ADR 0046](../architecture/decisions/0046-one-github-app-from-a-manifest.md)).

### 6.3 Statusübergänge an einer Stelle

**Vorarbeit, ohne die nichts anderes sicher ist:**
- Eine Funktion `transitionTask(env, { taskId, to, source, actor, evidence, note })` in `work/transition.ts`.
- Sie prüft den Übergang gegen eine Tabelle je Quelle: `owner`, `workflow`, `git`.
- Sie schreibt Status, `completion_note`, `completed_by` und `completed_at` und sendet `task_updated` mit Quelle und Beleg.
- Die verstreuten `UPDATE tasks SET status` gehen alle durch sie (beim Bau waren es neunzehn in neun Dateien).
- Ein Wächter-Test verbietet neue rohe Statusänderungen, wie `tests/api-tenancy.test.ts` es für `tenant_id` tut.

### 6.4 Regeln (deterministisch, ohne Modell)

| Nr. | Ereignis | Bedingung | Übergang |
| --- | --- | --- | --- |
| R1 | Branch mit Schlüssel angelegt oder erster Commit mit Bezug gepusht | Ticket `backlog` oder `ready`, kein laufender Agentenlauf | → `in_progress` |
| R2 | PR geöffnet oder aus Entwurf bereit | Ticket `in_progress`, PR schließt das Ticket oder kommt von seinem Branch | → `review` |
| R3 | PR ohne Merge geschlossen | Ticket `review`, kein weiterer offener PR | → `in_progress` |
| R4 | PR in den Integrationsbranch gemergt | PR schließt das Ticket oder kommt von seinem Branch | → `done`, sobald die CI auf dem Merge-Commit grün ist; bis dahin `pending` am Link |
| R5 | Push direkt auf den Integrationsbranch mit schließendem Bezug | wie R4 | wie R4. Das ist der Weg des Owners, der direkt auf `dev` arbeitet |
| R6 | Bezug ohne schließendes Wort | – | nur Verknüpfung, kein Übergang |
| R7 | Revert eines schließenden Commits im Integrationsbranch | Ticket `done` | → `backlog` mit Hinweis „zurückgenommen in <sha>“ |
| R8 | Deployment erfolgreich | Commit des Tickets ist im ausgelieferten Stand enthalten | kein Statuswechsel; das Ticket zeigt „auf dev seit …“, „in Produktion seit …“ |
| R9 | CI rot auf dem Merge-Commit | Link `pending` | bleibt offen; das Ticket zeigt „CI rot“ mit Link. Der Tagestakt (ADR 0059, Z6) nimmt es auf |

**Leitplanken:**
- **Der Integrationsbranch** ist `dev` bei `write_mode = dev-first`, sonst der Standardbranch. Ein Merge nach `main` ist eine Auslieferung, kein Abschluss.
- **Vorhaben und Epics** bekommen keine Übergänge aus Git. Ihr Fortschritt ergibt sich aus den Kindern.
- **`blocked`** wird von Git nie verlassen.
- **Die Hand des Owners gewinnt.** Setzt er einen Status selbst, wendet Git ihn nicht zurück; einzige Ausnahme ist der Revert (R7).
- **Agenten-Tickets:** Läuft ein Agent am Ticket, steuert der Ablauf (`delivery`) den Status wie heute; R1 bis R3 schweigen dann.
  - R4 gilt auch hier: Merged der Owner den PR eines Agenten auf GitHub, ist das seine Abnahme. Das Ticket wird `done`, statt wie heute stehen zu bleiben.
  - Die Notiz dazu lautet „Gemergt von @login in #12 (abc1234), CI grün“.
- **Idempotent:** Jede Regel wirkt höchstens einmal je `(Ticket, Regel, SHA)`. Doppelte Webhooks, Abgleich und Nachladen ändern nichts zweimal.
- **Nachladen ändert keine Status.** Historische Commits verknüpfen nur. Sonst würde das erste Einlesen eines alten Repositorys hunderte Tickets schließen.
- **Richtlinie je Projekt** (`trace_policy`): `closeOn`: `merge-green` (Vorgabe) | `merge` | `off`; `startOn`: `branch` (Vorgabe) | `off`; `requireRef`: `warn` (Vorgabe) | `off` | `required` (N7); `checks`: `required` (Vorgabe) | `all` (H3).

**Änderung an ADR 0035:** Punkt 2 sagt heute, GitHub dürfe `done` nie setzen. Künftig gilt: Ein **Issue** setzt weiter keinen Status. Ein **Merge** in den Integrationsbranch mit grüner CI darf ein Ticket abschließen, weil der Merge selbst die Abnahme ist (Entscheidung NV3).

## 7. Oberfläche (Baustein E)

### 7.1 Seite *Verlauf* je Projekt (Office)

- **Ort:** `/settings/projects/[id]/history`, Knopf „Verlauf“ im Kopf der Projektseite neben „Wissensgraph“. Neues Feature `apps/office/src/features/history/`.
- **Spalten:** Graph | Betreff mit Ref-Marken (Branch, Tag, `HEAD`, PR `#12`) und Ticket-Chips (`UGR-42` in der Farbe seines Status) | CI-Punkt | Autor (Person oder Mitarbeiter-Avatar mit Link zum Lauf, [ADR 0049](../architecture/decisions/0049-live-transcript-of-agent-runs.md)) | relative Zeit | Kurz-SHA zum Kopieren.
- **Commit-Detail** in einem Drawer:
  - ganze Nachricht mit verlinkten Schlüsseln, Eltern
  - Tickets, PR, CI-Läufe mit Links, Deployments je Umgebung
  - geänderte Dateien mit `+`/`−`, Diff je Datei auf Klick
- **Vergleichen:** zwei Commits markieren → Compare (`base...head`): Commits, Dateien, Tickets dazwischen.
- **Filter:** Branch (Vorgabe: Integrationsbranch mit allen offenen Branches), Autor oder Agent, Ticket, Pfad, Text, **„nur ohne Ticket“**. Damit wird nicht zugeordnete Arbeit sichtbar.
- **Tastatur:** `j`/`k` bewegen, `Enter` öffnet, `Esc` schließt, `/` sucht. Deep-Link `?sha=` und `?ticket=`.
- **Live:** Ereignis `git_pushed` über den Live-Hub; neue Commits erscheinen oben mit Hinweis statt zu springen.

**Graph-Layout** als reine Funktion `layoutGraph(commits) → rows` (`features/history/graph-layout.ts`):
1. Topologische Reihenfolge: Kinder vor Eltern, sonst nach Commit-Zeit, wie `git log --topo-order`.
2. Eine Liste offener Spuren, jede mit dem SHA, den sie als nächstes erwartet.
3. Je Commit:
   - Er nimmt die linkeste Spur, die ihn erwartet. Weitere solche Spuren enden in ihm (Zusammenführung).
   - Ohne wartende Spur öffnet er eine neue.
4. Der erste Elternteil setzt die Spur fort. Jeder weitere Elternteil nutzt eine Spur, die ihn schon erwartet, sonst eine neue (Verzweigung).
5. Ergebnis je Zeile: Spalte, Farbindex, Kanten (`von Spalte → nach Spalte`, gerade oder gebogen).

- Tests mit festen Formen: linear, Merge, Octopus-Merge, Abzweig, Kreuzung, Squash, Force-Push-Lücke.
- Die Farben kommen aus den Chart-Tokens in `globals.css`.
- **Zeichnen:** feste Zeilenhöhe (28 px), ein SVG je sichtbarem Fenster, Laden in Seiten zu 200 Commits per Cursor.
- **Fensterung** selbst gebaut (rund 60 Zeilen), weil die Zeilen eine feste Höhe haben. Keine neue Bibliothek (NV10).

**Diff:**
- GitHub liefert je Datei einen Unified-Patch. Eine kleine Komponente zerlegt die Hunks und zeigt Zeilennummern und `+`/`−` in Token-Farben.
- Große Dateien und Binärdateien zeigen nur den Hinweis und den Link zu GitHub.
- Syntax-Hervorhebung folgt später serverseitig (Entscheidung NV10).

### 7.2 Am Ticket: Block *Entwicklung*

- **Ort:** In `TaskDetail` (Inspector) und auf der Ticketseite, ähnlich dem Bereich *Development* in Jira.
- **Inhalt:**
  - Branches mit Abstand zum Integrationsbranch
  - Commits (Anzahl, aufklappbar)
  - Pull Requests mit Zustand und Prüfern
  - CI des letzten Commits
  - Umgebungen: `dev ✓ seit 14:02`, `Produktion –`
  - Zeitleiste der Git-Ereignisse mit der Regel, die etwas bewirkt hat („R4: abgeschlossen durch Merge #12“)
- **Verknüpfen von Hand** (Commit oder PR zu Ticket) mit Quelle `manual`, für Altbestand.
- **Tafel:** Kürzel vorn auf jeder Karte, darunter kleine Symbole für Branch, PR und CI-Zustand.

### 7.3 Portal

Das Portal zeigt nur das Kürzel in Projekt- und Ticketlisten. Der Verlauf lebt im Office ([ADR 0039](../architecture/decisions/0039-office-as-own-app-on-workers.md)). Ein zweiter Graph im Portal wäre doppelte Pflege.

### 7.3a Seite *Code* je Projekt (Office, 08.12.2026)

`/settings/projects/[id]/code` zeigt die Dateien jedes Repositorys des Projekts wie GitHub: Baum mit Suche, Ordner mit README, eine Datei mit Zeilennummern und Ankern (`#L12`), Bilder, darunter den Verlauf dieser Datei. Repository und Branch sind wählbar, jeder Stand ist eine Adresse. `…/code/compare` vergleicht zwei Branches oder Commits mit allen Patches; aus dem Verlauf einer Datei führt „Änderung“ dorthin. Die Seite *Verlauf* (7.1) bleibt der Graph des Spiegels und hängt mit *Dateien* und *Vergleich* unter einer Navigation.

Gelesen wird live von GitHub (`trace/browse.ts`), nicht aus dem Spiegel, deshalb gehen auch weitere Repositorys eines Projekts, die der Spiegel bis P2 aus [ADR 0064](../architecture/decisions/0064-a-project-owns-repositories.md) nicht kennt. Die Antworten liegen im KV: 30 Tage, wenn sie einen Commit nennen, eine Minute, wenn sie einen Branch nennen. Kein Klon, keine Diffs in der Datenbank (Abschnitt 11).

### 7.4 HTTP-Schnittstelle (`apps/api`, `trace/routes.ts`)

| Route | Zweck |
| --- | --- |
| `GET /api/projects/:id/git/log?ref=&cursor=&limit=&author=&ticket=&path=&q=&unlinked=` | Commits mit Eltern, Refs, Tickets, CI; Grundlage des Graphen |
| `GET /api/projects/:id/git/commits/:sha` | Detail mit Dateien (GitHub, im KV zwischengespeichert) |
| `GET /api/projects/:id/git/commits/:sha/diff?path=` | Patch einer Datei |
| `GET /api/projects/:id/git/compare?repo=&base=&head=` | Commits und Dateien mit Patches zwischen zwei Ständen (`trace/browse.ts`, live von GitHub; Tickets noch nicht) |
| `GET /api/projects/:id/git/repos` | Repositorys des Projekts, das Haupt-Repository zuerst |
| `GET /api/projects/:id/git/branches?repo=` | Branches eines Repositorys, live von GitHub |
| `GET /api/projects/:id/git/tree?repo=&ref=` | Alle Dateien und Ordner eines Branches oder Commits, mit dem Commit, an dem gelesen wurde |
| `GET /api/projects/:id/git/blob?repo=&ref=&path=` | Eine Datei: Text, Bild oder der Grund, warum sie nicht gezeigt wird (binär, über 1 MB) |
| `GET /api/projects/:id/git/history?repo=&ref=&path=&page=` | Commits eines Branches oder einer Datei, neueste zuerst, 40 je Seite |
| `GET /api/projects/:id/git/refs` | Branches und Tags |
| `POST /api/projects/:id/git/sync` | Neu einlesen (Owner, `github:write`) |
| `PUT /api/projects/:id/key` | Kürzel setzen oder ändern (Owner) |
| `GET /api/tasks/by-key/:key` | Schlüssel auflösen |
| `GET /api/tasks/:id/development` | Block *Entwicklung* |
| `POST /api/tasks/:id/links` / `DELETE …/links/:linkId` | Verknüpfen von Hand |
| `GET /api/projects/:id/releases?base=main&head=dev` | Tickets eines Releases, nach Epic gruppiert |

**Alle Routen:**
- sind mandantengebunden: jede SQL-Anweisung mit `tenant_id`, der bestehende Test prüft das
- prüfen die ID mit `isUuid()` oder dem Schlüsselformat
- antworten auf einen Fehler bei GitHub mit einem sichtbaren Fehler statt einer leeren Liste

## 8. Pipeline (Baustein F)

| Teil | Umsetzung |
| --- | --- |
| Deployments sichtbar | `api-deploy.yml` und `office-deploy.yml` bekommen `environment: dev` bzw. `production`. GitHub legt damit Deployments an, `deployment_status` meldet sie. Vercel meldet Site und Portal bereits an GitHub |
| Check „Nachverfolgung“ an PRs | Die API legt je PR einen Check-Run an: verknüpfte Tickets mit Status und Commits ohne Schlüssel. Ergebnis `neutral` bei Lücken (Vorgabe `warn`), `failure` nur bei `requireRef = required`. Braucht `checks: write`. Ein Check der App gilt für jedes verbundene Repository, ohne Workflow-Dateien in fremden Repositories |
| Release-Notizen | `pnpm ugur release notes` holt `/api/projects/:id/releases?base=main&head=dev` und schreibt Markdown für den PR `dev` → `main`: Tickets nach Epic, Commits ohne Ticket gesondert. Der Skill `release` nutzt es |
| Ausgeliefert | Nach dem Deployment in `production` tragen die Tickets des Releases „in Produktion seit …“ (R8). Bei `versioning = semver` kommt die Version aus dem Tag dazu |
| Kennzahlen (DORA) | Je Projekt und Monat: Durchlaufzeit (erster Commit → Produktion), Deploy-Häufigkeit, Fehlerquote (Reverts und Hotfixes je Deployment), Wiederherstellungszeit (rotes Deployment → nächstes grünes), Anteil der Commits mit Ticket. Seite *Qualität* im Office, ohne Modell gerechnet |

## 9. Reihenfolge

Senkrecht geschnitten: Jeder Schritt enthält Daten, API, Oberfläche und Szenario-Test (signierte Webhooks gegen `apiHarness()` auf SQLite und Postgres) und endet mit etwas, das der Owner auf dev in fünf Minuten sieht.

| Schritt | Inhalt | Abnahme auf dev | Hängt ab von |
| --- | --- | --- | --- |
| **N1 Schlüssel** | `projects.key`, Aliase, `tasks.number`, atomare Vergabe, Rückfüllen; Kürzel setzen im Office; Anzeige auf Tafel, Ticket, Chat, Issue-Titel; `/t/UGR-42`, `by-key` | Jedes Ticket zeigt `UGR-…`; ein neues bekommt die nächste Nummer; `/t/UGR-1` öffnet es | – |
| **N2 Statusübergänge an einer Stelle** | `transitionTask`, alle Stellen umgestellt, Wächter-Test | Kein sichtbarer Unterschied; alle bisherigen Tests grün, das Protokoll nennt die Quelle jedes Wechsels | – |
| **N3 Git-Spiegel** | Tabellen, Webhook je Ereignis, Manifest, Nachladen, Abgleich im Cron, Parser, `work_links` | Push auf dev → Commit mit Ticketbezug in Sekunden über die API; ein Repository einlesen | N1 (für Bezüge) |
| **N4 Konvention der Agenten** | Branch `agent/UGR-42-…`, Trailer, PR-Titel und -Text, Trailer im CLI, Hook und `pnpm ugur ticket`, Autolinks | Ein Agenten-Ticket erzeugt Branch, Commit und PR mit Schlüssel; auf GitHub ist `UGR-42` ein Link | N1 |
| **N5 Regeln** | R1 bis R9, `trace_policy`, `pending` bis CI grün, Nachtrag zu ADR 0035 | Commit „Closes UGR-42“ auf dev → CI grün → Ticket `done` mit Beleg. PR auf GitHub von Hand gemergt → Ticket `done` | N2, N3 |
| **H1 Zuverlässige Webhooks** | Eingang `github_inbox`, sofort 202, Verarbeitung danach, Wiederholung im Cron, tote Zustellungen sichtbar; Duplikatschutz in D1 statt KV (Abschnitt 14) | Ein absichtlich scheiternder Webhook steht als `failed`, wird nach der Korrektur im Cron verarbeitet, und das Ticket schließt trotzdem | N5 |
| **H2 Grenzen und Mengen** | D1-Grenzen in beiden Test-Adaptern, Abfragezähler als Wächter, Tickets je Stapel in einer Abfrage, PR-Commits mit Seiten, echte GitHub-Payloads als Fixtures | 2.000 Commits einlesen bleibt unter den Grenzen von D1; die Fixture-Tests spielen echte Zustellungen ab | H1 |
| **H3 CI-Stand** | Wartende Regel fragt sofort einmal nach, Pflicht-Checks des Branchschutzes (`trace_policy.checks`), Fangnetz im Cron nach 5 statt 20 Minuten | „Closes UGR-…“ auf dev → Ticket `done` spätestens eine Minute nach grüner CI | H1 |
| **H4 Gesundheit** | `GET /api/projects/:id/git/health`, `pnpm ugur trace status` und `trace sync`, Prüfung in `pnpm ugur smoke` nach jedem Deploy | `pnpm ugur trace status` zeigt je Projekt Rückstand, letzten Webhook, Fehler und wartende Abschlüsse; ein verlorener Webhook fällt dort auf | H1 |
| **H5 Nacharbeit** | Befunde einer Durchsicht von H1 bis H4: abgebrochene Läufe enden als `dead`, Fangnetz ohne Blockade, Ticketbewegung geht nicht verloren, unlesbarer Branchschutz wartet statt rot, Zeitlimit für GitHub, Eingang je Mandant, `trace retry|dismiss`, `test:pg` in der CI | Keine sichtbare Änderung; `pnpm ugur trace status` zeigt tote Zustellungen mit Id, `dismiss` macht den Smoke wieder grün | H4 |
| **N6 Verlauf im Office** | Layout, Fensterung, Detail-Drawer, Diff, Vergleich, Filter, Live | Projekt → *Verlauf*: Graph wie in VS Code, Klick auf einen Commit zeigt Ticket, PR, CI, Dateien und Diff | N3 |
| **N7 Entwicklung am Ticket und Deployments** | Block *Entwicklung*, Symbole auf der Tafel, `environment:` in den Workflows, `deployment_status`, R8. Seit 03.12.2026 (ADR 0063 angenommen): Deployments, `environment:` und R8 gehen in E1 bis E3 des Plans [Umgebungen je Projekt](environments-plan.md) auf | Ticket zeigt Branch, Commits, PR, CI und „dev ✓ seit …, Produktion –“. Gebaut mit E1 bis E3: Deployments, R8, `environment:` in den Workflows und „Ausgeliefert“ am Ticket | N3, N5 |
| **N8 Pipeline und Kennzahlen** | Check „Nachverfolgung“, Release-Notizen, Skill `release`, DORA-Werte auf *Qualität* | PR ohne Schlüssel zeigt den Hinweis; der PR `dev` → `main` listet seine Tickets; *Qualität* zeigt die vier Werte | N5, N7 |

### Stand N1 (03.12.2026)

| Teil | Stand |
| --- | --- |
| Daten | gebaut: Migration `0059_project_keys.sql`. `projects.key` (eindeutig je Mandant), `projects.next_number`, Tabelle `project_key_aliases`, `tasks.number` (eindeutig je Projekt). Bestehende Tickets je Projekt nach Anlage durchnummeriert; Postgres-Schema nachgezogen |
| Kürzel | gebaut: `trace/keys.ts`. Vorschlag ohne Modell aus dem Namen (`uguroezdamar.com` → `UGR`, `ViralSync` → `VS`), gesperrte Wörter, Ziffer bei Kollision. Ein Projekt ohne Kürzel bekommt es beim Verbinden und beim Laden der Projektliste. `PUT /api/projects/:id/key` (nur der Owner) behält das alte Kürzel als Alias; ein Alias geht nie an ein anderes Projekt, das eigene alte Kürzel lässt sich zurückholen |
| Nummer | gebaut: Vergabe in `createTask`, Zähler und Einfügen in einer Transaktion. Jede Ticketanlage läuft dort durch (Tafel, Planung, Plan-Patch, Ziel, Regression) |
| Auflösen | gebaut: `GET /api/tasks/by-key/UGR-42`, auch über Aliase; im Office `/t/UGR-42` als Weiterleitung auf die Tafel mit geöffnetem Ticket |
| Anzeige | gebaut: Schlüssel auf jeder Karte der Tafel, im Kopf des Tickets im Inspector, in Backlog und Sprints der Projektseite, Kürzel im Seitentitel. Block *Kürzel* auf der Projektseite zum Ändern. Ausgabe der API: `key` und `number` an jedem Ticket, `key` an jedem Projekt |
| GitHub-Issues | gebaut: Titel `UGR-42: Titel`; der Issue-Webhook schreibt den Titel ohne den Schlüssel zurück |
| Beweis | `tests/project-keys.test.ts` (Vorschlag, Sperrliste, Parser, Nummern je Projekt, gleichzeitige Anlage, Ändern mit Alias und Rechten, Auflösen, Issue-Titel), auf SQLite und Postgres |
| Offen | Abnahme auf dev im Browser. Schlüssel im Chat als Link und an den Figuren im Office folgen mit N4 und S3, die Suche nach Schlüsseln mit N6 |

### Stand N2 (03.12.2026)

| Teil | Stand |
| --- | --- |
| Daten | gebaut: Migration `0062_task_transitions.sql`. Tabelle `task_transitions` (von, nach, Quelle `owner`/`workflow`/`git`, wer, warum, Beleg, Zeitpunkt), mandantengebunden, im Datenkatalog unter *Arbeit*; Postgres-Schema nachgezogen |
| Funktion | gebaut: `work/transition.ts`. `transitionStatements` gibt Protokollzeile und Änderung für einen Batch des Aufrufers, `transitionTask` führt beide aus. Ein Wechsel nennt einen Ticket-Id oder eine Bedingung (ein ganzer Sprint, eine Regressionsrunde); protokolliert werden genau die Tickets, die sich bewegen. `done` mit Abnahme setzt Notiz, Abnehmer und Zeitpunkt. Ein unerlaubter Übergang ist ein Fehler im Code (`TransitionError`), nie still ignoriert |
| Tabellen je Quelle | `owner`: die Züge der Tafel wie bisher. `workflow`: Starten, Zurückgeben, Review, QA, Rücksprung nach QA, Blockieren, Abschluss per Merge oder Rundenende. `git`: noch leer, die Regeln kommen mit N5 |
| Umgestellt | Tafel (PATCH), Lauf starten und zurückgeben, QA starten und zurücksetzen, Ende eines Laufs und einer QA, Ablauf-Engine (Start, Warten auf Ugur, weitere Runde, Merge-Konflikt, Sprintstart), Schritt Review, Abschluss nach Merge, Regressionsrunde (Start und Ende), Plan-Patch (Ticket aus dem Plan), Weitergabe an den Entwickler (`delegate`). `task_updated` senden weiterhin die Aufrufer |
| Beweis | `tests/task-transitions.test.ts`: Wächter (kein `status =` in einem `UPDATE tasks` außerhalb von `work/transition.ts`), Regeln je Quelle, Protokoll von Hand und im Bulk, kein Eintrag ohne Bewegung, Abnahme, fremder Mandant; auf SQLite und Postgres. Alle bisherigen Tests unverändert grün |
| Offen | Den Verlauf eines Tickets zeigt das Office mit N7 (Block *Entwicklung*); `transitionsOf` liefert ihn schon |

### Stand N3 (03.12.2026)

| Teil | Stand |
| --- | --- |
| Daten | gebaut: Migration `0063_git_mirror.sql`. `git_commits` (Eltern, Autor als Login, Name und Hash, Betreff, Text, Co-Autoren, CI), `git_refs`, `pull_requests`, `work_links`, `git_sync_state`; mandantengebunden, im Datenkatalog unter *Projekte*; Postgres-Schema nachgezogen. `deployments` folgt mit N7 |
| Parser | gebaut: `trace/refs.ts`. Nur Kürzel des Mandanten samt Aliasen; Trailer, schließende Wörter (auch deutsch, auch Listen), Branchnamen, Revert, Cherry-Pick, Co-Autoren. Nichts aus Code, URLs und E-Mail-Adressen. Adressen werden vor dem Speichern entfernt (NV7) |
| Webhooks | gebaut: `github/webhook.ts` prüft Signatur und Duplikate und verteilt an `github/events/` (`issues`, `push`, `pull_request`, `check_suite`); die Mandantenprüfung steht einmal in `events/projects.ts`. Ein Push holt die Commits hinter dem neuen Kopf mit ihren Eltern von GitHub und setzt den Kopf; ohne Antwort von GitHub bleiben die Commits des Payloads ohne Eltern, und der Abgleich holt den Rest. Ein gemergter PR lädt seine Commits (Squash). Der CI-Zustand kommt aus allen Suites eines Commits |
| Abweichungen | `push` meldet auch angelegte und gelöschte Branches und Tags, deshalb abonniert die App weder `create` noch `delete`. Nachladen über die REST-Commit-Liste statt GraphQL: gleiche Daten, keine zweite Schnittstelle. `deployment_status` kommt mit N7 |
| Fangnetz | gebaut: `trace/sync.ts` im 15-Minuten-Cron (`maintenance.ts`). Abgleich der Branch-Köpfe gegen GitHub, Nachladen von Integrations- und Standardbranch seitenweise bis 2.000 Commits oder zwölf Monate (NV8), fortgesetzt über `git_sync_state`. Budget je Projekt und Tick, wechselnder Startpunkt bei vielen Projekten |
| HTTP | gebaut: `trace/routes.ts`. `GET /api/projects/:id/git/log` (Seiten über `before`, Filter `ticket=UGR-42` und `q=`), `GET …/git/refs` (Köpfe, offene PRs, Stand des Einlesens), `POST …/git/sync` (nur mit `github:write`; ein Fehler bei GitHub ist eine Fehlerantwort, keine leere Liste) |
| Live | Ereignis `git_updated` mit Art (`push`, `pull_request`, `ci`, `sync`) und den genannten Tickets |
| Beweis | `tests/git-mirror.test.ts`: Parser mit Tabellen echter Nachrichten und Grenzfällen, signierte Webhooks gegen ein nachgespieltes GitHub (Push mit Eltern und Bezügen, doppelte Zustellung, Seiten, gelöschter Branch, Push ohne GitHub und Reparatur durch *Neu einlesen*, PR mit Squash-Merge, CI aus mehreren Suites, Cherry-Pick, fremder Mandant, keine Adresse in der Datenbank); auf SQLite und Postgres. `project-keys`, `task-transitions` und `git-mirror` laufen jetzt auch in `pnpm test:pg` |
| Offen | Der Owner abonniert in den Einstellungen der GitHub App einmal das Ereignis *Push* (das Manifest gilt nur für neu angelegte Apps). Danach auf dev: ein Push mit `UGR-…` steht in Sekunden in `git/log`. Die Oberfläche folgt mit N6 (*Verlauf*) und N7 (*Entwicklung*), die Regeln mit N5 |

### Stand N4 (03.12.2026)

| Teil | Stand |
| --- | --- |
| Konvention | gebaut: `trace/convention.ts`, rein und getestet. Branch `agent/UGR-42-<titel>`, Trailer `Refs: UGR-42` (im Trailer-Block, wie `git interpret-trailers`), PR-Titel `UGR-42: …`, PR-Text mit `Closes UGR-42` und Link `…/t/UGR-42` ins Office. Was den Schlüssel schon nennt, bleibt unverändert |
| Agenten | gebaut: `repo_commit_files` hängt den Trailer an jeden Commit eines Tickets, `repo_open_pull_request` setzt Titel und Text, beides von der Plattform, nicht vom Modell; ein Release-PR `dev` → `main` bleibt, wie er ist. Arbeit auf dem Rechner läuft durch dieselben Werkzeuge und bekommt den Branch mit Schlüssel. Der Auftrag des Code-Schritts nennt Schlüssel und Branch. Die Adresse des Office kommt aus `OFFICE_ORIGIN` (wrangler.jsonc je Stufe) |
| Abweichungen | Kein Trailer im CLI des Rechners: Dort committet nie das Coding-CLI, sondern die Plattform über `repo_commit_files`. Der Branch wird im Werkzeug nicht umbenannt: Eine Freigabe nennt den Branch, und laufende Branches nach altem Muster bleiben gültig; die Zuordnung tragen Trailer und PR |
| Menschen | gebaut: `pnpm ugur ticket UGR-42` prüft das Ticket gegen die Agenten-API und merkt es sich (`git config ugur.ticket`), `pnpm ugur ticket clear` vergisst es. Hook `tooling/git-hooks/prepare-commit-msg` (ohne Abhängigkeit, blockiert nie): hängt `Refs:` an, wenn die Nachricht keinen Schlüssel nennt, aus dem gewählten Ticket oder dem Branchnamen; Merges, Squashes und Amends bleiben unberührt. Eingeschaltet von `pnpm ugur setup` oder `pnpm ugur hooks on` (`core.hooksPath`) |
| GitHub | gebaut: `pnpm ugur github autolinks [--apply] [--stage]` legt je Repository eines Projekts `UGR-<num>` → Office der Stufe an, über die Anmeldung des Owners (`gh`), als Probelauf bis `--apply` (NV4) |
| Beweis | `tests/git-convention.test.ts`: Konvention, Werkzeuge gegen ein nachgespieltes GitHub (Commit und PR mit Schlüssel, ohne Ticket und Release unverändert), Hook in einem echten Git-Repository; auf SQLite und Postgres |
| Offen | Auf dev: `pnpm ugur github autolinks --apply` einmal ausführen; ein Agenten-Ticket erzeugt Branch, Commit und PR mit Schlüssel, und der Spiegel (N3) verknüpft sie |

### Stand N5 (03.12.2026)

| Teil | Stand |
| --- | --- |
| Regeln | gebaut: `trace/rules.ts`, deterministisch. R1 (Branch mit Schlüssel oder Commit mit Bezug gepusht), R2 (PR geöffnet oder bereit, kein Entwurf), R3 (PR ohne Merge geschlossen, kein anderer offener PR), R4 (PR in den Integrationsbranch gemergt, schließender Bezug oder Branch des Tickets), R5 (schließender Commit direkt auf den Integrationsbranch), R7 (Revert eines schließenden Commits oder des Merge-Commits). R6 verknüpft nur; R8 und R9 zeigt das Ticket mit N7 |
| Übergänge | Quelle `git` in `work/transition.ts`: `backlog`/`ready` → `in_progress`, `in_progress` ↔ `review`, alles außer `blocked` → `done`, `done` → `backlog`. Nie aus `blocked`, nie nach `qa`. Nur Stories und Tasks |
| Abschluss | R4 und R5 warten als `pending` (Tabelle `trace_rules`, Spalte `ci_sha`) auf die CI des Merge-Commits bzw. des gepushten Kopfs; `check_suite` grün schließt, rot markiert `failed`, ein späterer grüner Lauf schließt noch. Notiz „Gemergt von @login in #12 (abc1234), CI grün“ bzw. „Direkt auf dev in abc1234 von @login, CI grün“, abgenommen von `@login`. Danach wie die Abnahme am Board: ein offener Ablauf endet, der Sprint geht weiter (`deliveryAccepted`). Die schließenden Links zeigen `pending`, dann `applied` |
| Cron | Abschlüsse, die länger als 20 Minuten warten, fragen GitHub nach den Check-Suites; ein Repository ohne CI schließt mit „ohne CI im Repository“ (höchstens 10 Anfragen je Lauf). Seit H3 nach 5 Minuten und nach den Pflicht-Checks, seit H5 auch rote Abschlüsse bis zu einem Tag (Abschnitt 14) |
| Richtlinie | `projects.trace_policy` (Migration 0066), `GET`/`PUT /api/projects/:id/trace-policy`, ändern nur der Owner (`github:write`): `closeOn` `merge-green` \| `merge` \| `off`, `startOn` `branch` \| `off`, `requireRef` (gespeichert, Wirkung mit N7) |
| Leitplanken | Nur Webhooks lösen Regeln aus, nie Nachladen oder Abgleich. Ein Push wirkt nur mit den Commits seiner Nutzlast. Jede Regel wirkt einmal je Ticket und Git-Objekt (PR-Nummer, SHA, Branch; R2 und R3 je Änderung des PR, damit ein wieder geöffneter PR zählt), doppelte Zustellungen ändern nichts. Läuft ein Agentenablauf am Ticket, schweigen R1 bis R3. Ein Merge nach `main` schließt nichts |
| Abweichungen | „Die Hand des Owners gewinnt“ gilt je Git-Objekt: Setzt der Owner ein Ticket zurück, wendet dasselbe Ereignis es nicht erneut an; ein neuer Commit oder PR zum Ticket darf es wieder bewegen |
| Beweis | `tests/git-rules.test.ts` auf SQLite und Postgres: Branch → PR → Merge → CI grün → `done` mit Notiz, Revert → `backlog`; rote, dann grüne CI; `closeOn` `merge` und `off`; PR ohne Merge mit zweitem offenen PR; `blocked`, Epic und Release nach `main` bleiben stehen; Cron schließt ohne CI |
| Offen | Auf dev: ein Commit „Closes UGR-…“ auf `dev` → CI grün → Ticket `done`; ein PR auf GitHub von Hand gemergt → Ticket `done`. Dafür muss die GitHub App das Ereignis **Push** abonniert haben |

- **Nebeneinander möglich:** N1 und N2 haben keine gemeinsamen Dateien. N4 und N6 können parallel laufen, sobald N3 steht.
- **Zuerst N1:** Der Schlüssel ist ohne alles andere sofort nützlich, und jeder spätere Schritt baut auf ihm auf.

## 10. Risiken und Gegenmittel

| Risiko | Gegenmittel |
| --- | --- |
| Falsche Treffer im Text (`UTF-8`, `ISO-9001`) | Nur bekannte Kürzel, gesperrte Liste, Wortgrenzen, keine Treffer in Code und URLs |
| Verlorene Webhooks | Abgleich der Branch-Köpfe alle 15 Minuten; Nachladen auf Knopfdruck |
| Squash- und Rebase-Merges ändern SHAs | Der PR ist das Bindeglied: Beim Merge werden seine Commits geladen und verknüpft. Der Squash-Commit trägt den PR-Titel mit Schlüssel |
| Force-Push und Rebase | Der Graph folgt den aktuellen Refs. Nicht mehr erreichbare Commits bleiben gespeichert, aber ausgeblendet; am Ticket stehen sie als „nicht mehr im Branch“ |
| Altbestand schließt beim Einlesen Tickets | Nachladen verknüpft nur, wendet keine Regeln an |
| Ticket springt gegen den Willen des Owners | Die Hand des Owners gewinnt; `trace_policy` je Projekt; jede Wirkung mit Regel und Beleg im Protokoll |
| GitHub-Ratenlimit (5.000 Anfragen je Stunde und Installation) | REST-Commit-Liste mit 100 Commits je Anfrage (GraphQL nur, falls das Limit drückt), Diffs nur auf Klick und je SHA dauerhaft gecacht, Abgleich mit einem Request je Projekt |
| D1-Größe | Text gekürzt (4 KB), keine Diffs, Nachladen begrenzt (NV8). Grob geschätzt 1 KB je Commit, also 2 MB je 2.000 Commits |
| Personenbezogene Daten | Keine E-Mail-Adressen, nur Login, Name und gesalzener Hash. Private Repositories erscheinen nur im Office hinter der Anmeldung, nie auf der Site |
| Geheimnisse in Commit-Texten | Sie stehen schon auf GitHub. Der Spiegel zeigt sie nur angemeldet; der Secret-Scanner von GitHub bleibt die Instanz dafür |
| Mandanten | Webhook-Pfad wie heute: Nur Mandanten, deren Installation das Ereignis sendet, werden berührt; Test für zwei Mandanten mit demselben Repository |

## 11. Was bewusst nicht passiert

- Keine Anbindung an Jira, Linear oder Azure DevOps. Die Plattform ist das Ticketsystem, GitHub der Code-Host.
- Kein eigener Git-Server, kein Klonen im Worker, keine gespeicherten Diffs.
- Kein Modell beim Zuordnen oder Weiterschalten. Alles ist Regel und damit testbar und kostenlos.
- Keine Smart-Commit-Befehle (`#time`, `#comment`): Zeit und Kommentare entstehen in der Plattform.
- Keine Pflicht zu Conventional Commits (NV6).
- GitHub Projects V2 bleibt ruhend (ADR 0035).

## 12. Entscheidungen des Owners

| Nr. | Frage | Empfehlung |
| --- | --- | --- |
| NV1 | Kürzel 2–6 Zeichen, vom Owner bestätigt, umbenennbar mit Alias? | Ja |
| NV2 | Eine Nummernfolge je Projekt über Vorhaben, Epics und Tickets? | Ja, wie Jira: ein Schlüssel für alles, was man ansprechen will |
| NV3 | Schließt ein Merge in den Integrationsbranch mit grüner CI ein Ticket (Nachtrag zu ADR 0035)? | Ja. Wer merged, hat abgenommen. Ohne diese Regel bleibt jedes von Hand gemergte Ticket stehen |
| NV4 | Autolinks über die Anmeldung des Owners (CLI) statt über das Recht `administration: write` der App? | CLI. Das Recht wäre für einen Link zu breit |
| NV5 | Check „Nachverfolgung“ erst als Hinweis, später je Projekt als Pflicht? Dafür `checks: write` an der App | Ja |
| NV6 | Conventional Commits verpflichtend? | Nein. Pflicht ist nur der Schlüssel. Für Projekte mit `versioning = semver` später als Option |
| NV7 | E-Mail-Adressen der Autoren speichern? | Nein, nur Login, Name und gesalzener Hash |
| NV8 | Tiefe beim ersten Einlesen | 2.000 Commits oder 12 Monate je Branch; mehr auf Knopfdruck |
| NV9 | Issue-Titel auf GitHub mit Schlüssel (`UGR-42: Titel`)? | Ja; die Suche auf GitHub findet Tickets dann über den Schlüssel |
| NV10 | Neue Bibliotheken für Liste und Hervorhebung? | Fensterung selbst bauen. Syntax-Hervorhebung erst nach N6 entscheiden, dann serverseitig (Shiki in Server Components, kein Client-JavaScript) |
| NV11 | Eingang der Webhooks in D1 oder in Cloudflare Queues? | D1 (`github_inbox`) mit Wiederholung im Cron: läuft im Node-Host gleich, keine neue Infrastruktur, Zustand abfragbar. Queues erst, wenn die Menge es verlangt |
| NV12 | Welche CI entscheidet über einen Abschluss? | Die Pflicht-Checks des Branchschutzes, wenn gesetzt; sonst alle Suites mit mindestens einem Lauf |
| NV13 | Wie lange bleiben Zustellungen im Eingang? | 14 Tage, gekürzt auf die gebrauchten Felder; `dead` bis zur Erledigung |

## 13. Verwandte Dokumente

- [ADR 0062](../architecture/decisions/0062-project-keys-and-git-traceability.md): die Entscheidung zu diesem Plan
- [ADR 0026](../architecture/decisions/0026-agent-work-management.md) (Aufgabenfluss), [ADR 0035](../architecture/decisions/0035-github-issue-and-project-sync.md) (Issues), [ADR 0041](../architecture/decisions/0041-initiatives-and-planning-lifecycle.md) (Vorhaben), [ADR 0046](../architecture/decisions/0046-one-github-app-from-a-manifest.md) (GitHub App), [ADR 0059](../architecture/decisions/0059-product-cycle-from-goal-to-merge.md) (Produktzyklus, Tagestakt)
- [Masterplan Office](office-master-plan.md), [Projektfabrik](projektfabrik-plan.md): Neue Fabrikprojekte bekommen Kürzel, Autolinks und Umgebungen gleich beim Anlegen

## 14. Härtung nach der Abnahme von N5 (03.12.2026)

Die erste Abnahme auf dev (UGR-4) lief erst nach zwei Korrekturen durch. Beide Fehler hatten die Tests nicht gefunden. Bevor das Office den Verlauf zeigt (N6), wird das Fundament so gebaut, dass ein Fehler auffällt, wiederholt wird und nichts verloren geht.

### 14.1 Was die Abnahme gezeigt hat

| Befund | Ursache | Folge für den Plan |
| --- | --- | --- |
| Einlesen und jeder Push-Webhook scheiterten auf api-dev („too many SQL variables“) | Eine `IN`-Liste mit 102 Werten. D1 bindet höchstens 100; SQLite und PGlite in den Tests kennen keine Grenze | Behoben (`10bd0c2`). Plattformgrenzen gehören in jeden Test-Adapter: SQLite erledigt, PGlite fehlt (H2) |
| Der Fehler stand nur im Log des Workers; GitHub bekam `202` | `onPush` fängt jeden Fehler und meldet Erfolg. Die Zustellung gilt als erledigt, GitHub stellt nicht von selbst erneut zu | Ein Webhook wird erst gesichert, dann verarbeitet; ein Fehler wird wiederholt und angezeigt (H1) |
| Der Commit wurde trotz grüner CI nie grün | Apps mit Checks-Recht (claude, cursor, northflank) legen je Commit eine Suite an, die ohne Lauf auf `queued` bleibt | Behoben (`8d4efd0`): Suites ohne Lauf zählen nicht. Echte Payloads als Fixtures (H2) |
| Der Abschluss wartet 20 bis 35 Minuten auf den Cron | Kam `check_suite` vor dem Push an oder ging verloren, weiß die wartende Regel nichts von der grünen CI | Beim Anlegen einmal bei GitHub nachfragen; Fangnetz enger (H3) |
| Die Abnahme brauchte ein Hilfsskript mit dem Service-Token | Der Zustand der Nachverfolgung ist nirgends zu sehen, weder im Office noch in der CLI | Gesundheit über API, CLI und Smoke-Test (H4), vor der Oberfläche |

### 14.2 Weitere Schwächen aus der Durchsicht des Codes

- **Synchron im Webhook:** Ein Push lädt Geschichte nach, mit mehreren Anfragen an GitHub und vielen Datenbankabfragen, bevor die Antwort geht. GitHub wartet höchstens 10 Sekunden und wertet längere Antworten als Fehlschlag.
- **Duplikatschutz im KV:** KV ist nur letztlich konsistent (bis etwa 60 Sekunden). Zwei schnelle Zustellungen können beide durchlaufen. Spiegel und Regeln sind idempotent, aber die Arbeit fällt doppelt an.
- **N+1 beim Verknüpfen:** `ticketsOf` fragt je Bezug einzeln. Beim Einlesen von hunderten Commits kommen hunderte Abfragen zusammen; D1 erlaubt je Aufruf eines Workers nur eine begrenzte Zahl (1.000 im bezahlten Plan, 50 im freien).
- **PR-Commits ohne Seiten:** `/pulls/{n}/commits` liest nur die erste Seite (100). GitHub liefert bis zu 250.
- **Alle Suites entscheiden:** Eine rote Vorschau von Vercel hält einen Abschluss auf, auch wenn die Pflicht-Checks des Branchs grün sind.
- **Doku-Drift:** Abschnitt 6.1 und 6.2 beschrieben Compare-API, GraphQL und eine einzige Migration. Korrigiert mit diesem Abschnitt.
- **`rules.ts` trägt drei Aufgaben** (Richtlinie, Regeln, Fangnetz im Cron) und wächst mit H3. Es wird geteilt.

### 14.3 Zielbild

1. **Eingang statt Direktverarbeitung (Transactional Inbox):**
   - Signatur prüfen, dann die Zustellung in `github_inbox` schreiben: `delivery_id` als Primärschlüssel (ersetzt den Duplikatschutz im KV), Ereignis, Aktion, Installation, gekürzter Payload, Zustand `received` | `processed` | `failed` | `dead`, Versuche, letzter Fehler, Zeitstempel.
   - Sofort `202`. Die Verarbeitung läuft danach im selben Aufruf (`waitUntil` im Worker, im Node-Host gleich), ohne Cloudflare-Queues: nur über `SqlPort`, also auf beiden Hosts gleich (ADR 0040, 0045).
   - Handler werfen statt zu schlucken. Ein Fehler setzt `failed`; der Cron wiederholt frühestens nach 1, 5, 15 und 60 Minuten, danach `dead`. `received` älter als 2 Minuten (Aufruf abgebrochen) gilt als `failed`. Seit H5: Der Cron läuft alle 15 Minuten, real also nach 15, 15, 15 und 60 Minuten; ein abgebrochener Lauf gilt nach 10 Minuten als Versuch.
   - Der Payload wird vor dem Speichern auf die gebrauchten Felder gekürzt: keine Diffs, keine Adressen (NV7). Aufbewahrung 14 Tage.
   - Eine Wiederholung verarbeitet die Zustellung so wie beim ersten Mal; Regeln sind schon idempotent.
2. **Grenzen der Plattform im Test:** höchstens 100 gebundene Werte auch im PGlite-Adapter. Ein Zähler je Aufruf: Szenario-Tests prüfen, dass ein Push und ein Einlese-Abschnitt unter einer festen Zahl von Abfragen bleiben.
3. **Mengen statt Einzelabfragen:** Tickets eines Stapels in einer Abfrage auflösen (in Stücken unter der Grenze), Commits und Links in Stapeln schreiben.
4. **Echte Payloads als Fixtures:** `tests/fixtures/github/` mit gekürzten Zustellungen von api-dev (push, pull_request, check_suite mit Suite ohne Lauf, Vercel). Die Szenario-Tests spielen sie ab statt handgebauter Objekte.
5. **CI-Stand:**
   - Eine neue wartende Regel fragt den Stand der Suites sofort einmal bei GitHub nach.
   - `trace_policy.checks`: `required` nimmt nur die Pflicht-Checks des Branchschutzes des Integrationsbranchs, `all` alle Suites mit Lauf. Vorgabe: `required`, wenn der Branch Pflicht-Checks hat, sonst `all`.
   - Das Fangnetz im Cron greift nach 5 statt 20 Minuten.
6. **Gesundheit:**
   - `GET /api/projects/:id/git/health`: letzter Webhook, Kopf des Integrationsbranchs bei GitHub und im Spiegel, Eingänge `failed` und `dead`, wartende Abschlüsse mit Alter, letzter Fehler des Einlesens.
   - `pnpm ugur trace status [--stage]` zeigt das je Projekt; `pnpm ugur trace sync <projekt>` liest neu ein. Das Hilfsskript der Abnahme entfällt.
   - `pnpm ugur smoke` prüft nach jedem Deploy auf dev, dass der Spiegel den Kopf von `dev` hat und kein Eingang `dead` ist.
   - N6 zeigt denselben Zustand im *Verlauf* als kleine Statuszeile.
7. **Schnitt im Code:** `trace/policy.ts` (Richtlinie), `trace/rules.ts` (Regeln), `trace/settle.ts` (CI-Stand und Fangnetz), `github/inbox.ts` (Eingang, Wiederholung). Routen enthalten keine Logik.

### Stand H1 (03.12.2026)

| Teil | Stand |
| --- | --- |
| Eingang | gebaut: Migration `0067_github_inbox.sql`, `github/inbox.ts`. Jede signierte Zustellung außer `ping` wird gekürzt gespeichert (`trimPayload`: nur gelesene Felder, Dateilisten nur `PRODUCT.md`, keine Adressen; Commit-Autoren ohne E-Mail, ihr Hash fehlt deshalb im Notweg ohne GitHub). `delivery_id` ist der Duplikatschutz; der Marker im KV entfällt |
| Antwort | `github/webhook.ts`: Signatur, sichern, sofort `202 {queued}`; die Verarbeitung läuft über den neuen `BackgroundPort` (`platform/ports.ts`) nach der Antwort, im Worker über den Kontext der Anfrage, im Node-Host losgelöst. Verteilt wird in `github/events/index.ts` (`handleEvent`), Installationen eingeschlossen |
| Fehler | Push- und PR-Handler sammeln die Fehler je Projekt und werfen am Ende; die anderen Projekte und der Indexer laufen weiter. Ein Wurf setzt `failed` mit Fehlertext |
| Wiederholung | Im Cron (`retryInbox`): `failed` nach 1, 5, 15 und 60 Minuten, nach dem fünften Versuch `dead`; ein Lauf, der länger als 2 Minuten in `processing` steht, gilt als abgebrochen. Erledigte Zustellungen werden nach 14 Tagen gelöscht, tote bleiben. „Redeliver“ auf GitHub verarbeitet eine gescheiterte Zustellung sofort neu, eine erledigte nie doppelt |
| Owner | `GET /api/github/inbox?state=…` (Zähler und letzte 100) und `POST /api/github/inbox/:delivery/retry`, nur der Owner der Plattform (`github:write`): Zustellungen tragen beim Eingang noch keinen Mandanten |
| Beweis | `tests/github-inbox.test.ts` auf SQLite und Postgres: Netz weg → `failed` → nach 61 Sekunden im Cron verarbeitet, das Ticket bewegt sich trotzdem; Wartezeiten 60/300/900/3600 und `dead`; Owner-Wiederholung; Redeliver; abgebrochener Lauf; Aufräumen; gekürzte Daten ohne Adressen. Die übrigen Webhook-Tests laufen unverändert durch den Eingang (der Harness wartet die Arbeit nach der Antwort ab) |
| Offen | Auf dev beobachten: `GET /api/github/inbox` zeigt nach dem nächsten Push `processed`. Sichtbar für den Owner ohne Hilfsskript erst mit H4 (`pnpm ugur trace status`) |

### Stand H2 (03.12.2026)

| Teil | Stand |
| --- | --- |
| Grenzen | gebaut: `platform/limits.ts` hält die Grenzen von D1 für alle Hosts fest (100 gebundene Werte je Anweisung, 1.000 Abfragen je Aufruf, ein Batch zählt als eine) und bringt `inChunks` mit. Der SQLite- und jetzt auch der Postgres-Adapter weisen mehr als 100 Werte ab, auch auf dem Node-Host: was auf Cloudflare scheitert, scheitert überall |
| Zähler | `tests/_helpers/count-queries.ts` zählt die Abfragen wie D1. Der Harness hält jede Anfrage samt der Arbeit nach der Antwort an 1.000 und gibt die Zahl zurück (`queries`) |
| Mengen | `mirror.ts`: die Tickets eines Stapels in einer Abfrage je Projekt und 90 Nummern (`ticketResolver`), Cherry-Picks gesammelt. Ein Push mit 250 Commits, die Tickets nennen: 280 → 32 Abfragen. 2.000 Commits einlesen: 2.926 → 155, vorher das Dreifache dessen, was D1 erlaubt |
| PR-Commits | Ein gemergter Pull Request liest bis zu drei Seiten (GitHub liefert höchstens 250) |
| Fixtures | `tests/fixtures/github/`: PR #60 und die Check-Suites eines Commits auf dev aus der echten API, gekürzt wie im Eingang, ohne Adressen. `tests/github-fixtures.test.ts` spielt sie ab; Suites ohne Lauf von claude, cursor und northflank halten den Abschluss nicht auf. Neu: `GET /api/github/inbox/:delivery` zeigt dem Owner eine gespeicherte Zustellung samt Payload |
| Beweis | `tests/git-limits.test.ts` und `tests/github-fixtures.test.ts` auf SQLite und Postgres |
| Auf dev | Nach dem Deploy: der Eingang auf api-dev zeigt 50 verarbeitete und 11 übergangene Zustellungen, keine gescheiterte oder tote (H1 bestätigt). Vier davon sind jetzt Fixtures: ein Push auf `dev` mit seiner Check-Suite, ein Push und ein PR eines Agenten in `mein-neues-projekt` (`MNP-17`), der im Test das Ticket über R1 und R2 bis *Prüfung* bewegt |

### Stand H3 (03.12.2026)

| Teil | Stand |
| --- | --- |
| Schnitt | gebaut: `trace/policy.ts` (Richtlinie, `ruleProject`), `trace/rules.ts` (R1 bis R7), `trace/ci.ts` (welche CI zählt, Fragen an GitHub), `trace/settle.ts` (Abschluss nach einer Check-Suite und Fangnetz im Cron). Routen und Handler rufen nur noch diese Module |
| Sofort fragen | Ein neuer wartender Abschluss (R4, R5) fragt GitHub einmal nach der CI seines Commits. War die CI schon fertig, bevor Push oder Merge ankamen, schließt das Ticket sofort. Ist GitHub nicht erreichbar, zählt das Grün des Spiegels; sonst wartet der Abschluss |
| Pflicht-Checks | `trace_policy.checks`: `required` (Vorgabe) nimmt die Pflicht-Checks des Integrationsbranchs aus dem klassischen Branchschutz und den Rulesets zusammen. Ein Check zählt als Check-Run dieses Namens (von der App, wenn die Regel sie nennt) oder als Commit-Status dieses Kontexts. Verlangt der Branch keinen Check oder ist der Schutz nicht lesbar, entscheiden alle Suites mit Lauf (strenger, nie lockerer). `all` nimmt immer alle Suites: Eine rote Vorschau hält den Abschluss dann auf. Der Spiegel zeigt weiter den Stand aller Suites |
| Check-Suite | Der Webhook fragt nur, wenn ein Abschluss auf den Commit wartet, und auch, solange eine andere Suite noch läuft: Mit Pflicht-Checks hält eine laufende Vorschau nichts auf |
| Fangnetz | Der Cron fragt ab 5 statt 20 Minuten Wartezeit, höchstens 10 Commits je Lauf. Die am längsten nicht gefragten kommen zuerst (`trace_rules.checked_at`, Migration 0068), damit ein Pflicht-Check, der nie meldet, die anderen nicht aufhält. Der Cron läuft alle 15 Minuten (ADR 0059): Ohne Webhook schließt ein Ticket so nach höchstens 20 statt 35 Minuten. Mit Webhook oder fertiger CI geschieht es sofort |
| Fixtures | Aus der echten API dieses Repositorys: `rules-branches-main.json` (Ruleset von `main` verlangt `validate` von GitHub Actions, App 15368), `branch-main.json`, Check-Runs und Status von `c314bd7` |
| Beweis | `tests/git-ci.test.ts` auf SQLite und Postgres: Pflicht-Checks aus echten Antworten, Status-Kontexte, fremde App mit gleichem Namen; Richtlinie `checks`; Abschluss beim Push, wenn die CI vorher fertig war; Pflicht-Check grün bei roter Vorschau und laufender Suite schließt, mit `all` scheitert derselbe Stand; Fangnetz nach 5 Minuten in der Reihenfolge des letzten Fragens |
| Offen | Auf dev beobachten: Ein „Closes UGR-…“ auf dev schließt das Ticket mit der grünen CI ohne Cron. Commit-Status-Ereignisse (`status`) abonniert die App nicht: Ein Pflicht-Check, der nur als Commit-Status meldet, schließt über das Fangnetz |

### Stand H4 (03.12.2026)

| Teil | Stand |
| --- | --- |
| API | gebaut: `GET /api/projects/:id/git/health` (`trace/health.ts`), für jeden Aufrufer des Mandanten. Letzter Webhook des Repositorys, Kopf des Integrationsbranchs bei GitHub und im Spiegel, Eingänge `failed` und `dead` dieses Repositorys mit letztem Fehler, wartende Abschlüsse (Anzahl, ältester, die ersten 20 mit Schlüssel), Stand des Einlesens. Die API entscheidet: `problems` (toter Eingang, Spiegel nicht auf dem Kopf) machen `ok: false`, `warnings` (gescheiterte Zustellung, Abschluss wartet über 30 Minuten, Fehler beim Einlesen, GitHub nicht erreichbar, noch kein Webhook) brauchen nur einen Blick. Projekt ohne Repository: 409 |
| CLI | `pnpm ugur trace status [projekt] [--stage]` zeigt das je Projekt und endet mit 1 bei einem Problem; `pnpm ugur trace sync <projekt>` liest neu ein (als Owner). Der Aufruf der Agenten-API liegt in `tooling/cli/src/lib/agent-api.ts`. Das Hilfsskript der Abnahme entfällt |
| Smoke | `pnpm ugur smoke --api <url> [--project <id>]`: Spiegel auf dem Kopf, kein toter Eingang, Projekt gesund; bis zu sechs Versuche im Abstand von 10 Sekunden, weil ein Push GitHub einige Sekunden vor seinem Webhook erreicht. `api-deploy.yml` ruft ihn nach jedem Deploy auf dev auf (Token aus `API_SERVICE_TOKEN`, sonst Infisical) |
| Beweis | `tests/git-health.test.ts` auf SQLite und Postgres: gesund nach einem Push; Spiegel hinter GitHub, toter und gescheiterter Eingang, langer Abschluss, fremdes Repository zählt nicht; dieselbe Antwort in der Ausgabe der CLI und im Smoke; 409 und 404 |
| Offen | Die kleine Statuszeile im *Verlauf* kommt mit N6 und liest dieselbe Route (erledigt, siehe Stand N6) |

### Stand N6 (03.12.2026)

| Teil | Stand |
| --- | --- |
| Ort | gebaut: `/settings/projects/[id]/history`, Knopf *Verlauf* im Kopf der Projektseite (nur mit Repository). Feature `apps/office/src/features/history/` |
| Graph | `graph-layout.ts`, rein: `topoOrder` (Kinder vor Eltern, sonst Zeit; ein verstellter Uhrzeiger zieht keine Linie nach oben) und `layoutGraph` (Spuren wie in Abschnitt 7.1, eine Farbe je Spur aus den Chart-Tokens). Je Zeile ein SVG mit 28 px Höhe, nur Attribute und Token-Klassen. Merges als hohler Punkt |
| Zeile | Branches und Tags (Integrationsbranch hervorgehoben), offene PRs am Kopf-Commit, Ticket-Chips mit Statusfarbe, Betreff, CI-Punkt, Autor, relative Zeit, Kurz-SHA |
| Detail | Seitenpanel (Sheet, nicht modal: es bleibt offen, während man in der Liste wechselt): ganze Nachricht, Autor und Co-Autoren, SHA zum Kopieren, Eltern als Sprung, Branches, CI mit Link, Tickets mit Link auf `/t/UGR-42`, PRs mit Zustand, geänderte Dateien mit `+`/`−`, Diff je Datei auf Klick mit Zeilennummern |
| API | `GET …/git/commits/:sha` (Spiegel, PRs über Kopf- oder Merge-SHA, Dateien von GitHub ohne Patches) und `GET …/git/commits/:sha/diff?path=` (`trace/commit.ts`). Die Antwort von GitHub liegt je Mandant, Repository und SHA 30 Tage im KV; ein Patch über 100 KB und alles über 2 MB je Commit nur mit Hinweis auf GitHub. `git/log` dazu mit `author=` und `unlinked=1`, `git/refs` mit `repo`, `defaultBranch` und `integration`. Das Lesen des Spiegels steht jetzt in `trace/log.ts` |
| Filter | GET-Formular, jede Ansicht ist ein Link: Betreff oder SHA, Ticket, Autor, *nur ohne Ticket*. Deep-Link `?sha=` öffnet einen Commit |
| Tastatur | `j`/`k` wechseln (bei offenem Panel wechselt es mit), `Enter` öffnet, `Esc` schließt, `/` springt in die Suche |
| Mengen | Seiten zu 200 Commits, *Ältere laden* per Cursor. Statt eigener Fensterung `content-visibility: auto` je Zeile: Der Browser zeichnet nur, was zu sehen ist, ohne Inline-Styles und ohne Bibliothek (NV10) |
| Status | Zeile über dem Graphen aus `git/refs` und `git/health` (H4): Kopf des Integrationsbranchs, Branches, offene PRs, letzter Webhook, wartende Abschlüsse; Probleme rot, Hinweise grau. Der Owner liest mit *Neu einlesen* neu ein |
| Beweis | `tests/git-history.test.ts` auf SQLite und Postgres: Layout (linear, Merge, zwei Köpfe, Octopus, Kreuzung, unbekannte Eltern, verstellte Uhr), Detail mit Tickets, PR und Dateien, Diff, Cache (GitHub einmal gefragt), Fehler ohne GitHub, Filter `author` und `unlinked` |
| Offen | **Vergleichen** (zwei Commits markieren, `compare`) und **Live** (`git_updated` über den Live-Hub, neue Commits mit Hinweis oben) folgen. Bis dahin lädt die Seite beim Öffnen neu. Filter nach Pfad braucht GitHub je Commit und bleibt offen |

### Stand H5 (03.12.2026)

Eine Durchsicht von H1 bis H4 nach der Abnahme von H4 fand Fehler, die erst unter Last oder bei Störungen auffallen. Behoben, jeweils mit Test auf SQLite und Postgres:

| Befund | Korrektur |
| --- | --- |
| Ein Lauf, der ohne Ende abbricht (Zeitlimit, Abfragegrenze, Absturz), wurde nie `dead`: Der Cron nahm ihn jeden Lauf wieder auf | Ein abgebrochener Lauf zählt als Versuch; beim fünften wird die Zustellung `dead` mit „Lauf ohne Ende abgebrochen“ (`github/inbox.ts`). Als abgebrochen gilt ein Lauf nach 10 statt 2 Minuten, länger dauert keiner |
| Auf dem Node-Host konnte ein langsamer, schon aufgegebener Lauf das Ergebnis des nächsten überschreiben | Die Versuchsnummer ist der Anspruch: Nur der Lauf, der sie hält, schreibt sein Ergebnis |
| Wartende Abschlüsse eines archivierten Projekts wurden nie als gefragt markiert und hielten ab 10 Stück das Fangnetz für alle auf | Jeder Abschluss wird vor der Frage markiert, auch ohne aktives Projekt (`trace/settle.ts`) |
| R1, R2, R3 und R7 merkten sich die Regel vor der Bewegung; scheiterte die Bewegung, änderte die Wiederholung nichts mehr | Eine Bewegung, die wirft, gibt ihren Anspruch zurück; die nächste Zustellung holt sie nach (`trace/rules.ts`) |
| War der Branchschutz einmal nicht lesbar, zählten alle Suites; eine rote Vorschau setzte den Abschluss auf `failed`, und der Cron fragte nie wieder | Unlesbarer Branchschutz ist ein unbekanntes Urteil, der Abschluss wartet (`trace/ci.ts`). Zusätzlich fragt das Fangnetz rote Abschlüsse einen Tag lang nach, falls ein grüner Neulauf seinen Webhook verlor. `app_id: -1` (beliebige App) zählt wie ohne App |
| Anfragen an GitHub hatten kein Zeitlimit; ein Netzfehler war kein GitHub-Fehler: Health antwortete 500, das Fangnetz brach ab, der Push verlor seinen Rückfall auf den Payload | 15 Sekunden je Anfrage (`trace/github.ts`, `github/app.ts`, `github/issues.ts`); keine Antwort gilt wie ein 5xx als „GitHub nicht erreichbar“ |
| Health zeigte jedem Mandanten mit demselben Repository Fehlertexte des anderen; eine tote Zustellung ließ sich nur wiederholen, nicht aufgeben | Fehler und Ids des Eingangs sieht nur der Owner der Plattform, die anderen die Anzahl. `POST /api/github/inbox/:id/dismiss` und `pnpm ugur trace retry|dismiss <id>`; eine aufgegebene Zustellung wird `ignored` mit ihrem Fehler und nach 14 Tagen gelöscht |
| Kleineres | Cherry-Picks erben Bezüge nur aus demselben Projekt; Index `idx_trace_rules_waiting` (Migration 0070) für die Frage des Crons; „1 Commit“ statt „1 Commits“ in der CLI |
| CI | `pnpm test:pg` läuft in der CI, damit Fehler, die nur auf Postgres auftreten, nicht erst lokal auffallen. Der Postgres-Hänger von `api-quality` aus H4 ließ sich nicht nachstellen (allein 4 s); er lag an der Last des Rechners |

Bewusst offen: Ein Force-Push mit sehr vielen „Closes“ kann die Grenze von 1.000 Abfragen je Aufruf erreichen (dann wird die Zustellung `failed` und der Cron versucht es erneut); bei mehr als 100 Check-Runs je Commit liest das Urteil nur die ersten 100; `status`-Ereignisse sind nicht abonniert, ein Pflicht-Check, der nur als Commit-Status meldet, schließt über das Fangnetz.

### 14.4 Was gleich bleibt

- Die Regeln R1 bis R7, ihre Leitplanken und die Richtlinie aus N5.
- Webhooks zuerst, Uhren als Fangnetz; Nachladen bewegt keine Tickets.
- N6 bis N8 wie geplant, nach H1 bis H4.

