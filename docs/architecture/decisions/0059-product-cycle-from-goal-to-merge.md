# ADR 0059: Produktzyklus – vom Ziel bis zum Merge, im Takt der Ressourcen

- **Status:** vorgeschlagen; Z1 bis Z4 gebaut. E1, E3 und E4 sind entschieden, E2, E5 und E6 offen (Abschnitt „Entscheidungen“).
- **Datum:** 02.12.2026
- **Bezug:** [ADR 0041](0041-initiatives-and-planning-lifecycle.md) (Vorhaben und Planung), [ADR 0042](0042-hybrid-execution-nodes.md) (Rechner), [ADR 0043](0043-task-intelligence-and-deterministic-model-routing.md) (Einstufung), [ADR 0052](0052-coding-clis-behind-one-contract.md) (Coding-CLIs), [ADR 0053](0053-usage-costs-quotas-and-limits.md) (Verbrauch), [ADR 0055](0055-conversations-on-machines-and-placement.md) (Ort der Arbeit), [ADR 0057](0057-accounts-models-and-activity.md) (Konten), [ADR 0058](0058-agent-operating-model.md) (Betriebsmodell)
- **Ergänzt:** ADR 0041, Punkt „Nicht jetzt: Sprint-Review und nächste Iteration automatisch“ und „Artefakte als Dateien im Repository“

## Anlass

Der Owner am 02.12.2026:
- Jedes Projekt hat ein Ziel. Daraus leiten die Agenten alles Weitere ab: planen, Tickets anlegen, umbauen, prüfen, bis zum Ziel.
- Nichts ist fest verdrahtet. Jedes Projekt wird nach seinem Fall durchdacht.
- Gearbeitet wird bevorzugt über die Abos auf den eigenen Rechnern und sparsam mit Tokens.
- Takt und Zyklen richten sich nach Abos, Kontingent und Geld, und das System bleibt technisch aktuell.

## Was schon steht

Geprüft im Code am 02.12.2026:

| Glied | Stand | Beleg |
| --- | --- | --- |
| Wunsch → Brief mit Rückfragen | gebaut | `workflow/planning.ts`, Profil-Pflichtfelder (ADR 0058, B2) |
| Plan als ein JSON: Epics, Tickets, Bereiche, Sprints | gebaut, bevorzugt Opus über das Abo auf einem Rechner | `workflow/plan-draft.ts`, `nodes/plan.ts` |
| Freigabe → GitHub-Issues → erster Sprint | gebaut, Freigabe nur von Hand | `approvePlanning`, `publishBacklog` in `workflow/engine.ts` |
| Ticket: Umsetzung → QA → Merge | gebaut, Merge ab Autonomie „Maximal“ | `workflow/delivery.ts`, `workflow/complete.ts` |
| Sprintbericht und Kapazität aus den letzten drei Sprints | gebaut, ohne Modell | `work/capacity.ts`, `sprints.report` |
| Verteiler über Projekte, Bereiche, Limits | gebaut | `work/limits.ts`, `continueSprints` |
| Takt | Cron alle 15 Minuten (Wartung, Wartende, Sprints weiter); Ereignisse bei Ticketende und freiem Rechner | `wrangler.jsonc`, `maintenance.ts` |
| Geld | Tagesbudgets je Mitarbeiter, Projekt, Ticket, gesamt; hart durchgesetzt | `work/limits.ts`, `runtime/thread-runtime.ts` |
| Abo-Kontingent | nur nachträglich: Meldet das CLI „limit“, pausiert es 30 Minuten | `tooling/cli/src/coders/port.ts:89`, `nodes/implement.ts:31` |

## Was fehlt

| Nr. | Lücke | Folge |
| --- | --- | --- |
| G1 | Ein Projekt hat kein Ziel. Ziele stehen nur im Brief eines einzelnen Vorhabens | Nichts lässt sich gegen ein Gesamtziel prüfen; jedes Vorhaben beginnt bei null |
| G2 | Kein Einstieg für bestehende Repositories: keine Bestandsaufnahme vor der Planung | Der Planer plant, ohne den Code zu kennen. Für „umbauen“ fehlt die Grundlage |
| G3 | Kein Rückblick: Nach dem letzten Sprint endet die Arbeit | Kein Weg zum nächsten Vorhaben, keine Korrektur des Plans aus Erfahrung |
| G4 | Das Abo-Kontingent wird nicht vorausgeplant: Fenster, Reset-Zeit und Reserve des Owners sind unbekannt | Läufe prallen an Limits ab, und der Owner findet sein Abo leer vor |
| G5 | Keine Prioritätsklassen: Planung, Umsetzung und Hintergrundarbeit konkurrieren gleich | Wenig Kontingent geht womöglich an Unwichtiges |
| G6 | Kein Takt für Aktualität: Abhängigkeiten, Modellkatalog, Technikentscheidungen | Projekte und Plattform veralten, ohne dass es jemand merkt |
| G7 | Der Plan liegt nur in der Datenbank | Die Coding-CLIs müssen ihn per Prompt bekommen. Dateien im Repository läsen sie kostenlos mit |

## Was die Recherche beiträgt

