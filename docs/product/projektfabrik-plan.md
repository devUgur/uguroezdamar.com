# Projektfabrik: ein neues Projekt vom Wunsch bis zum Löschen, automatisch

- **Stand:** 03.12.2026, geprüft gegen den Code auf `dev` (`58f2031`); Abschnitt 12 hält fest, was der [Strukturplan](structure-plan.md) mit S7 am 07.12.2026 davon gebaut hat und was dabei anders wurde
- **Zweck:** Analyse, wie weit die Plattform davon entfernt ist, ein neues Projekt vollständig automatisch anzulegen, zu bauen, zu prüfen und wieder abzubauen, und ein Plan dafür
- **Besitzer:** Owner (Ugur)
- **Verhältnis zum Masterplan:** Vorschlag. Er holt „Projektvorlagen“ und „DevOps-Provisionierung“ aus der Park-Liste des [Masterplans](office-master-plan.md) (Abschnitt 3). Das ist Entscheidung P1 unten. Bis dahin gilt die Reihenfolge des Masterplans.

## 1. Kurz

Die Kette **Ziel → Plan → Ticket → Code → QA → Merge** steht und ist getestet ([ADR 0059](../architecture/decisions/0059-product-cycle-from-goal-to-merge.md), Z1–Z4). Für „Ich lege ein neues Projekt an, beantworte ein paar Fragen mit Ja oder Nein, und am Ende läuft ein getestetes Projekt mit Backend, Frontend und eigenen Umgebungen, das ich danach wieder löschen kann“ fehlen **sieben Bausteine**. Keiner davon braucht ein neues Framework. Alle passen auf die vorhandene Workflow-Engine, die Policy und die Ports (ADR 0040).

| Nr. | Baustein | Stand heute | Abstand |
| --- | --- | --- | --- |
| B1 | Entscheidungsfragen mit Ja/Nein, Auswahl und Empfehlung | gebaut als F1 (03.12.2026): `ask_owner` fragt Ja/Nein, Auswahl oder frei, mit Empfehlung; höchstens fünf Fragen, nur in einem Vorhaben | erledigt |
| B2 | Projekt-Blaupause: Fragebaum, Stack, Vorlage | Profile mit Fragen als Freitext (`profiles/catalog.ts`), `PRODUCT.md`-Vorlage; keine Code-Vorlage, kein gespeicherter Stack | mittel |
| B3 | Repository-Lebenszyklus | `repo_create` legt nur auf dem persönlichen Konto an, mit dem persönlichen Token; kein Löschen, keine Rulesets, keine Secrets oder Umgebungen in GitHub | mittel |
| B4 | Umgebungen und Secrets je Projekt | gibt es nicht; ADR 0057 nennt den Grund (Abfluss aus dem Container) | groß, vor allem Sicherheit |
| B5 | Preview und Deploy erzeugter Projekte | `preview_deploy` ist Code, die Workstation ist aus (ADR 0036 ruht) | mittel |
| B6 | Inventar aller angelegten Ressourcen und Abbau | gibt es nicht; `DELETE /api/projects/:id` archiviert nur die Zeile | mittel |
| B7 | End-to-End-Abnahme des ganzen Ablaufs | Szenario-Tests decken einzelne Glieder ab, keiner die ganze Kette | mittel |

**Sind die Berechtigungen da?** Nein. Abschnitt 4 nennt jede fehlende Berechtigung. Das Wichtigste: Die GitHub App darf heute keine Repositories anlegen oder löschen, und es gibt keine Maschinenidentität für Infisical, Neon oder Vercel. Alles läuft über persönliche Anmeldungen des Owners.

**Geht das voll automatisch?** Ja, mit einer Bedingung: Automatisch angelegt und gelöscht wird nur in einem **abgegrenzten Sandkasten** (eigene GitHub-Organisation, eigenes Infisical-Projekt je Fabrikprojekt, eigenes Neon-Projekt für die Fabrik). Dort darf die Plattform ohne Rückfrage löschen. Außerhalb davon bleibt jedes Anlegen und Löschen eine Freigabe des Owners.

## 2. Was heute schon trägt

Geprüft im Code am 03.12.2026:

| Glied | Stand | Beleg |
| --- | --- | --- |
| Repository anlegen | teilweise: privat, mit `auto_init`, nur Owner-Mandant, nur persönliches Konto, immer mit Freigabe | `projects/repositories.ts:180-198`, Werkzeug `repo_create` (`tools/workspace.ts:65-77`), nur der Chef hat es |
| Ziel als `PRODUCT.md`, Bestandsaufnahme | gebaut (Z3) | `workflow/onboarding.ts`, `projects/goal.ts` |
| Rückfragen und Brief | gebaut, Freitext | `tools/work.ts:109-130`, Tabelle `owner_questions` |
| Plan, Tickets, Sprints, Issues | gebaut | `workflow/planning.ts`, `engine.ts` (`approvePlanning`, `publishBacklog`) |
| Code schreiben | gebaut: Coding-CLI im Docker-Container auf dem eigenen Rechner, Egress-Allowlist, Abo oder API-Schlüssel; Rückfall Cloud | `tooling/cli/src/commands/node-implement.ts`, `nodes/implement.ts`, `nodes/placement.ts` |
| Prüfen | gebaut: `check` im Container, dann GitHub-CI lesen | `tools/verify.ts`, `node-job.ts` |
| QA, Nacharbeit, Merge | gebaut, Merge ab „Maximal“, nie bei geschützten Dateien | `workflow/delivery.ts`, `workflow/complete.ts` |
| Verfolgen | gebaut: Ereignisse als Protokoll, `runs`/`model_calls`/`tool_calls`, Bewertungen je Schritt, Abo-Kontingent | ADR 0049, 0053, 0057; `workflow/scorers.ts`, `usage/coder-quota.ts` |
| Wiederholbare Läufe | gebaut für Tickets (Regressionsrunden mit festem Ausgangsstand, Aufräumen von PRs und Branches) | `evaluation/regression.ts:345-379` |
| Szenario-Tests mit simuliertem GitHub und Rechner | gebaut | `tests/scenario-*.test.ts`, `tests/planning-workflow.test.ts` |

Daraus folgt der wichtigste Satz dieses Plans: **Die Fabrik ist kein zweites System.** Sie ist ein Ablauf `provision` vor dem vorhandenen `onboarding` → `planning` → `delivery` und ein Ablauf `teardown` danach.

## 3. Zielbild

### 3.1 Der Ablauf

```
Owner: "Neues Projekt: kleine Todo-App mit Login, zum Testen"
  │
  ▼  F-1 Interview (Chef, P0)            Fragebaum der Blaupause; der Chef schlägt Antworten vor,
  │                                      der Owner tippt Ja / Nein / Anders. Ergebnis: ProjectSpec (JSON, geprüft)
  ▼  F-2 Ressourcenplan (Plattform, 0 Tokens)
  │                                      Liste aller Ressourcen mit Anbieter, Name, Kosten, Lebensdauer
  │                                      wie "terraform plan". Eine Freigabe für alles (im Sandkasten: automatisch)
  ▼  F-3 Anlegen (Plattform, 0 Tokens)   jede Ressource zuerst ins Inventar, dann beim Anbieter; idempotent
  │      GitHub: Repo aus Vorlage, Ruleset, Umgebungen dev/preview
  │      Infisical: Projekt, Umgebungen, Maschinenidentität mit OIDC nur für dieses Repo
  │      Neon: Branch (oder Projekt) je Umgebung, Werte direkt nach Infisical
  ▼  F-4 Ziel (onboarding, besteht)      PRODUCT.md aus Spec und Vorlage, Freigabe
  ▼  F-5 Plan und Lieferung (bestehen)   erster Sprint auf dem Abo; CI im neuen Repo holt Secrets per OIDC
  ▼  F-6 Preview und Rauchtest          Deploy-Ziel der Blaupause; HTTP-Prüfung wie `pnpm ugur smoke`
  ▼  F-7 Bericht (Plattform)             Dauer, Tokens, Abo-Anteil, CI-Minuten, Ressourcen, Fehler, Nacharbeit
  ▼  F-8 Abbau (teardown)               Inventar rückwärts; danach Nachprüfung beim Anbieter: nichts mehr da
```

