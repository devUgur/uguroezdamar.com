# So arbeiten die Agenten

> Stand: 04.12.2026, dev. Beschreibt den Ist-Zustand aus dem Code. Das Zielbild und jeder gebaute Baustein stehen in [ADR 0058](decisions/0058-agent-operating-model.md).

Kurz: Ein Wunsch geht an den Assistenten. Er liest, fragt nach und gibt die Arbeit mit `delegate` an die Rolle, der sie gehört ([Orchestrierungsplan](../product/orchestration-plan.md), O2). Kleines baut der Entwickler allein als Schnellauftrag. Größeres plant der Planer in einem Lauf zu Epics, Tickets und Sprints. Nach deiner Freigabe setzt je Arbeitsplatz ein Entwickler ein Ticket um, der QA-Reviewer prüft, und du (oder ab „Maximal“ die Plattform) mergst.

## Rollen

Definiert in `apps/api/src/agents/registry.ts` (Vertrag `core/agent.ts`, ADR 0056). Sechs Rollen haben einen Schritt in einem Ablauf; DevOps nur bei DevOps-Tickets, der Designer nur bei Vorhaben mit Entwurf.

| Rolle | Rollenprofil | Arbeitet in | Modell-Alias | Schreibt |
| --- | --- | --- | --- | --- |
| Assistent (id `chef`) | `chief` | Gespräch mit dem Owner; Planung, Schritt „Eingang“ | `chef-smart` | nichts im Repository; `initiative_start`, `delegate`; unter Vollmacht `project_manage`, `ticket_control`, `team_settings`, `approvals_decide` (ADR 0073) |
| Product Owner (Planer) | `product-analyst` | Planung, Schritt „Planung“ | lokal Opus über das Abo, sonst `planner-strong` | den ganzen Plan mit `plan_submit` oder als Block vom Rechner; je Ticket eine bis sieben Prüfaussagen mit verlangtem Beleg (`task_claims`, [Plan](../product/autonomy-hardening-plan.md) H5a) |
| Entwickler | `coding-agent` | Ticket, Schritt „Umsetzung“ | `coder`, oder lokal das Coding-CLI des Abos | Branch `agent/…`, Commit, PR |
| QA-Reviewer | `qa-reviewer` | Ticket, Schritt „QA“ | `chef-smart` | nichts, liest und prüft mit `code_verify`; beantwortet jede Prüfaussage des Tickets mit Befund, eine nicht belegte hält den Merge ([Plan](../product/autonomy-hardening-plan.md) H5b) |
| Designer | `designer` | Planung, Schritt „Entwurf“, wenn das Vorhaben einen will (O4) | `planner-strong` | nichts im Repository; der freigegebene Entwurf kommt von der Plattform als PR nach `docs/design/` |
| DevOps | `devops-release` | Ticket, Schritt „Umsetzung“ bei DevOps-Tickets (O3); sonst Gespräch über `delegate` | `coder` | Branch `agent/…`, Commit, PR; `project_register`, `repo_create` |
| Tech Lead, Scrum Master | eigene | in keinem Ablauf (seit 29.11.2026); Arbeit kommt als Gespräch über `delegate` | | |
| Plattform (kein Agent) | | Issues, Verteilung, Merge, Sprintwechsel | kein Modell | |

Modell-Aliase stehen in `models/config.ts`: `planner-strong` ist Claude Opus mit Rückfall auf Sonnet, `chef-smart` und `coder` sind Claude Sonnet über die API mit Rückfall auf Gemini und Workers AI, `worker-cheap` ist Claude Haiku.

## Abläufe

Als Daten in `workflow/planning.ts`, `workflow/onboarding.ts`, `workflow/review.ts` und `workflow/delivery.ts`, ausgeführt von `workflow/engine.ts` (ADR 0041).