| Quelle | Kern | Übernahme |
| --- | --- | --- |
| GitHub Spec Kit | constitution → specify → clarify (höchstens 5 Fragen) → plan → tasks → analyze → implement → converge. `converge` vergleicht Code und Spec und hängt nur Fehlendes als neue Tasks an | Ziel als „Verfassung“ je Projekt; Rückblick als Abgleich, der den Plan ergänzt statt ihn neu zu schreiben |
| Anthropic, „Effective harnesses for long-running agents“ | Erste Sitzung legt Feature-Liste (JSON) und Fortschrittsdatei an. Jede weitere liest den Stand, macht einen Smoketest und bearbeitet genau ein Feature | Stand als Dateien im Repository; ein Ticket je Lauf (so schon heute) |
| Claude Code Best Practices | „Interview me … then write it to SPEC.md“. Vor jedem unbeaufsichtigten Lauf klären: fertig wann, Selbstprüfung, erlaubter Bereich, Abbruch, Freigabe | Onboarding als Interview; jeder Ablauf mit Abbruch- und Freigabegrenze |
| Anthropic, „Building effective agents“ | Einfachste Lösung, Routing nach Schwierigkeit, Grundwahrheit aus Tests, Iterationsgrenzen | Ableitbares ohne Modell (Grundsatz 3, ADR 0058) |
| Context Engineering (Anthropic) | Notizen als Dateien, Subagenten geben 1.000–2.000 Tokens zurück, Abruf über Pfade erst bei Bedarf | Rückblick liest Bericht und Plan-Diff, nicht die Geschichte |
| Shape Up | Appetit statt Schätzung, Zyklus mit Pause, Circuit Breaker: Unfertiges verfällt standardmäßig | Appetit je Meilenstein; bei Überschreitung schneidet ein Rückblick den Umfang, statt endlos weiterzulaufen |
| Claude-Abo, [Doku](https://support.claude.com/en/articles/11145838-using-claude-code-with-your-pro-or-max-plan) | 5-Stunden-Fenster und Wochenlimit; Chat und Claude Code teilen ein Kontingent; genaue Mengen werden nicht veröffentlicht | Kontingent je Konto selbst messen und an Treffern kalibrieren |
| [Statusline](https://code.claude.com/docs/en/statusline) | `rate_limits.five_hour` und `seven_day` mit `used_percentage` und `resets_at`, nur in interaktiven Sitzungen | Optionaler genauer Messfühler aus den Sitzungen des Owners |
| [Nutzungsbedingungen](https://code.claude.com/docs/en/legal-and-compliance) | Abo-Limits gelten für „ordinary, individual usage“; Abo-Tokens nie zentral speichern oder weiterreichen; Produkte für Dritte über API-Schlüssel | Abschnitt 8 |
| Renovate, Thoughtworks-Radar, ADR-Praxis (Microsoft, AWS) | Updates nach Zeitplan mit Mindestalter; Radar halbjährlich; ADRs neu prüfen, wenn ein Auslöser eintritt, nicht nach Kalender | Abschnitt 7 |

Quellenliste mit Links am Ende.

## Entscheidung

Kein neues Framework und keine neue Schicht. Die bestehende Workflow-Engine bekommt neue Abläufe als Daten, der Verteiler bekommt Prioritätsklassen und Kenntnis des Kontingents. **Grundsatz:** Jede Zahl unten ist ein Startwert. Danach leitet die Plattform sie aus Profil, Verlauf und Kontingent ab; der Owner kann sie je Projekt überschreiben.

### 1. Zielkaskade: Ziel → Meilenstein → Vorhaben → Epic → Ticket

- **Das Ziel eines Projekts ist eine Datei im Ziel-Repository**, `PRODUCT.md` neben der `AGENTS.md` (E1).
  - **Inhalt:**
    - Zweck in einem Satz
    - Nutzer
    - messbare Erfolgskriterien
    - Nicht-Ziele
    - Leitplanken nach „immer, erst fragen, nie“
    - Technikgrundsätze
    - Meilensteine, je mit Ergebnis, Abnahmekriterien und Appetit
  - **Warum eine Datei:**
    - Git versioniert sie, und der Owner ändert sie per Pull Request.
    - Jedes Coding-CLI liest sie ohne Prompt-Kosten.
    - Sie gilt auch dann, wenn die Plattform ausfällt.
- **Die Datenbank hält nur den Bezug:**
  - `projects.goal_sha` speichert den Commit und Hash der freigegebenen Fassung.
  - Jedes Vorhaben speichert seinen Meilenstein (`tasks.milestone_key`).
  - Jedes Ticket erbt den Meilenstein über sein Epic.
- **Abdeckung ohne Modell:** Die Plattform zählt je Meilenstein die Abnahmekriterien, zu denen ein offenes oder fertiges Ticket gehört.
  - Ein Meilenstein ohne offenes Vorhaben, aber mit offenen Kriterien wird als nächstes Vorhaben vorgeschlagen.
  - Ein Ticket ohne Bezug zu einem Kriterium fällt bei der Planprüfung (`planProblems`) als Abschweifung auf.
- **Geänderte `PRODUCT.md`:** Ändert sich der Hash auf dem Standardbranch (Webhook `push`), plant die Plattform einen Abgleich ein (Abschnitt 2, Rückblick). Sie plant nicht alles neu.

### 2. Abläufe

Alle laufen auf der Engine aus ADR 0041, als Daten neben `planning` und `delivery`.

| Ablauf | Auslöser | Schritte | Ergebnis | Modell und Ort |
| --- | --- | --- | --- | --- |
| **`onboarding`** (neu) | Projekt hinzugefügt oder `PRODUCT.md` fehlt | 1. **Bestandsaufnahme**: Struktur, Technik und Versionen, Tests und CI, Abhängigkeiten, Risiken, Abstand zum Profil, als JSON nach Schema. 2. **Zielentwurf**: `PRODUCT.md` mit höchstens fünf Rückfragen. 3. Owner gibt frei. 4. Pull Request mit `PRODUCT.md` | Ziel im Repository, Bestandsaufnahme als Artefakt | Rechner als `ask`, Stufe `large` über das Abo; Rückfall Cloud `planner-strong` |
| **`planning`** (besteht) | Vorhaben gestartet, vom Owner oder als Vorschlag aus der Abdeckung | wie heute; der Eingang bekommt Ziel, Meilenstein und Bestandsaufnahme. **Recherche** nur, wenn der Plan eine Technikentscheidung nennt (ADR-Kandidat): ein Schritt mit Websuche, der Alternativen mit Quellen liefert | Plan wie heute, Tickets mit Kriterien-Bezug | wie heute; Recherche über `ask` auf dem Rechner |
| **`review`** (neu, schließt ADR 0041 „Nicht jetzt“) | Sprint fertig, Appetit des Meilensteins überschritten oder `PRODUCT.md` geändert | 1. **Bericht** ohne Modell (gibt es). 2. **Abgleich**: Bericht, Plan-Diff und offene Kriterien ergeben einen **Plan-Patch** (Tickets ergänzen, streichen, umordnen, nächsten Sprint schneiden), kein neuer Plan. 3. Freigabe nach Autonomie (Abschnitt 6) | Geänderter Plan, nächster Sprint | Standardstufe; die volle Historie liest der Schritt nicht |
| **`milestone`** (neu) | letztes Kriterium eines Meilensteins erfüllt | Ziel-Abgleich gegen `PRODUCT.md`, nächsten Meilenstein als Vorhaben vorschlagen, Phase des Profils fortschreiben (Idee → MVP → v1 → Pflege) | Vorschlag an den Owner, Pull Request auf `PRODUCT.md` (Status des Meilensteins) | `large` über das Abo |
| **`radar`** (neu) | halbjährlich, oder ein Rückprüfungs-Auslöser einer ADR tritt ein | Technik des Projekts gegen den aktuellen Stand: Frameworks, Modelle, Werkzeuge. Ergebnis nur als ADR-Kandidat oder Ticket im Backlog, nie als direkter Umbau | Vorschläge | Recherche auf dem Rechner, niedrigste Priorität |

**Plan-Patch statt Neuplanung:** Der Abgleich liefert ein JSON mit Operationen (`add`, `drop`, `reorder`, `resprint`) gegen den bestehenden Plan. `planProblems` prüft das Ergebnis wie einen ganzen Plan. Das kostet einen Bruchteil einer Planung und lässt Begonnenes stehen.

### 3. Takt: Ereignisse zuerst, Uhren als Fangnetz

| Ebene | Auslöser | Typischer Abstand | Was passiert | Modell |
| --- | --- | --- | --- | --- |
| Ereignis | Ticket gemergt, Rechner frei, CI rot, Issue neu, `PRODUCT.md` geändert | sofort | nächstes Ticket, Rückweisung, Abgleich einplanen | keins, bis ein Ablauf startet |
| Wartung | Cron | 15 Minuten (wie heute) | Hängendes freigeben, Wartende starten, Kontingent neu berechnen | keins |
| Tagestakt | Cron, einmal je Tag und Projekt mit offener Arbeit | täglich | **Triage:** neue GitHub-Issues ohne Ticket einordnen (heute ignoriert der Webhook sie), rote CI, Renovate-PRs, veraltete Pläne | zuerst Regeln; ein Modell (`worker-cheap` oder Haiku über das Abo) nur, wenn etwas einzuordnen ist |
| Sprint | Sprintende | aus der Kapazität: so viele Tickets, wie die letzten drei Sprints und das Kontingent der Woche hergeben | `review` | Standard |
| Meilenstein | Kriterien erfüllt oder Appetit erreicht | nach Appetit, Startwert 2 Wochen für MVP-Meilensteine | `milestone` | `large` |
| Radar | Kalender oder Auslöser | halbjährlich | `radar` | `large`, P3 |

**Warum so:**
- **Ereignisse** kosten nichts, solange nichts passiert, und reagieren sofort (Arbeitsweise 4 im Masterplan).
- **Ein fester Tagestakt** für die Triage bündelt Kleines zu einem Lauf. Einzelne Weckrufe würden je Issue einen Lauf kosten.
- **Der Sprint misst sich am Durchsatz**, nicht am Kalender. Ein Agentensprint dauert so lange, wie Rechner und Kontingent für seine Tickets brauchen. Seine Länge folgt aus der Kapazität (ADR 0058, B4), gedeckelt durch den Wochenanteil des Kontingents (Abschnitt 4).
- **Der Appetit** ist die Obergrenze, die der Owner setzt. Ist er erreicht, entscheidet ein Rückblick: Umfang schneiden, verlängern oder stoppen. Das ist der Circuit Breaker gegen endloses Weiterlaufen.
- **Den Radar nach Kalender** gibt es nur, weil Technik sich ohne Ereignis im Projekt ändert. Halbjährlich ist die Empfehlung von Thoughtworks für eigene Radars.

**Veralteter Plan:** Der Tagestakt markiert ein Vorhaben als veraltet, wenn eins davon zutrifft:
- Seine Tickets nennen Bereiche (Pfade), die es auf dem Standardbranch nicht mehr gibt.
- `PRODUCT.md` ist neuer als der Plan.
- Der Plan ist länger als zwei Appetit-Perioden offen.

Ein veralteter Plan bekommt einen `review`, keine neue Planung.

### 4. Ressourcen-Steuerung: Kontingent als Fahrplan

**Ressourcen und was die Plattform von ihnen weiß:**

| Ressource | Grenze | Messung heute | Neu |
| --- | --- | --- | --- |
| Abo-Konto (Claude, Codex, Copilot) | 5-Stunden-Fenster, Woche | Tokens je Lauf und Konto (ADR 0057); Treffer per Regex | Rollende Summen je Konto über 5 h und 7 Tage; Schätzung der Decke |
| API-Anbieter | Geld | Tagessummen, harte Budgets (ADR 0053) | unverändert |
| Rechner | ein Auftrag je Rechner | Arbeitsplätze (ADR 0048) | unverändert |
| Cloudflare | Plan | Tageswerte (ADR 0053) | unverändert |

**Kontingent schätzen, ohne undokumentierte Schnittstellen:**
1. **Verbrauch:** je Konto die Tokens der letzten 5 Stunden und 7 Tage aus dem Ledger. Opus zählt nach dem Verhältnis der Listenpreise mehr als Sonnet, Haiku weniger. Daraus entsteht eine Einheit je Konto.
2. **Kalibrieren:** Bei jedem Treffer („limit“) speichert die Plattform den Stand der Einheit im Fenster. Der gleitende Mittelwert der Treffer ist die geschätzte Decke des Kontos. Bis zum ersten Treffer gilt ein vorsichtiger Startwert je Plan.
3. **Genauer, wo möglich:** Ein Statusline-Skript in den interaktiven Claude-Code-Sitzungen des Owners meldet `used_percentage` und `resets_at` der beiden Fenster an den Agenten seines Rechners. Dieselben Fenster gelten für die Läufe der Plattform, denn das Konto ist dasselbe. Mit `resets_at` endet die blinde Pause von 30 Minuten: Ein CLI pausiert genau bis zum Reset. Der Messfühler ist optional, weil er nur in interaktiven Sitzungen läuft.
4. **Der Owner verbraucht mit:** Chat und Claude Code teilen ein Kontingent. Die Schätzung sieht deshalb nur, was die Plattform verbraucht. Der Messfühler aus Punkt 3 sieht alles.

**Prioritätsklassen** (G5): Ein Lauf startet nur, wenn sein Kontingent über der Schwelle seiner Klasse liegt.

| Klasse | Arbeit | Startet bis zu dieser Auslastung im 5-h-Fenster | und in der Woche höchstens |
| --- | --- | --- | --- |
| P0 | Gespräch des Owners, Rückfragen | immer | immer |
| P1 | Tickets eines freigegebenen Sprints, QA-Nacharbeit | 85 % | im Plan der Woche |
| P2 | `review`, `planning`, `milestone`, `onboarding` | 70 % | im Plan der Woche |
| P3 | Triage mit Modell, `radar` | 50 % | 10 % unter dem Plan der Woche |

- **Plan der Woche:** Erlaubt ist bis zum Zeitpunkt *t* der Woche der Anteil `t / 7 Tage × (1 − Reserve)`. Startwert der Reserve: 30 % für den Owner (E3).
  - Ist die Plattform dem Plan voraus, laufen nur P0 und P1.
  - Kurz vor einem Reset darf sie nachholen, was übrig ist. So verfällt kein Kontingent, und keines wird vorgezogen.
- **Kostenleiter je Klasse:**
  1. Abo auf einem Rechner
  2. günstige API (Haiku, DeepSeek) für P2 und P3, wo die Aufgabe es erlaubt
  3. starke API nur für P1, nur innerhalb des Tagesbudgets in Dollar
  - Kein automatischer Weg führt über ein Limit des Owners hinaus.
- **Betriebsfenster** je Owner (E4): Stunden, in denen die Plattform Abo-Läufe der Klassen P1 bis P3 starten darf. Startwert: 18 Stunden am Tag, keine Dauerlast rund um die Uhr (Abschnitt 8).
- **Sichtbar** unter *Verbrauch & Limits*:
  - je Konto die Auslastung beider Fenster, ob geschätzt oder gemessen
  - die Reset-Zeiten
  - wofür das Kontingent der Woche ging, nach Klasse und Projekt

### 5. Sparsam mit Tokens: Regeln, die der Code durchsetzt

1. **Denken auf dem Abo, Ableiten ohne Modell:** Planung, Bestandsaufnahme, Meilenstein und Radar laufen auf dem Rechner. Berichte, Abdeckung, veraltete Pläne, Issues und Verteilung rechnet die Plattform selbst.
2. **Dateien statt Prompt:** `PRODUCT.md` und die `AGENTS.md` des Ziel-Repositorys liest das CLI selbst. Der Prompt nennt nur Ticket, Kriterien und Pfade.
3. **Ändern statt neu:** Rückblicke liefern einen Plan-Patch; ein neuer Plan entsteht nur bei einem neuen Vorhaben.
4. **Kleinster Kontext je Schritt:** Ein Schritt bekommt die Artefakte seines Vorgängers, nicht die Historie. Ältere Werkzeugergebnisse bleiben gekürzt (heute 600 Zeichen).
5. **Stabile Präfixe für den Cache:** Regeln und Skills stehen vorn und ändern sich selten (Masterplan, Sparhebel 4). Cache-Treffer kosten bei Opus und Sonnet 5.5 nur ein Zwanzigstel.
6. **Stufe aus der Einstufung:** T0/T1 klein, T2/T3 Standard, T4 groß, nach QA-Rückweisung eine höher (ADR 0043, gebaut).
7. **Batch, wo Zeit egal ist:** Triage über die API läuft als Batch (−50 %), falls sie nicht über das Abo läuft.

### 6. Autonomie: wer welchen Schritt freigibt

Erweitert den Katalog aus ADR 0040 P2 um die neuen Aktionsklassen:

| Aktion | Manuell | Ausgewogen | Hoch | Maximal |
| --- | --- | --- | --- | --- |
| `PRODUCT.md` anlegen oder ändern | Owner | Owner | Owner | Owner |
| Neues Vorhaben aus der Abdeckung | Vorschlag | Vorschlag | Vorschlag | startet die Planung |
| Plan freigeben | Owner | Owner | Owner | Owner |
| Plan-Patch aus `review` innerhalb des Meilensteins | Owner | Owner | frei, Owner sieht ihn | frei |
| Nächster Sprint | frei (heute) | frei | frei | frei |
| Radar-Ergebnisse | Backlog | Backlog | Backlog | Backlog |

- **Bewusst immer beim Owner:** das Ziel und die Freigabe eines ganzen Plans. Daran hängt der ganze Zweck („erst planen, dann bauen“).
- **Circuit Breaker je Projekt:**
  - Zwei Tickets in Folge mit „needs_human“, oder ein Sprint mit über 50 % Nacharbeit: Das Projekt pausiert, und ein `review` wird fällig.
  - Drei Kontingent-Treffer am Tag: Die Klasse P3 ruht bis zum nächsten Wochenreset.

### 7. Aktuell bleiben

| Was | Wie | Takt | Kosten |
| --- | --- | --- | --- |
| Abhängigkeiten | Renovate in jedem Ziel-Repository, `config:best-practices`, Mindestalter 3 Tage, PRs nach `dev`; die Triage ordnet sie ein | wöchentlich | keine Tokens |
| Modellkatalog der Plattform | Die Models API der Anbieter gegen `models/config.ts` prüfen; ein neues Modell wird ein Ticket „Alias prüfen“ mit Szenario-Test, kein stiller Wechsel | wöchentlich im Wartungs-Cron | ein Request |
| Technik je Projekt | `radar` | halbjährlich oder bei Auslöser | P3 |
| ADRs | Jede ADR hat einen Abschnitt „Rückprüfung“ mit Auslöser. `radar` prüft, ob einer eingetreten ist | mit dem Radar | in `radar` |

### 8. Nutzungsbedingungen der Abos

- **Was die Doku sagt** (Stand 02.12.2026):
  - `claude setup-token` ist für Skripte und CI gedacht.
  - Die Limits der Abos setzen „ordinary, individual usage“ voraus.
  - Abo-Anmeldedaten dürfen nicht zentral gespeichert oder für andere weitergereicht werden.
  - Produkte für Dritte und das Agent SDK als Bibliothek in einem Dienst gehören auf einen API-Schlüssel.
  - Anlass der Wochenlimits waren Dauerläufe rund um die Uhr.
- **Wie die Plattform das einhält:**
  - Das Token bleibt auf dem Rechner des Owners. Der Worker sieht es nie (`tooling/cli/src/coders/claude.ts`; geprüft, die API kennt es nicht).
  - Es läuft das unveränderte CLI.
  - Gearbeitet wird nur in eigenen Repositories.
  - Für Rechner anderer Mandanten (ADR 0032) gilt: nur deren eigene Anmeldung, nie das Abo des Owners.
- **Grauzone:** Ob eine Orchestrierung über `claude -p` noch „individual usage“ ist, lässt die Doku offen. Darum gelten Betriebsfenster, Reserve und Klasse P3 als Bremse, keine Dauerlast.
- **Bei Zweifel:** Unbeaufsichtigte Hintergrundarbeit (P3) kann auf API-Schlüssel umgestellt werden (E5).
- Diese Einordnung ist keine Rechtsberatung.

## Reihenfolge

Senkrecht geschnitten, jeder Schritt mit Szenario-Test (simulierter Rechner, simuliertes GitHub) und einer Abnahme, die der Owner auf dev in fünf Minuten sieht (Arbeitsweise des Masterplans).

| Schritt | Inhalt | Abnahme auf dev | Hängt ab von |
| --- | --- | --- | --- |
| **Z1 Kontingent sehen** (gebaut 02.12.2026, Stand unten) | 5-h-Fenster und Woche je Konto, Kalibrierung an Treffern, Pause bis zum Reset, Anzeige unter *Einstellungen → Aktivität* | Je Konto Auslastung und Reset-Zeit; nach einem Treffer pausiert das CLI bis zum Reset | – |
| **Z2 Klassen und Wochenplan** (gebaut 02.12.2026, Stand unten) | Prioritätsklassen P0–P3 im Verteiler, Reserve, Betriebsfenster; ein gedrosseltes Abo lässt Tickets warten | Bei hoher Auslastung wartet ein Ticket, ein Gespräch läuft, und die Oberfläche sagt warum | Z1 |
| **Z3 Ziel und Bestandsaufnahme** (gebaut 02.12.2026, Stand unten) | Ablauf `onboarding`, Vorlage `PRODUCT.md` je Profil, `goal_sha`, Pull Request | Ein vorhandenes Repository verbinden: Bestandsaufnahme lesen, Rückfragen beantworten, PR mit `PRODUCT.md` | – |
| **Z4 Rückblick und Plan-Patch** (gebaut 02.12.2026, Stand unten) | Ablauf `review`, Schema für Plan-Patches, Auslöser Sprintende und geänderte `PRODUCT.md` | Sprint endet → Patch-Vorschlag mit Begründung → Freigabe → nächster Sprint | Z3 |
| **Z5 Meilensteine und Abdeckung** | `milestone_key`, Abdeckung, Vorschlag des nächsten Vorhabens, Ablauf `milestone`, Appetit als Circuit Breaker | Meilenstein erfüllt → nächstes Vorhaben steht als Vorschlag bereit | Z4 |
| **Z6 Tagestakt** | Triage neuer Issues, roter CI, Renovate-PRs; veraltete Pläne; Circuit Breaker je Projekt | Ein Issue von Hand in GitHub anlegen → am nächsten Tag ist es eingeordnet | Z2 |
| **Z7 Aktuell bleiben** | Renovate-Vorlage, Prüfung des Modellkatalogs, Ablauf `radar` | Ein Radar-Lauf liefert ADR-Kandidaten mit Quellen ins Backlog | Z2, Z3 |

Z1 und Z3 sind unabhängig und können nebeneinander laufen. Z1 zuerst, weil jeder spätere Ablauf Kontingent braucht und sonst blind läuft.

### Stand Z4 (02.12.2026)

| Teil | Stand |
| --- | --- |
| Ablauf | gebaut: `review` auf der Engine (`workflow/review.ts`), ein Schritt „Rückblick“ des Planers. Er liest den Plan, wie er jetzt ist, mit kurzen Verweisen (die ersten 8 Zeichen der ID), den Bericht des letzten Sprints (ADR 0058, B4), das Ziel und nur die Gespräche dieser Runde, nicht die Planung davor |
| Auslöser | gebaut: Endet ein Sprint eines freigegebenen Plans, startet `finishSprint` den Rückblick statt des nächsten Sprints. Ein Sprint ohne Vorhaben (von Hand angelegt) läuft weiter wie bisher. Ein Push, der `PRODUCT.md` im Zielbranch ändert, setzt `projects.goal_changed_at` (Migration 0056); der nächste Rückblick weist auf die geänderte Datei hin und löscht die Marke. Er startet deswegen keinen eigenen Rückblick: Ohne laufenden Plan gibt es nichts abzugleichen |
| Patch | gebaut: Ein Block ```` ```patch ```` mit `{"ops":[…]}`, Operationen `add`, `move`, `drop`, `epic`, `sprint` (neuer Sprint am Ende). `patchProblems` (`work/plan-patch.ts`) prüft gegen den Plan: nur Tickets in `backlog` oder `ready` verschieben oder streichen, nur in geplante Sprints, Abhängigkeiten nicht in einem späteren Sprint, keine Kreise, höchstens 20 Tickets je Sprint, kein leerer neuer Sprint. `applyPatch` legt Neues an (bei einem Fehler wieder weg) und verschiebt in einem Batch; Streichen heißt: aus dem Sprint, zurück in den Backlog, nichts wird gelöscht |
| Freigabe | gebaut: Ein leerer Patch beendet den Rückblick, und der nächste Sprint startet ohne den Owner. Jede Änderung wartet auf ihn, weil E6 offen ist: `POST /api/initiatives/:id/review/approve` prüft erneut, wendet an, legt Issues für neue Tickets an und startet den nächsten Sprint; `…/review/skip` geht ohne Änderung weiter; Änderungen verlangen über die Route der Planung (`…/revise`) |
| Ort | gebaut: zuerst ein freier Rechner des Projekts als `ask`, Klasse P2 (Z2), aber Stufe Standard statt `large`: Ein Abgleich braucht kein Opus. Liefert er keinen lesbaren Block, schreibt die Cloud mit dem Modell des Planers (`planner-strong`); eine Modellwahl je Schritt gibt es noch nicht |
| Anzeige | gebaut: Im Vorhaben im Office die Begründung, jede Änderung als Satz, warum ein Patch nicht passt, und die drei Entscheidungen; die Phase heißt „Rückblick wartet auf dich“ |
| Beweis | `tests/plan-review.test.ts` (Prüfung und Lesen des Patches, Sprintende → Rückblick, leerer Patch → nächster Sprint, Freigabe wendet an, Rückgabe und Weiter ohne Änderung, Webhook `push` mit `PRODUCT.md`), `tests/office-plan-review.test.tsx` |
| Offen | Abnahme auf dev mit einem echten Sprint. E6: Mit „Ja“ gilt ein Patch ab „Hoch“ innerhalb eines Meilensteins ohne Freigabe; dafür braucht es die Meilensteine aus Z5. Der Auslöser „Projekt hinzugefügt“ (Ziel erarbeiten) ist noch nicht gebaut. Die Bestandsaufnahme ist weiter Text; der Rückblick liest das Repository selbst |

### Stand Z3 (02.12.2026)

| Teil | Stand |
| --- | --- |
| Ablauf | gebaut: `onboarding` auf der Engine (`workflow/onboarding.ts`), ein Schritt „Ziel und Bestandsaufnahme“ des Planers. Abweichend von Abschnitt 2 sind Bestandsaufnahme und Entwurf **ein** Schritt: Beide lesen dasselbe Repository, zwei Schritte würden es zweimal lesen. Die Bestandsaufnahme ist Text im Artefakt, noch kein JSON nach Schema; ein Schema kommt, sobald ein Ablauf sie maschinell liest (Z4) |
| Träger | ein Vorhaben „Ziel: <Projekt>“, damit Rückfragen, Änderungswünsche, Wiederholen und Abbrechen wie bei der Planung laufen. Es erscheint nicht in der Liste der Vorhaben; je Projekt läuft höchstens ein Entwurf |
| Vorlage | gebaut: `productTemplate` je Profil und Phase, mit den Abschnitten Zweck, Nutzer, Erfolgskriterien, Nicht-Ziele, Leitplanken (immer, erst fragen, nie), Technik, Meilensteine (Ergebnis, Abnahmekriterien, Appetit) und Offene Fragen. Der erste Meilenstein ist das erste Epic des Profils in seiner Phase; die Fragen des Profils stehen als Hinweis darin. Die Plattform prüft die Pflichtabschnitte und mindestens einen Meilenstein (`productProblems`) |
| Ort | gebaut: zuerst ein freier Rechner des Projekts als `ask`, Stufe `large`, Klasse P2 (Z2); Rückfragen schreibt er unter „Offene Fragen“ in den Entwurf. Liefert er keinen verwendbaren Block, schreibt die Cloud (`planner-strong`), die auch `ask_owner` stellen kann |
| Freigabe | gebaut: `POST /api/projects/:id/goal/approve` (nur mit `github:write`) committet die Datei auf `agent/produkt-ziel-<id>` und öffnet den Pull Request in den Zielbranch. Wiederholbar ohne zweiten Commit oder PR. Danach hält `projects` Hash (`goal_sha`, sha-256 des Texts), Commit, PR und Zeitpunkt (Migration 0055) |
| Änderungen | gebaut: `POST /api/projects/:id/goal/revise`; der Planer schreibt die Datei mit allen bisherigen Wünschen neu. Antworten auf Rückfragen über die Route des Vorhabens |
| Planung | gebaut: Hat ein Projekt ein freigegebenes Ziel, sagt der Planungs-Prompt, dass `PRODUCT.md` gilt und wo sie liegt, solange der PR offen ist. Das CLI liest die Datei selbst; der Prompt trägt sie nicht |
| Anzeige | gebaut: Block „Ziel“ auf der Projektseite im Office: starten mit Hinweis, Bestandsaufnahme und Entwurf lesen, Rückfragen beantworten, Änderungen verlangen, freigeben, danach Fassung und PR |
| Beweis | `tests/project-goal.test.ts` (Block lesen und prüfen, Vorlage, Ablauf mit Rückgabe und Neufassung, Freigabe mit simuliertem GitHub, Ziel im Planungs-Prompt), `tests/office-project-goal.test.tsx` |
| Offen | Abnahme auf dev mit einem echten Repository. Auslöser „Projekt hinzugefügt“ und „`PRODUCT.md` geändert“ (Webhook `push`) folgen mit Z4, weil erst dann ein Abgleich da ist, der darauf antwortet (Nachtrag: der zweite ist mit Z4 gebaut). Die Anzeige ist nicht im Browser gesehen, weil das Office die Anmeldung des Owners braucht |

### Stand Z2 (02.12.2026)

| Teil | Stand |
| --- | --- |
| Regel | gebaut, rein und ohne Datenbank (`usage/plan-gate.ts`): P0 läuft immer. P1 bis 85 %, P2 bis 70 %, P3 bis 50 % des 5-Stunden-Fensters. Die Woche gibt bis zu einem Zeitpunkt den vergangenen Anteil plus einen Tag Vorlauf frei, mal (100 % − Reserve); P3 bleibt 10 Punkte darunter. Eine rollende Woche ohne bekannten Reset hält nur die Reserve. Ohne gelernte Decke hält nur das Betriebsfenster etwas an |
| Regeln des Owners | gebaut: Tabelle `plan_policy` (Migration 0054), `GET`/`PUT /api/usage/quota/policy` (nur der Owner, mit Version), Formular unter *Verbrauch & Limits → Limits*. Vorgabe 30 % Reserve, 6 bis 24 Uhr Europe/Berlin |
| Verteiler | gebaut: `findLocalSeat` prüft je Coding-CLI mit Abo das Konto für die Klasse (Ticket P1, Gespräch P0, Planung auf dem Rechner P2). Ein CLI mit API-Schlüssel wird nicht gedrosselt |
| Warten statt zahlen | gebaut (`nodes/placement.ts`): Hält das Abo ein Ticket zurück, wartet es auch bei `local-first`, statt in die Cloud zu gehen; die Wartung alle 15 Minuten startet es, sobald die Regel es erlaubt. Die Planung weicht wie bisher auf die Cloud aus, weil der Owner auf seinen Plan wartet. **Geändert 07.12.2026:** Der Owner hat für ein volles Abo die API mit Tagesbudget gewählt. Bei `local-first` geht ein zurückgehaltenes Ticket jetzt in die Cloud, wenn ein Modell mit Schlüssel über der Mindestqualität der Rolle und zulässig für den Inhalt des Projekts erreichbar ist (`ModelRouter.canServe`); sonst wartet es wie bisher. `local-only` und ein Ticket mit eigenem Rechner warten immer. Das Tagesbudget (ADR 0053) deckelt die Kosten |
| Anzeige | gebaut: Unter *Aktivität* je Abo, welche Klassen es gerade nimmt, und der erste Grund, warum eine wartet; darüber die Regeln mit Weg zum Ändern |
| Beweis | `tests/plan-gate.test.ts` (Klassen, Woche, Stunden über Mitternacht, Texte, Platzierung, API auf SQLite und Postgres), `tests/office-plan-quota.test.tsx` |
| Offen | Abnahme auf dev. Die Kostenleiter für P2 und P3 auf günstige API-Modelle folgt mit den Abläufen aus Z4 bis Z7, die es heute noch nicht gibt |

### Stand Z1 (02.12.2026)

| Teil | Stand |
| --- | --- |
| Zählen | gebaut: Jede Modellrunde eines Abos zählt als API-Gegenwert in Dollar (`usage/coder-quota.ts`), je Konto und Stunde (`coder_usage_hourly`) und im laufenden 5-Stunden-Fenster (`coder_quota`, Migration 0053). Das Fenster beginnt mit dem ersten Lauf nach dem letzten Reset; die Woche läuft rollend oder ab dem bekannten Reset |
| Reset aus den Worten des CLI | gebaut: `usage/limit-notice.ts` liest Fenster und Reset-Zeit aus der Meldung des CLI: Epoch, Uhrzeit mit Zeitzone, Datum oder Wochentag, „Try again in …“. Unbekannte Formen ergeben nichts, kein Raten |
| Decke lernen | gebaut: Bei jedem Treffer wird der Stand des betroffenen Fensters zur Decke, spätere Treffer verschieben sie um 30 % |
| Pause | gebaut (`nodes/coder-pause.ts`): bis zum genannten Reset, auf jedem Rechner mit demselben Abo-Konto. Ohne Zeit eine Schätzung, 15 bis 90 Minuten. Anmeldefehler und Rate-Limits eines API-Schlüssels bleiben bei 30 Minuten auf diesem Rechner. Der Satz im Gespräch nennt die Zeit und ob sie geschätzt ist |
| API | gebaut: `GET /api/usage/quota` |
| Anzeige | gebaut: Block „Kontingent der Abos“ unter *Einstellungen → Aktivität*, je Konto beide Fenster, Decke, Reset (gemessen oder geschätzt) und Pause |
| Beweis | `tests/coder-quota.test.ts` (Meldungen, Fenster, zwei Rechner auf einem Konto, SQLite und Postgres), `tests/office-plan-quota.test.tsx` |
| Offen | Messfühler aus der Statuszeile (Abschnitt 4, Punkt 3); Abnahme auf dev mit einem echten Treffer. Die Anzeige ist nicht im Browser gesehen, weil die Seite die Anmeldung des Owners braucht |

## Entscheidungen des Owners

| Nr. | Frage | Empfehlung |
| --- | --- | --- |
| E1 | Ziel als Datei `PRODUCT.md` im Ziel-Repository (Git als Quelle, ADR 0019) oder nur in der Datenbank? | **Entschieden 02.12.2026:** Datei `PRODUCT.md`; die Datenbank hält den Bezug (`goal_sha`, Commit, PR) |
| E2 | Pläne zusätzlich als Dateien im Repository spiegeln (Spec Kit, Harness-Artikel), oder bleiben sie in Datenbank und Issues? | Vorerst nicht. Die Issues sind der lesbare Plan. Neu prüfen nach Z4 |
| E3 | Reserve des Abos für den Owner | **Entschieden 02.12.2026:** 30 % je Woche, einstellbar unter *Verbrauch & Limits → Limits* |
| E4 | Betriebsfenster für unbeaufsichtigte Abo-Läufe | **Entschieden 02.12.2026:** 18 h am Tag, ab 6 Uhr (Europe/Berlin), für P1 bis P3; einstellbar wie E3 |
| E5 | P3 (Triage mit Modell, Radar) über das Abo oder über einen API-Schlüssel mit eigenem Budget? | Abo innerhalb von Reserve und Fenster; API-Schlüssel, sobald die Plattform Mandanten außer dem Owner bedient |
| E6 | Darf ab „Hoch“ ein Plan-Patch innerhalb eines Meilensteins ohne Freigabe gelten? | Ja; das Ziel und ganze Pläne bleiben immer beim Owner |

## Folgen

- **Neue Daten:**
  - `projects.goal_sha`
  - `tasks.milestone_key`
  - eine Tabelle für Kontingent-Treffer und Messwerte je Konto
  - je Ablauf die Artefakte wie heute
  - Migration in D1 und das Postgres-Schema nachziehen (ADR 0045)
- **Neue Aktionsklassen im Policy-Katalog;** die Doku [So arbeiten die Agenten](../agents-operating-model.md) wird mit jedem Schritt nachgezogen.
- **Kosten:** Der Rückblick kostet je Sprint einen Modellschritt der Standardstufe, `onboarding` und `milestone` je einen großen. Alles Übrige rechnet die Plattform ohne Modell. Gegenüber heute fällt die Neuplanung bei Änderungswünschen oft weg, weil ein Patch reicht.
- **Was ungenau bleibt:** Ohne Messfühler ist das Kontingent geschätzt. Anthropic veröffentlicht keine Mengen, und der Chat des Owners verbraucht unsichtbar mit. Die Oberfläche kennzeichnet geschätzte Werte.

## Rückprüfung

Neu entscheiden in diesen Fällen:
- Anthropic dokumentiert eine Schnittstelle für das Restkontingent, oder die Nutzungsbedingungen ändern sich.
- `step_scores` und `task_outcomes` zeigen nach drei Rückblicken, dass Patches schlechter laufen als neue Pläne.
- Ein Projekt passt in keine Zielvorlage.

## Quellen

- GitHub Spec Kit: https://github.com/github/spec-kit, https://github.github.io/spec-kit/reference/agentic-sdd.html
- Kiro Specs: https://kiro.dev/docs/specs/
- BMAD Method: https://github.com/bmad-code-org/BMAD-METHOD
- Anthropic, Building effective agents: https://www.anthropic.com/engineering/building-effective-agents
- Anthropic, Effective harnesses for long-running agents: https://www.anthropic.com/engineering/effective-harnesses-for-long-running-agents
- Anthropic, Effective context engineering: https://www.anthropic.com/engineering/effective-context-engineering-for-ai-agents
- Claude Code: Best practices, Kosten, Statusline, Headless, Authentifizierung, Rechtliches: https://code.claude.com/docs/en/best-practices, https://code.claude.com/docs/en/costs, https://code.claude.com/docs/en/statusline, https://code.claude.com/docs/en/headless, https://code.claude.com/docs/en/authentication, https://code.claude.com/docs/en/legal-and-compliance
- Claude-Abo und Claude Code: https://support.claude.com/en/articles/11145838-using-claude-code-with-your-pro-or-max-plan
- Consumer Terms: https://www.anthropic.com/legal/consumer-terms
- Prompt Caching, Batch: https://platform.claude.com/docs/en/build-with-claude/prompt-caching, https://platform.claude.com/docs/en/build-with-claude/batch-processing
- Shape Up: https://basecamp.com/shapeup
- Renovate: https://docs.renovatebot.com/key-concepts/scheduling/, https://docs.renovatebot.com/key-concepts/minimum-release-age/
- Thoughtworks, eigener Radar: https://www.thoughtworks.com/insights/blog/build-your-own-technology-radar
- ADR-Praxis: https://learn.microsoft.com/en-us/azure/well-architected/architect-role/architecture-decision-record, https://docs.aws.amazon.com/prescriptive-guidance/latest/architectural-decision-records/adr-process.html