### 3.2 Grundsätze

1. **Deterministisch, wo es geht.** Anlegen, Abbauen, Inventar, Bericht und Gerüst laufen ohne Modell. Ein Modell schlägt nur Antworten vor und schreibt den Code der Tickets. So kostet ein Fabriklauf außerhalb der Tickets fast keine Tokens.
2. **Gerüst aus einer Vorlage, nicht aus dem Modell.** Ein Vorlagen-Repository je Blaupause (Backend, Frontend, Tests, CI, `AGENTS.md`, Renovate) wird mit `POST /repos/{template}/generate` kopiert. Ein Modell, das ein Gerüst schreibt, kostet viel und liefert jedes Mal etwas anderes.
3. **Erst ins Inventar, dann anlegen** (write-ahead). Jede Ressource hat einen Eintrag mit Lauf-ID, bevor der Anbieter sie kennt, und trägt die Lauf-ID im Namen oder als Label. Ein Absturz mitten im Anlegen hinterlässt nichts, was der Abbau nicht findet.
4. **Planen, freigeben, anwenden.** Eine Freigabe gilt für einen ganzen Ressourcenplan, nicht für jeden Aufruf. Ändert sich der Plan, gilt die Freigabe nicht mehr.
5. **Jeder Schritt ist wiederholbar.** Wie Commit, PR und Merge heute (Masterplan, Phase 1, dritter Teil) erkennt jeder Schritt am Zustand des Anbieters, dass er schon gelaufen ist.
6. **Der Sandkasten ist die Sicherheitsgrenze, nicht das Modell.** Was die Plattform löschen darf, bestimmen die Rechte ihrer Zugänge, nicht ein Prompt.

### 3.3 Entscheidungsbaum statt Fragebogen (B1, B2)

Eine Blaupause ist eine Datei wie die Rollen und Skills (`apps/api/definitions`), mit einem Fragebaum als Daten:

```yaml
# definitions/blueprints/fullstack-mini/BLUEPRINT.md (Kopf)
id: fullstack-mini
template: <sandbox-org>/tpl-fullstack-mini
questions:
  - id: backend
    ask: "Braucht das Projekt ein eigenes Backend?"
    type: yes_no
    default: true
  - id: database
    when: backend == true
    ask: "Daten dauerhaft speichern (Postgres)?"
    type: yes_no
    default: true
  - id: auth
    when: backend == true
    ask: "Anmeldung für Nutzer?"
    type: choice
    options: [none, magic-link, oauth-github]
    default: none
  - id: deploy
    ask: "Wo soll die Vorschau laufen?"
    type: choice
    options: [local-only, cloudflare-workers]
    default: local-only
  - id: lifetime
    ask: "Testprojekt: nach 24 Stunden automatisch löschen?"
    type: yes_no
    default: true
```

- **Typen:** `yes_no`, `choice` (mit Empfehlung), `text` nur, wo nichts anderes geht.
- **Der Chef füllt vor:** Aus dem Wunsch leitet er je Frage eine Empfehlung mit einem Satz Begründung ab. Fragen, die der Wunsch eindeutig beantwortet, stellt er nicht (Grundsatz B2 aus ADR 0058). Übrig bleiben typischerweise drei bis fünf Ja/Nein-Klicks.
- **Ergebnis:** eine `ProjectSpec` als JSON mit Zod-Schema, gespeichert am Projekt, und als Abschnitt „Technik“ in `PRODUCT.md`.
- **Erweiterung von `ask_owner`** statt eines zweiten Mechanismus: Feld `type`, `options`, `recommended`. Das Office zeigt Knöpfe, „Vorschlag übernehmen“ gibt es schon. Über den MCP-Server der Plattform lassen sich dieselben Fragen in Claude Code beantworten.
- **Klein anfangen:** eine Blaupause (`fullstack-mini`), fünf Fragen. Weitere Blaupausen erst, wenn diese eine ohne Eingriff durchläuft.

## 4. Berechtigungen: was fehlt