1. **Planung:** Eingang (Assistent, höchstens fünf Rückfragen mit `ask_owner`) → Entwurf (Designer, nur mit Entwurf: Text und HTML-Wireframes; der Ablauf hält, bis du ihn freigibst oder Änderungen verlangst, dann öffnet die Plattform einen Pull Request mit `docs/design/`) → Planung (Planer: Anforderungen, Architektur-Skizze, dann der ganze Plan mit Epics, Tickets, Bereichen und Sprints in einem Aufruf von `plan_submit`, ADR 0058). Jeder Schritt wird als Artefakt in `planning_artifacts` gespeichert, nicht im Repository.
2. **Ziel:** Auf der Projektseite erarbeitet der Planer aus dem Repository eine Bestandsaufnahme und den Entwurf der `PRODUCT.md` (Zweck, Nutzer, Erfolgskriterien, Nicht-Ziele, Leitplanken, Technik, Meilensteine; ADR 0059, Z3), zuerst auf einem Rechner. Der Owner gibt ihn frei oder verlangt Änderungen; mit der Freigabe öffnet die Plattform einen Pull Request mit der Datei. Jede spätere Planung plant gegen sie.
3. **Freigabe:** Der Owner gibt den Plan frei oder schickt Änderungswünsche; dann plant der Planer neu. Nach der Freigabe legt die Plattform bis zu 20 GitHub-Issues an und startet den ersten Sprint.
4. **Ticket:** Umsetzung (Rolle des Tickets: DevOps bei DevOps-Tickets, sonst Entwickler) → QA (Reviewer, bis zu zwei Nacharbeitsrunden) → Abnahme.
   **Schnellauftrag:** nur Umsetzung (Entwickler) → Abnahme. Tor ist ein Pull Request mit grüner Prüfung. Mehr als drei geänderte Dateien oder eine geschützte halten ihn an; auf dein Wort geht er als Team-Ticket zum Reviewer weiter.
5. **Rückblick:** Endet ein Sprint eines freigegebenen Plans, gleicht der Planer ab, was geliefert ist, und antwortet mit einem Patch gegen den Plan (Tickets hinzu, verschieben, streichen, neue Epics und Sprints), nicht mit einem neuen Plan (ADR 0059, Z4). Ändert der Patch nichts, startet der nächste Sprint von selbst; sonst gibt der Owner ihn frei, verlangt Änderungen oder macht ohne Änderung weiter. Eine geänderte `PRODUCT.md` im Zielbranch liest der nächste Rückblick.
6. **Von selbst** ([ADR 0081](decisions/0081-self-starting-flows.md)): „CI rot“ startet, wenn die CI des Zielbranches scheitert (folgt der Betriebsart), „Pflege“ einmal in der Woche (aus, bis du sie einschaltest). DevOps liest nur und schreibt einen Bericht; die Plattform legt daraus Tickets an, bei roter CI bereit zur Umsetzung, aus der Pflege im Backlog.

## Autopilot

Ohne Autopilot wartet jedes Tor der Kette auf dich. Mit eingeschaltetem Autopiloten geht die Plattform den nächsten Schritt des Lagebilds selbst: sofort, wenn in dem Projekt etwas fertig wird, und sonst alle 5 Minuten ([ADR 0067](decisions/0067-autopilot.md)). Wer frei ist, zeigt im Office beim Überfahren, worauf er wartet:

- **Freigaben:** Ziel, Entwurf, Plan und Rückblick gibt sie frei. Ein unbrauchbarer Ziel-Entwurf geht zurück; ein Patch, der nicht mehr passt, wird übersprungen.
- **Rückfragen:** Nach einer Frist (Vorgabe 30 Minuten) beantwortet sie sie mit dem Vorschlag des Agenten.
- **Starten:** Sie startet Sprints und bereite Tickets.
- **Weiterplanen:** Fehlt das Ziel, startet sie es. Läuft nichts mehr, startet sie das Vorhaben „Nächster Meilenstein“ aus `PRODUCT.md`.
- **Grenzen:**
  - ein Schritt je Projekt und Takt;
  - neue Modellarbeit nur im Betriebsfenster;
  - höchstens zwei Vorhaben je Tag;
  - Pause nach drei Fehlschlägen oder 40 Schritten in 24 Stunden.