| Anbieter | Heute | Für die Fabrik nötig | Wer |
| --- | --- | --- | --- |
| GitHub | App mit `contents`, `pull_requests`, `issues`, `workflows` (write), `checks`, `actions`, `statuses` (read). Repo anlegen nur mit persönlichem Token auf dem persönlichen Konto (`credentials.ts:27`: eine App kann dort nicht anlegen) | **Eigene Organisation als Sandkasten**, App dort auf „All repositories“ installiert. Manifest um `administration: write` (anlegen, löschen, Rulesets), `environments: write`, `secrets: write`, `variables: write` erweitern; Ereignis `push` ergänzen (der Webhook verarbeitet es schon, das Manifest abonniert es nicht) | Owner legt die Organisation an und bestätigt die neuen Rechte; Code ändert das Manifest |
| Infisical | nur persönliche Anmeldung im CLI-Profil; keine Maschinenidentität (ADR 0022, Punkt 6, fordert sie für Automatisierung) | Eine Maschinenidentität der Fabrik, die Projekte anlegen und löschen darf, **nur in einer eigenen Infisical-Organisation der Fabrik**; je Fabrikprojekt eine OIDC-Identität für GitHub Actions, gebunden an Repo, Branch und Umgebung | Owner legt Organisation und Identität an; Zugangsdaten verschlüsselt wie die Modellschlüssel (`PROVIDER_KEYS_SECRET`) |
| Neon | CLI mit persönlicher Anmeldung, ein Projekt `uguroezdamar` | API-Schlüssel, der nur ein Fabrik-Projekt verwaltet (Branch je Fabrikprojekt und Umgebung) | Owner |
| Cloudflare | Preview-Token nur für Skripte `pv-…`; Workstation aus | Für Stufe C: Token nur für Worker mit Präfix der Fabrik, Workers Paid ist seit 30.11.2026 da | Owner, später |
| Vercel | nur interaktive Anmeldung, zwei feste Projekte | vorerst nicht nötig; Vorschau auf Workers oder nur lokal | — |
| Abo (Claude Code, Codex) | auf dem Rechner, nie im Worker | unverändert | — |

**Bewusst nicht:** kein Zugang mit Rechten auf das persönliche GitHub-Konto, auf `devUgur/uguroezdamar.com` oder auf die Infisical- und Neon-Projekte der Plattform. Ein Fehler der Fabrik kann diese damit nicht treffen, auch nicht durch eine Prompt-Injection.

## 5. Umgebungen und Secrets je Projekt (B4)

Ja, jedes erzeugte Projekt braucht eigene Umgebungsvariablen, und sie gehören nicht in die Plattform. Die Frage aus ADR 0057 („Nicht entschieden“) ist berechtigt: Der Code im Container der Umsetzung kommt aus einem Repository und erreicht das Netz. Jede Variable, die er sieht, kann abfließen. Daraus folgt eine Trennung in drei Klassen:

| Klasse | Beispiele | Wo der Wert liegt | Wer ihn sieht |
| --- | --- | --- | --- |
| **Plattform** | `PROVIDER_KEYS_SECRET`, Zugänge der Fabrik | wie heute (GitHub-Actions-Secrets der API, ADR 0024) | nur der Worker |
| **Projekt, echt** | `DATABASE_URL` der Umgebung `preview`/`prod`, API-Schlüssel des Projekts | Infisical-Projekt des Fabrikprojekts, je Umgebung | nur CI und Deploy, per OIDC zur Laufzeit; kein Mensch muss ihn kopieren |
| **Projekt, Test** | `DATABASE_URL` einer Wegwerf-Datenbank, Platzhalter | Infisical, Umgebung `dev`, gekennzeichnet als Testwert | auch der Prüfschritt im Container |

**Regeln, die der Code durchsetzt:**
1. Der Container der **Umsetzung** (Coding-CLI mit Netz) bekommt keine Projektvariablen.
2. Der **Prüfschritt** bekommt nur Werte der Umgebung `dev`, und nur ohne Netz außer zur Wegwerf-Datenbank. Das ist die Trennung, die ADR 0057 fordert.
3. Werte erzeugt die Plattform selbst (Zufall, Verbindungszeichen von Neon direkt nach Infisical) oder der Owner gibt sie in Infisical ein. Kein Modell schreibt oder liest einen Wert.
4. *Geändert durch [ADR 0065](../architecture/decisions/0065-project-variables-vault.md) am 03.12.2026: Werte liegen verschlüsselt im eigenen Tresor der Agenten-API, nicht in Infisical. Die übrigen Regeln gelten weiter.* Ursprünglich: Die Plattform speichert nur Bezüge: Infisical-Projekt, Umgebung, Identität. Keine Werte in D1.
5. CI im erzeugten Repo meldet sich per GitHub-OIDC bei Infisical an. Es gibt kein langlebiges Secret im Repository.
6. Vorlagen enthalten `secrets.manifest.json` mit Namen, Zweck und Klasse, nach dem Muster von `tooling/cli/src/secrets-manifest.ts`. Die Fabrik legt genau diese Namen an; eine fehlende Variable fällt beim Anlegen auf, nicht im Deploy.

## 6. Testen: ressourcenschonend und gründlich

Drei Stufen. Jede baut auf der vorigen auf und läuft erst, wenn diese grün ist.

| Stufe | Was läuft echt | Kosten | Wo | Wann |
| --- | --- | --- | --- | --- |
| **A Szenario-Test** | nichts: GitHub, Infisical, Neon, Rechner und Modell sind simuliert, Engine und Policy echt | 0 | `pnpm check`, Sekunden | jeder Commit |
| **B Fabriklauf lokal** | GitHub (Sandkasten-Organisation), Infisical, Neon-Branch, Coding-CLI über das **Abo** im Docker-Container des Rechners, GitHub Actions | Abo-Kontingent (Klasse P2, innerhalb von Reserve und Betriebsfenster), Freikontingente von Actions und Neon | eigener Rechner und GitHub | von Hand: ein Befehl, z. B. `pnpm ugur factory run --blueprint fullstack-mini --answers autopilot` |
| **C Fabriklauf mit Vorschau** | wie B, dazu Deploy auf Workers mit Präfix der Fabrik und Rauchtest | wie B, Workers Paid ist schon bezahlt | wie B | nach B grün |

**Warum so:**
- Stufe A prüft, dass Abläufe, Inventar und Abbau zusammenpassen, auch der Abbau nach einem Abbruch in der Mitte. Das ist der Teil, der sonst nur am lebenden System auffällt (Lehre aus dem Beweislauf vom 30.11.2026).
- Stufe B prüft die Anbieter. Für den ersten echten Lauf ist sie die günstigste: Code schreibt das Abo, Anlegen und Abbauen kosten keine Tokens, GitHub Actions und Neon haben Freikontingente.
- **Container:** Der Code entsteht schon heute im Container auf dem Rechner. Die Tests des erzeugten Projekts laufen zweimal: im Prüfschritt des Containers und in GitHub Actions. Einen zusätzlichen Docker-Compose-Aufbau für die Fabrik braucht es nicht.
- **Antworten im Testlauf:** `--answers autopilot` übernimmt alle Empfehlungen, `--answers <datei>` nimmt feste Antworten. So läuft der Test ohne Klicks, und der echte Fragebaum wird trotzdem durchlaufen.
- **Auch das Scheitern testen:** Eine zweite Variante bricht absichtlich ab (CI rot im ersten Ticket, Anbieterfehler mitten im Anlegen). Bestanden ist sie, wenn Nacharbeit oder Abbau greifen und nichts übrig bleibt.

**Abnahme eines Fabriklaufs (Stufe B):**
1. Fünf Fragen oder weniger, alle mit Ja/Nein oder Auswahl beantwortbar.
2. Repository aus der Vorlage, mit Ruleset und Umgebungen; Infisical-Projekt mit `dev`/`preview`; Neon-Branch; alle im Inventar.
3. `PRODUCT.md` per PR; Plan mit höchstens drei Tickets; mindestens ein Ticket ändert Backend und Frontend.
4. CI im neuen Repo grün, mit Secrets per OIDC; QA bestanden; Merge (Autonomie „Maximal“ im Sandkasten).
5. Bericht mit Dauer, Modellrunden, Tokens, Abo-Anteil, 0 $ für Abo-Läufe, CI-Minuten, Ressourcen.
6. Abbau: Inventar leer, und die Nachprüfung beim Anbieter findet nichts mit der Lauf-ID.