- **Nie:** Tickets abnehmen (der Merge folgt der Betriebsart), einzelne Freigaben erteilen (CI, Release und neue Repositories bleiben bei dir), Produktion ausliefern.

Eingeschaltet wird er mit der **Betriebsart** des Projekts (ADR 0071, seit 06.12.2026), gewählt auf der Projektseite, an der Projektkarte oder mit `pnpm ugur autopilot mode <projekt> aus|begleitet|selbststaendig`:

| Betriebsart | Was von selbst läuft | Was bei dir bleibt |
| --- | --- | --- |
| Aus | nichts | jeder nächste Schritt |
| Begleitet | Planung und Arbeit bis zum Pull Request (Stufe „Hoch“) | der Merge jedes Tickets, ein Klick; am Ticket steht „Wartet auf deinen Merge“ |
| Selbstständig | auch der Merge nach bestandener QA (Stufe „Maximal“), Sprint für Sprint | die festen Grenzen |

Fest in jeder Betriebsart: Release nach `main`, Produktion, CI/CD und Anmeldung, neue Repositories, geschützte Dateien, und jeder Merge im Repository der Plattform.

### Vollmacht des Assistenten

Die Betriebsart sagt, was das Team von sich aus tut. Die **Vollmacht** ([ADR 0073](decisions/0073-owner-mandate-for-the-assistant.md), seit 12.12.2026) sagt, was der Assistent tut, wenn du es ihm im Gespräch aufträgst: Dein Wort ist dann die Freigabe, auch für harte Klassen.

- **Gilt für:** den Assistenten, im Gespräch mit dir, und nur für einen Lauf, den deine eigene Nachricht begonnen hat. Nie für andere Rollen, Tickets, den Autopiloten oder Werkzeuge angebundener Server.
- **Vorgabe:** eingeschaltet für Projekte und Repositories (`project`), die Betriebsart (`rules`), die Abnahme eines Tickets (`merge`) und den Release-Pull-Request (`release`). Weitere Klassen schaltest du unter Berechtigungen dazu.
- **Was er damit kann:** `project_manage` (Projekt registrieren, Repository anlegen, Projekt aus der Liste nehmen, umbenennen, Repositories verbinden und lösen, Betriebsart setzen, Release-Pull-Request `dev` → `main` öffnen), `ticket_control` (Ticket starten, wiederholen, abbrechen, ans Team geben, abnehmen), `team_settings` (Modell, Denkaufwand, Schritte und Tagesbudget eines Mitarbeiters) und `approvals_decide` (wartende Freigaben des Teams nach deinem Wort erteilen oder ablehnen).
- **Geht mit dem Ticket:** Ein Ticket, das er auf dein Wort startet oder an Entwickler und DevOps gibt, läuft selbstständig bis zum Merge, auch in einem Projekt in „Begleitet“. Eine Planung erbt das nicht. Der Schalter „Aufträge laufen bis zum Merge“ steht bei der Vollmacht.
- **Abgleich mit deinen Worten:** Vor jeder Handlung auf dein Wort prüft ein zweites Modell, ob du sie verlangt hast. Es sieht nur deine letzten Nachrichten und die Handlung, nichts aus Dateien oder Werkzeugen. Passt es nicht oder antwortet es nicht, kommt eine Karte mit dem Grund. Abschaltbar bei der Vollmacht.
- **Ruht bei Fremdem:** Liest er in einem Lauf ein fremdes Repository, einen Pull Request von außen (Fork, fremder Bot) oder nutzt einen angebundenen Server, kommen Merge, Release, Projekt und Regeln wieder als Karte, bis du das nächste Mal schreibst. Ein Auftrag deckt höchstens zwölf Handlungen.
- **Nachvollziehbar:** Unter Berechtigungen steht, was er zuletzt in deinem Auftrag getan hat.
- **Freigabe gilt für das Gezeigte:** Jede Karte trägt den Fingerabdruck ihrer Angaben; ändern sie sich danach, läuft nichts.
- **Vom Handy:** Eine Freigabe lässt sich auch in der Push-Benachrichtigung erteilen oder ablehnen.
- **Entfernen heißt archivieren:** Das Repository bei GitHub und der Verlauf bleiben; nichts wird gelöscht.