## 7. Abbau (B6)

- **Reihenfolge:** rückwärts zum Anlegen. Deploy → Neon-Branch → Infisical-Identitäten und -Projekt → GitHub-Repository → Zeilen der Plattform (Projekt archivieren, Läufe und Bericht bleiben).
- **Erst Plan, dann Ausführung,** wie beim Anlegen. Im Sandkasten ohne Freigabe, sonst mit Freigabe, bei der der Owner den Namen des Repositorys eintippt.
- **Lebensdauer:** Testprojekte bekommen eine Frist (Frage `lifetime`). Die Wartung alle 15 Minuten baut Abgelaufenes ab, ein **Aufräumer** sucht zusätzlich beim Anbieter nach Ressourcen mit Fabrik-Präfix ohne Inventareintrag und meldet sie. So entsteht kein Kostenleck durch vergessene Testprojekte.
- **Nie automatisch:** Repositories außerhalb der Sandkasten-Organisation, Projekte mit Merge nach einem Branch `main`, die nicht aus der Fabrik stammen.
- **Löschen statt Archivieren?** Im Sandkasten löschen. Für echte Projekte zuerst archivieren (GitHub „Archive“), löschen erst nach einer zweiten Freigabe.

## 8. Was zusätzlich viel wert ist

| Idee | Nutzen | Aufwand |
| --- | --- | --- |
| Vorlagen-Repositories mit Renovate, Ruleset und, soweit der GitHub-Plan der Organisation es für private Repositories hergibt, CodeQL und Secret-Scanning mit Push-Schutz | jedes neue Projekt startet sicher und aktuell, ohne Tokens | klein, einmal je Blaupause |
| OIDC statt langlebiger Tokens überall (Infisical, später Cloudflare und Neon über Infisical) | kein Secret im Repository, nichts zu rotieren | mittel |
| Kosten- und Zeitbudget je Fabriklauf | ein hängender Lauf endet mit Grund, statt Abo zu verbrauchen | klein: `work/limits.ts` kennt Budgets |
| Fabriklauf als Messlatte der Plattform | ein fester Lauf zeigt nach jeder Änderung an Prompts, Modellen oder CLIs, ob die Arbeit besser oder schlechter wird (Regressionsrunden, Seite *Qualität*) | klein, sobald Stufe B steht |
| Prüfung erzeugter Workflows auf Prompt-Injection (Skill `agentic-actions-auditor`) | Vorlagen und Agenten-Commits an `.github/workflows` bleiben sauber | klein |
| Fragebaum auch für bestehende Repositories | `onboarding` fragt mit denselben Knöpfen statt Freitext | fällt mit B1 ab |
| Wöchentlicher Kanarienlauf (Klasse P3, im Betriebsfenster) | merkt, wenn sich eine Anbieter-API ändert, bevor ein echtes Projekt scheitert | klein, erst nach C |

## 9. Reihenfolge

Senkrecht geschnitten wie im Masterplan: Jeder Schritt hat einen Szenario-Test und eine Abnahme, die der Owner auf dev in fünf Minuten sieht.

| Schritt | Inhalt | Abnahme | Hängt ab von |
| --- | --- | --- | --- |
| **F0 Zugänge** (Owner, kein Code) | GitHub-Organisation als Sandkasten, Infisical-Organisation der Fabrik mit Maschinenidentität, Neon-Projekt mit API-Schlüssel | `pnpm ugur factory doctor` meldet alle Zugänge mit ihren Rechten, ohne Werte | P1–P4 |
| **F1 Entscheidungsfragen** — gebaut 03.12.2026 | `ask_owner` mit `kind` (`yes_no`, `choice`, `text`), `options` (2–6) und `proposal` als Empfehlung (Migration 0057, `apps/api/src/work/questions.ts`); Knöpfe im Office (Leiste, Vorhaben, Ziel), „Alle Empfehlungen übernehmen“; `initiatives_status` im MCP liefert Art und Antworten mit | Ein Vorhaben stellt eine Ja/Nein-Frage, ein Klick beantwortet sie (`tests/owner-questions.test.ts`) | – (nützt sofort auch der Planung) |
| **F2 Blaupause und Spec** | Datei-Format, Fragebaum mit `when`, `ProjectSpec` mit Schema, Interview als Schritt des Chefs | „Neues Projekt“ im Office: höchstens fünf Fragen, Spec ist zu sehen | F1 |
| **F3 Inventar und Abläufe** | Tabelle `project_resources`, Abläufe `provision` und `teardown` auf der Engine, Ports für GitHub-Admin, Secrets, Datenbank mit simulierten Adaptern, Plan → Freigabe → Anwenden | Stufe A grün, auch mit Abbruch in der Mitte | F2 |
| **F4 Repository aus Vorlage** | Vorlage `tpl-fullstack-mini`, Repo in der Sandkasten-Organisation, Ruleset, Umgebungen; Manifest der App erweitert | Ein Klick legt ein Repo an, ein zweiter baut es ab | F0, F3 |
| **F5 Umgebungen und Secrets** | Infisical-Projekt, OIDC-Identität, Neon-Branch, Regeln aus Abschnitt 5 im Prüfschritt | CI im neuen Repo liest `DATABASE_URL` per OIDC; der Container der Umsetzung sieht keinen Wert | F4 |
| **F6 Fabriklauf Stufe B** | `pnpm ugur factory run`, Autopilot-Antworten, Bericht, Abbau, Aufräumer | Abnahme aus Abschnitt 6, einmal ohne Eingriff | F5 |
| **F7 Vorschau Stufe C** | Deploy-Ziel Workers mit Präfix, Rauchtest, Abbau des Workers | Vorschau-URL antwortet, nach dem Abbau nicht mehr | F6 |

F1 lohnt sich unabhängig von der Fabrik und ist gebaut; die Abnahme auf dev steht aus, bis die Agenten-API mit Migration 0057 dort läuft. F0 ist reine Arbeit des Owners und kann parallel laufen.

**Verhältnis zum offenen Beweislauf:** Phase 1 des Masterplans wartet noch auf einen Lauf ohne Eingriff bis zum Merge (L4). F6 ist genau dieser Lauf, in einem Repository, das danach wieder verschwindet.

## 10. Entscheidungen des Owners

| Nr. | Frage | Empfehlung |
| --- | --- | --- |
| P1 | Projektvorlagen und Provisionierung aus der Park-Liste holen und diesen Plan nach S2/S3 einreihen? | Ja, aber F1 sofort, weil es auch der Planung hilft; F2 ff. nach den laufenden Abnahmen |
| P2 | Eigene GitHub-Organisation als Sandkasten, in der die Plattform ohne Rückfrage anlegt und löscht? | Ja. Sie kostet nichts und begrenzt jeden Fehler auf diese Organisation |
| P3 | Infisical je Fabrikprojekt ein eigenes Projekt in einer eigenen Organisation der Fabrik? | Ja. Getrennt von der Plattform (ADR 0022), und eine OIDC-Identität je Projekt ist dort einfach |
| P4 | Führt die Provisionierung der Worker (rund um die Uhr, mit engen Sandkasten-Zugängen) oder der Rechner des Owners (mit seinen CLI-Anmeldungen)? | Der Worker. Die persönlichen Anmeldungen des Owners bleiben aus der Automatisierung heraus (ADR 0022, Punkt 6), und die Ports lassen sich wie bisher simuliert testen |
| P5 | Erster Stack der Blaupause `fullstack-mini`? | Ein Repository mit Frontend und API in TypeScript, Postgres über Neon, Tests mit Vitest; Deploy-Ziel zunächst „nur lokal“. Der Stack ist eine Datei und lässt sich tauschen |
| P6 | Dürfen Testprojekte im Sandkasten ab „Maximal“ ohne Owner mergen? | Ja, nur dort. Für alle anderen Repositories bleibt die Stufe des Projekts |

## 11. Belege