## Lokale Rechner

- Ein gekoppelter Rechner ist ein Arbeitsplatz (ADR 0048) und nimmt zwei Auftragsarten an: `implement` und `ask` (`nodes/port.ts`).
- Den Planungsschritt eines Vorhabens bekommt zuerst ein freier Rechner des Projekts, als `ask` mit der Stufe `large` (Opus über das Abo). Er liefert den Plan als JSON-Block, die Plattform prüft und legt ihn an. Geht das nicht, plant die Cloud (ADR 0058, B3). QA läuft immer in der Cloud.
- Coding-CLIs: Claude Code, Codex, GitHub Copilot (ADR 0052). Die Klassifizierung des Tickets (ADR 0043) wählt die Stufe: T0/T1 klein (Haiku), T2/T3 Standard (Sonnet), T4 groß (Opus); nach einer QA-Rückweisung eine Stufe höher.
- Der Ort folgt der Einstellung des Projekts (`nodes/placement.ts`, ADR 0055): `local-first` (Standard), `local-only`, `cloud-only`. Lokal umgesetzt wird erst ab Autonomie „Ausgewogen“.
- Ein Rechner arbeitet an einem Auftrag zur Zeit.
- Meldet ein Abo „Limit“, pausiert es bis zum Reset, den das CLI nennt, auf jedem Rechner mit demselben Konto. Ohne genannte Zeit pausiert es geschätzt 15 bis 90 Minuten. Die Plattform zählt je Abo das 5-Stunden-Fenster und die Woche und lernt die Decke aus den Treffern (ADR 0059, Z1; *Einstellungen → Aktivität*).
- Ein Abo nimmt Arbeit nach Klassen (ADR 0059, Z2): Gespräche mit dir immer, Tickets bis 85 %, Planung bis 70 %, Hintergrund bis 50 % des 5-Stunden-Fensters. Über die Woche verteilt, mit einer Reserve für dich (Vorgabe 30 %), und Arbeit ohne dich nur im Betriebsfenster (Vorgabe 6 bis 24 Uhr). Ein zurückgehaltenes Ticket wartet auf das Abo, statt in die Cloud zu gehen. Einstellbar unter *Verbrauch & Limits → Limits*.

## Branches, Merge und Rechte

Die Autonomiestufe des Projekts entscheidet je Aktionsklasse (`policy/catalog.ts`, ADR 0040 P2). Standard ist „Manuell“.

| Aktion | Manuell | Ausgewogen | Hoch | Maximal |
| --- | --- | --- | --- | --- |
| Lesen, Tickets anlegen | frei | frei | frei | frei |
| Commit auf `agent/…`, Preview | Freigabe | frei | frei | frei |
| Pull Request öffnen | Freigabe | Freigabe | frei | frei |
| Abhängigkeiten | Freigabe | Freigabe | Freigabe | frei |
| Merge nach grüner QA | Owner | Owner | Owner | Plattform (Squash) |
| CI, Deploy, Anmeldung, Release-PR nach `main`, neue Repositories | immer Freigabe | | | |

- Tickets entstehen auf `agent/<kurzer-name>`; der PR zielt auf `dev`, sonst auf den Standardbranch.
- Kein Agent committet direkt auf `dev` oder den Standardbranch; Kleines geht als Schnellauftrag über `agent/…` und einen PR.
- Die Plattform mergt nie im Repository der Plattform, nie bei geschützten Dateien und nur den geprüften Head-Commit (`workflow/complete.ts`).
- Menschen und Owner-Sitzungen arbeiten nach `AGENTS.md` direkt auf `dev`; die Branch-Regel oben gilt für die Agenten der Plattform.

## Projektprofil

Jedes Projekt hat ein Profil (ADR 0058, B1): Typ (Web-App, Mobile-App, Spiel, Bibliothek, Service/API, Website), Phase (Idee, MVP, Version 1, Pflege) und Versionierung (SemVer oder fortlaufend).

- **Festlegen:** Der Owner setzt es auf der Projektseite im Office. Sonst leitet der Planer es ab und setzt es mit `project_profile`.
- **Eingang:** Die Fragen des Profils sind die Pflichtfelder des Briefs. Der Chef fragt nur, was Wunsch, Repository und frühere Antworten offenlassen (B2).
- **Planung:** Der Planer plant mit Phasenregel, erstem Epic und Definition of Ready.
- **Umsetzung und QA:** Entwickler und QA arbeiten gegen die Definition of Done des Profils.

## Was entsteht

- Im Repository: der Code des Tickets und, wenn es fehlt, ein Prüfskript (`package.json` mit `check`), das die Plattform aus einer Vorlage selbst anlegt (`workflow/verify-bootstrap.ts`); nach Freigabe des Ziels die `PRODUCT.md` per Pull Request. Keine Pläne, ADRs oder Vorlagen.
- Ein neues Repository (`repo_create`) ist leer und privat.
- In der Datenbank: Vorhaben, Epics, Tickets mit Abhängigkeiten, Sprints, Artefakte, Bewertungen je Schritt (`step_scores`). In GitHub: Issues nach der Freigabe.

## Parallelität

- Standard: drei Tickets insgesamt, einstellbar bis 20 (`work/limits.ts`). Je Projekt eins, oder bis zu drei, wenn die Tickets ihre Bereiche nennen und diese sich nicht überschneiden (ADR 0058, B5).
- Je Projekt ist ein Sprint aktiv. Ein Durchgang startet bis zu sechs bereite Tickets, deren Abhängigkeiten gemergt sind; wartet ein Ticket des Sprints auf den Owner, startet nichts Neues.
- Über Projekte hinweg geht das Projekt mit den wenigsten laufenden Tickets vor, danach der ältere Sprint.

## Räume im Office

Die Rolle bestimmt den Raum (`apps/office/src/features/agents/world/rooms.ts`); das Raummenü zeigt je Raum, wer zuständig ist und welche Schritte dort laufen.

| Raum | Zuständig | Schritte |
| --- | --- | --- |
| Leitung | Assistent | Gespräche, Eingang, Rückfragen |
| Planung | Planer, Scrum Master, Designer | Entwurf, Planung, Sprints |
| Entwicklung | Entwickler, Tech Lead; jede Rolle ohne eigenen Raum | Umsetzung |
| Prüfstand | QA-Reviewer | QA |
| Serverraum | DevOps; die Plattform | Verteilen, Merge, Issues |
| Forum, Lounge | alle | Besprechung, Pause |

## Wo die Regeln stehen

- Gemeinsame Regeln (`SHARED_RULES`) und Aufgaben je Rolle in `agents/registry.ts`, Schrittanweisungen in `workflow/`, Werkzeugbeschreibungen in `defineTool` (`core/tool.ts`).
- Skills je Rolle, Schritt und Profil in `skills/catalog.ts` (ADR 0058, B6): Ein Schritt bekommt nur die Skills, die zu ihm passen.
- Zur Laufzeit liest jeder Agent die `AGENTS.md` des Ziel-Repositorys; deren Regeln haben Vorrang.
- Die Skills in `.claude/skills/` gelten für Menschen und lokale CLIs; die Skills der Plattform lassen sich als SKILL.md exportieren (`skillMarkdown`) oder über den MCP-Server lesen (`skill_get`).

## MCP-Server

Claude Code auf deinen Geräten erreicht die Plattform als MCP-Server (`/api/mcp`, ADR 0058, B6). Jedes Gerät hat ein eigenes Token, angelegt und widerrufen im Office unter „Rechner“. Es kann Vorhaben starten, Rückfragen beantworten und Pläne lesen oder ändern lassen; freigeben kann es nicht. Einrichten: [MCP-Server der Plattform](../operations/mcp.md).