- Code: `apps/api/src/github/manifest.ts`, `github/credentials.ts`, `projects/repositories.ts`, `tools/workspace.ts`, `tools/work.ts`, `workflow/*`, `evaluation/regression.ts`, `workstation/*`, `tooling/cli/src/secrets-manifest.ts`, `tooling/cli/src/lib/{neon,vercel,infisical}.ts`
- ADRs: [0022](../architecture/decisions/0022-infisical-identity-isolation.md), [0024](../architecture/decisions/0024-agent-platform-on-cloudflare.md), [0036](../architecture/decisions/0036-isolated-workstations-and-previews.md), [0046](../architecture/decisions/0046-one-github-app-from-a-manifest.md), [0057](../architecture/decisions/0057-accounts-models-and-activity.md), [0058](../architecture/decisions/0058-agent-operating-model.md), [0059](../architecture/decisions/0059-product-cycle-from-goal-to-merge.md)
- GitHub: [Berechtigungen einer GitHub App wählen](https://docs.github.com/en/apps/creating-github-apps/registering-a-github-app/choosing-permissions-for-a-github-app) (Anlegen von Repositories, Zugriff auf selbst angelegte Repositories)
- Infisical: [OIDC-Anmeldung aus GitHub Actions](https://infisical.com/docs/documentation/platform/identities/oidc-auth/github), [GitHub-Actions-Integration](https://infisical.com/docs/integrations/cicd/githubactions)
- Nicht geprüft, vor F0 nachzulesen: die genauen Rechte für Rulesets und Umgebungen in GitHub, die API zum Anlegen von Infisical-Projekten und die Grenzen der Freikontingente von Neon und GitHub Actions

## 12. Stand nach S7 des Strukturplans (07.12.2026)

Der [Strukturplan](structure-plan.md) hat B2 bis B7 als einen Schritt vorgezogen ([ADR 0072](../architecture/decisions/0072-project-factory-and-state-after-deployment.md)). Gebaut ist der kürzeste Weg zu einem Projekt mit Dev-Adresse, nicht der ganze Plan aus Abschnitt 9.

| Baustein | Stand | Abweichung vom Plan |
| --- | --- | --- |
| B2 Blaupause | gebaut: sieben Fragen als ein Formular, zwei Baupläne (`worker-app`, `repository`) als fester Code in `apps/api/src/factory/blueprints.ts` | Kein Fragebaum mit `when`, kein Interview durch den Chef, kein Vorlagen-Repository `tpl-fullstack-mini`. Der Starter ist ein Worker ohne Datenbank (P5 offen) |
| B3 Repository-Lebenszyklus | gebaut: anlegen, einmal befüllen, archivieren, über den eigenen Zugang des Owners | Keine Sandkasten-Organisation (P2), keine Rulesets, kein Löschen: Archivieren ist bei GitHub rückgängig zu machen |
| B4 Umgebungen und Secrets | gebaut: Variablengruppen des Tresors am Projekt, der Ablauf liest per OIDC | Kein Infisical je Projekt (P3), kein Neon-Branch. Laufzeit-Secrets des Workers setzt die Fabrik nicht |
| B5 Preview und Deploy | gebaut über `project-deploy.yml@env-v2`: Dev auf `workers.dev`, Vorschau je Pull Request | Produktion gehört nicht zum Plan der Fabrik; sie entsteht mit dem ersten Pull Request nach `main` |
| B6 Inventar und Abbau | gebaut: `project_resources`, vor dem Anlegen geschrieben; der Abbau geht nur das Inventar durch | Kein Aufräumer für verwaiste Ressourcen: Was nicht im Inventar steht, kennt die Plattform nicht |
| B7 End-to-End-Abnahme | gebaut als Tests gegen nachgebildete Anbieter (`tests/api-factory.test.ts`) | Kein Fabriklauf gegen echte Anbieter (`pnpm ugur factory run`, F6); der erste echte Lauf ist ein Klick des Owners im Office |

Von den Schritten aus Abschnitt 9 sind damit F2 (als Formular), F3 und F4 (ohne Vorlage und Sandkasten) und der Teil von F7 gebaut, der die Dev-Adresse betrifft. F0, F5 (Infisical, Neon) und F6 sind es nicht. P2 bis P6 sind nicht entschieden; P4 ist so gebaut, wie empfohlen (der Worker führt die Schritte, nicht der Rechner des Owners).
