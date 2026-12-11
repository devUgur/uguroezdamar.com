# Dauerbetrieb: jeder Platz arbeitet, jedes Projekt hat ein Ziel und eine Adresse

- **Stand:** 07.12.2026, Live-Zustand von `api-dev` um 20:15 Uhr (`/api/seats`, `/api/situation`, `/api/usage/quota`, `/api/projects`, `/api/events`) und Code auf `dev` (`506cbfd`)
- **Anlass:** Owner am 07.12.2026: Zwei Entwickler stehen auf den Rechnern still, obwohl die Cloud mit freien Modellen arbeitet. Er muss ständig Commits bestätigen. Projekte arbeiten nicht auf ein Ziel hin, und keines hat eine besuchbare Dev-Adresse.
- **Einordnung:** Konkretisiert Phase 1 (R1, R3, R6) und Phase S (S4, S7) des [Masterplans](platform-masterplan.md) für genau diese vier Punkte. Er ersetzt keinen Schritt dort; was hier gebaut wird, wird dort als erledigt markiert.
- **Grenzen, die bleiben:** Release nach `main`, neue Repositories, Secrets, Anlegen bei Anbietern (`infra`) und das Repository der Plattform selbst bleiben beim Owner (ADR 0067, 0071). Kein Domainkauf; Dev und Vorschau laufen auf `workers.dev` (ADR 0063).

## 1. Befund

| # | Befund | Beleg (api-dev, 07.12.2026) | Folge |
| --- | --- | --- | --- |
| D-B1 | **Die Rechner haben nur ein Konto.** Beide Rechner (`DESKTOP-UVFI0K0`, `Ugur`) sind online und bereit. Ihr einziger Coder ist das Claude-Abo, und davon sind 73 % der Woche verbraucht. Bei 20 % Reserve sind Tickets und Planung bis Di., 17:18 gesperrt, Hintergrund bis Do., 08:00. Auf `Ugur` ist Codex angemeldet (`desktopLogin: true`), wird aber nicht als Coder angeboten. Die freien Modelle der Plattform erreicht kein Rechner | `/api/seats` (`coders: ["claude"]`), `/api/usage/quota` (Tore P1 bis P3 zu) | `repoan-cli` arbeitet nur auf Rechnern (`local-only`); seine drei Tickets warten bis Dienstag, während die Cloud dieselbe Art Arbeit mit Nemotron Ultra erledigt |
| D-B2 | **Die freie Figur nennt den falschen Grund.** Beide Rechner-Entwickler zeigen „Wartet auf dich“ mit dem Grund einer Lieferung aus `mein-neues-projekt`. Der eigene Grund (Abo-Anteil verbraucht) steht nur am Ticket | `/api/seats`, Feld `idle` beider Plätze | Der Owner sieht nicht, dass ein zweites Konto die Plätze sofort füllen würde |
| D-B3 | **Freigaben je Commit.** In drei Tagen kamen mindestens 22 Freigabeanfragen: 8 Commits an CI-Dateien (Klasse `pipeline`, hart auf jeder Stufe), 6 an Abhängigkeiten (`deps`, frei erst ab „Maximal“), 8 Pull Requests (`pr`, frei ab „Hoch“). Dazu kommen Tore, die auf den Owner warten: Ziel freigeben (`uguroezdamar` seit Tagen), QA-Einschätzung (RC-8), „nach 4 Runden rot“ (MNP-24) | `/api/events` Typ `approval_requested`, `/api/situation` | Jede Anfrage hält einen Platz an; drei Tickets (VS-8, VS-10, VS-11) ändern dieselbe `package.json` und CI und fragen je Commit einzeln |
| D-B4 | **Nur ein Projekt arbeitet selbstständig.** `video-studio` steht auf „Selbstständig“. `repoan-cli` und `mein-neues-projekt` haben die Stufe „Maximal“, aber den Autopiloten aus, also Betriebsart „Aus“ (`policy/mode.ts`). `uguroezdamar` wartet auf die Freigabe seines Ziels. `albiononlinepro` und `viralsync-io` stehen auf „Aus“ und haben kein Ziel | `/api/situation` (`autopilot`, `hasGoal`, `waiting`) | Die Kette Ziel → Plan → Sprint → Ticket (S2) läuft nur in einem von sechs Projekten |
| D-B5 | **Kein Projekt außer der Plattform hat eine Adresse.** `domain` ist bei fünf von sechs Projekten leer. Die Fabrik (ADR 0072) legt die Dev-Adresse nur für neue Projekte an, ihr erster echter Lauf steht aus. Für bestehende Repositories gibt es keinen Weg (E6 offen), und der Zugang zu Cloudflare liegt nicht im Tresor | `/api/projects`, [Umgebungen](environments-plan.md) Abschnitt „Stand“, ADR 0072 „Offen“ | Der Owner kann keine Arbeit eines Agenten im Browser ansehen; ein Ticket ist „fertig“, ohne dass jemand es laufen sah |

## 2. Zielbild

1. **Kein Platz bleibt frei, solange es Arbeit gibt, die er tun darf.** Ein Rechner hat eine Kette von Konten: erst das Abo, dann ein zweites Abo, dann die freien Modelle der Plattform. Ein Ticket wartet nur, wenn kein Glied der Kette es übernehmen darf, und die Figur sagt dann genau das.
2. **Der Owner gibt Rahmen frei, nicht Schritte.** Er gibt je Projekt einmal das Ziel und je Sprint einmal den Plan frei, mit den Grenzen, die darin berührt werden (CI, Abhängigkeiten). Einzelfragen bleiben nur für die harten Grenzen, und die gebündelt: eine Karte je Ticket, nicht je Commit.
3. **Jedes aktive Projekt arbeitet auf sein Ziel hin.** Das Ziel hat messbare Kriterien. Der Planer leitet daraus Vorhaben und Sprints ab, der Rückblick misst gegen das Ziel, und die Projektakte zeigt den Fortschritt.
4. **Jedes Projekt hat eine Dev-Adresse**, oder bei Apps ohne Oberfläche einen Link mit derselben Rolle. Sie entsteht aus dem Office ohne Handarbeit im Dashboard, und ein rotes Dev-Deployment hält die Merges an (schon gebaut, ADR 0072).

## 3. Schritte

Reihenfolge nach Wirkung je Aufwand. Jeder Schritt endet mit grünem `pnpm check`, einem Szenario-Test und einer Abnahme, die der Owner im Office sieht.

| Schritt | Inhalt | Stellen im Code | Abnahme |
| --- | --- | --- | --- |
| **D1 Der eigene Grund an jedem Platz** | Ein bereiter Platz, dessen Konto zurückgehalten ist, nennt das als Grund („Abo-Anteil für Tickets bis Di., 17:18 verbraucht; zweites Konto fehlt“), nicht ein Warten auf den Owner aus einem anderen Projekt. Der Grund nennt, was ihn löst | `work/reason.ts`, Seats-Route (`idle`), `nodes/placement.ts` (`throttled`) | Beide Rechner-Figuren zeigen beim Überfahren ihren Abo-Grund; ein Test prüft die Rangfolge der Gründe |
| **D2 Kette der Konten je Rechner** | (a) Codex als zweiter Coder, wo angemeldet; die Anmeldung meldet der Rechner schon. (b) **Modellzugang der Plattform** für Rechner: ein OpenAI- und Anthropic-kompatibler Endpunkt der Agenten-API, mit dem Token des Rechners, hinter dem Router mit Modus, Mindestqualität und Datenrichtlinie des Projekts. Ein Coding-CLI auf dem Rechner (Claude Code oder opencode über `*_BASE_URL`, wie heute schon Z.ai und lokale Modelle) arbeitet damit im lokalen Checkout. (c) Die Platzwahl geht die Kette durch: Abo → zweites Abo → Plattform-Modelle → Cloud (bei `local-first`) → warten. `local-only` heißt „nur auf einem Rechner“, nicht „nur mit dem Abo“ | `nodes/placement.ts`, `nodes/port.ts` (`NODE_CODERS`, `CODER_PLACES`), neu `models/gateway.ts` in `apps/api`, `tooling/cli/src/coders/` (neuer Coder `platform`), `egress/egress.ts` (Freigabe des Hosts) | Mit gesperrtem Abo-Anteil nehmen beide Rechner Tickets von `repoan-cli` an; die Figur zeigt Konto und Modell; das Verbrauchsbuch bucht 0 $ und das Modell. Szenario-Test mit nachgebildetem Rechner |
| **D3 Keine zwei Tickets auf denselben Dateien** | Der Planer nennt je Ticket seine Bereiche (Dateien oder Ordner). Tickets mit gemeinsamem Bereich laufen nacheinander, auch auf verschiedenen Plätzen. Grundlagen wie „Prüfskript und CI“ werden ein Ticket am Anfang eines Sprints, nicht drei parallele | Planer-Prompt und Plan-Schema (`workflow/planning*`), Bereiche in `work/limits.ts` | VS-8, VS-10 und VS-11 aus diesem Befund wären ein Ticket oder liefen nacheinander; Test mit zwei Tickets auf `package.json` |
| **D4 Rahmen statt Einzelfreigabe** | (a) **Sprint-Rahmen:** Der Plan eines Sprints nennt, welche Tickets CI, Deploy-Konfiguration oder Abhängigkeiten ändern. Gibt der Owner den Sprint frei, laufen deren Commits auf ihrem `agent/…`-Branch ohne Einzelfrage; der Merge bleibt an Prüfung und Betriebsart gebunden. Den Rahmen gibt es im Katalog schon für `publish`, `spend` und `infra`. (b) **Eine Karte je Ticket:** Offene Freigaben desselben Tickets werden eine Karte mit dem Diff aller Commits. (c) **Tore mit eigenem Weg** (Rest von R1): Ist eine QA-Einschätzung „nicht ausreichend belegt“, holt die Plattform die fehlenden Belege selbst (CI-Status, vollständiger Diff) und lässt die QA erneut entscheiden. Bei „4 Runden rot“ kommt ein Ticket „Prüfung einrichten“ davor | `policy/catalog.ts` (`frame` für `pipeline`, `deps`), `policy/engine.ts`, Approvals-Route und Office-Karte, `workflow/delivery.ts`, `work/autopilot-plan.ts` | Ein Sprint mit CI-Ticket läuft nach einer Freigabe bis zum PR durch. Gemessen über `approval_requested`: Einzelfreigaben je Tag sinken auf die harten Grenzen |
| **D5 Ziel, Fortschritt und Betriebsart je Projekt** | (a) Das Ziel (`PRODUCT.md`) bekommt messbare Kriterien; die Projektakte zeigt je Kriterium erledigt oder offen, die Vorhaben dazu und den nächsten Schritt. (b) Der Rückblick eines Vorhabens misst gegen das Ziel und schlägt das nächste vor. (c) Ein Projekt mit Ziel und ohne Betriebsart zeigt in der Akte „steht still, weil Aus“ mit einem Klick auf „Selbstständig“. (d) Der Tagesbericht (R7) zählt je Projekt erreichte Kriterien | `work/situation.ts`, Ziel-Ablauf (`workflow/`), Projektakte im Office (`apps/office/src/features/…/project`), R7 | Drei Projekte arbeiten 48 Stunden ohne Klick (Abnahme von Phase 1); die Akte zeigt den Fortschritt gegen das Ziel |
| **D6 Dev-Adresse für jedes Projekt** | (a) **Voraussetzung beim Owner:** Cloudflare-Zugang als Variablengruppe der Stufe „Entwicklung“ im Tresor, Ruleset für die Tags `env-v*`. (b) **Erster echter Lauf der Fabrik** mit einem Wegwerfprojekt, danach Abbau: beweist Repository, Startdateien, OIDC-Abruf, Deployment und Inventar. (c) **„Umgebung einrichten“ für bestehende Projekte (E6):** ein Fabrik-Lauf für ein verbundenes Repository, mit Plan, einer Freigabe und PR auf `dev`. Er enthält Manifest, Aufruf von `project-deploy.yml@env-v2` und die Wrangler-Datei, passend zur Art des Projekts. Das erste Deployment setzt die Dev-Adresse in der Akte. Pilot `mein-neues-projekt`, dann `video-studio`. Ein CLI-Projekt wie `repoan-cli` bekommt statt einer URL die Release- oder Artefaktseite. (d) Danach Vorschau je Pull Request über Worker Previews (E7) | `apps/api/src/factory/` (neuer Lauf-Typ für bestehende Repositories, `blueprints.ts`), `project-deploy.yml`, Projektakte | Die Akte von `mein-neues-projekt` zeigt einen Dev-Link, der Klick öffnet die laufende App; der nächste Merge deployt dorthin |

**Was nicht passiert:**
- Ressourcen bei Cloudflare werden nie vom Rechner des Owners angelegt. Das lokale Wrangler-Konto ist ein anderes; angelegt wird nur über den Ablauf der Plattform mit dem Zugang aus dem Tresor.
- Kein Agent bekommt ein Werkzeug, das selbst bei einem Anbieter anlegt; das bleibt die Fabrik mit ihrer Freigabe.
- Keine Arbeit nur, damit das Office beschäftigt aussieht: Ein Platz ohne passende Arbeit bleibt frei und sagt das.

## 4. Was der Owner entscheidet

| # | Frage | Empfehlung |
| --- | --- | --- |
| DE1 | Reihenfolge der Kette auf den Rechnern | Claude-Abo → Codex-Abo → freie Modelle der Plattform → Cloud. Das Abo bleibt erste Wahl, weil es auf schwierigen Tickets am besten ist; die freien Modelle füllen die Lücke, statt dass ein Platz wartet |
| DE2 | Heißt `local-only` „nur Rechner“ oder „nur Abo“? | „Nur Rechner, mit jedem Konto der Kette“. Für `repoan-cli` war `local-only` gewählt, damit kein schwaches Cloud-Ergebnis gemergt wird; die Mindestqualität der Rolle gilt auch im Modellzugang |
| DE3 | Darf der Sprint-Rahmen auch CI-Dateien umfassen? | Ja, für Commits auf `agent/…`-Branches von Projekten, deren Repository selbst kein Secret hält (Fabrik-Projekte holen ihre Variablen per OIDC, ADR 0072). Bei Projekten mit Repository-Secrets bleibt CI eine Einzelfreigabe, weil ein Workflow auf einem Branch diese Secrets lesen könnte |
| DE4 | Betriebsart der Projekte heute | `repoan-cli` und `mein-neues-projekt`: „Selbstständig“, ihre Stufe ist schon „Maximal“. `uguroezdamar`: Ziel freigeben, dann „Begleitet“, weil die Plattform ihr eigenes Repository nie selbst mergt. `albiononlinepro` und `viralsync-io`: erst ein Ziel entwerfen lassen, Betriebsart danach |
| DE5 | Zugang zu Cloudflare im Tresor | Ein Konto-Token mit *Account → Workers Scripts → Edit*, eingeschränkt auf das Plattformkonto (Vorlage *Edit Cloudflare Workers*, [Anleitung](../operations/project-deploy.md)), dazu die Konto-ID, in einer Gruppe „Hosting Cloudflare“ der Stufe „Entwicklung“. Kein Token aus den Einstellungen eines einzelnen Workers: Das kann keine neuen Worker anlegen. Produktion bekommt später ein eigenes Token |

## 5. Reihenfolge

1. **Sofort, ohne Code:** DE4 im Office (fünf Klicks), DE5 im Tresor (`pnpm ugur vars set`), Codex auf `Ugur` als Coder freischalten, wenn DE1 so entschieden ist.
2. **D1** (klein, macht alles Weitere sichtbar).
3. **D2** (größter Hebel: zwei freie Plätze arbeiten sofort, ohne Kosten).
4. **D4 (b, c)**, dann **D4 (a)** nach DE3.
5. **D6 (b)**, dann **D6 (c)** mit `mein-neues-projekt`.
6. **D3** und **D5** neben D4, weil sie den Planer betreffen.

Jeder Schritt bekommt beim Bau eine Zeile im Masterplan (Abschnitt 1 oder 6) und einen Beleg aus `api-dev` nach dem Deploy.

## 6. Umgesetzt

**D1 und D2, gebaut am 07.12.2026** (`tests/platform-models.test.ts`):

- **Coder `platform`** („Plattform-Modelle“): Claude Code im Container des Rechners, aber mit `ANTHROPIC_BASE_URL` auf die Agenten-API statt auf ein Abo. Keine Anmeldung, kein Konto im Tresor des Rechners. Zugang ist das Einmal-Token, mit dem der Job schon seinen Quellstand holt; es gilt nur für diesen Job. Der Container darf genau den Host der Plattform erreichen.
- **Modellzugang** `POST /api/nodes/jobs/<id>/model/v1/messages` (`apps/api/src/nodes/model-gateway.ts`): übersetzt das Anthropic-Format in den Router und zurück, mit Streaming, Werkzeugen und Werkzeug-Ergebnissen. Er wählt das Modell der Rolle mit Mindestqualität (`floor`), der Stufe des Tickets und der Datenrichtlinie des Projekts (`strict`: nur Anbieter ohne Training). Kurze Hilfsaufrufe von Claude Code (Haiku) gehen an `worker-cheap`. Jeder Aufruf steht im Verbrauchsbuch (`model_calls`) und als `model_result` mit `via: platform` in den Ereignissen. Sind alle Modelle ausgelastet, antwortet er mit 529 `overloaded_error`; der Rechner zählt das als Limit, nicht als Fehler des Tickets.
- **Kette der Platzwahl:** Abo → weitere Abos → Plattform-Modelle → Cloud (bei `local-first`) → warten. Die Plattform-Modelle haben kein Abo-Kontingent und keine Owner-Reserve; sie kommen nur zum Zug, wenn der Router für die Rolle ein ausreichend starkes Modell erreicht. Nur für Umsetzungen, nicht für Fragen. `local-only` bleibt auf dem Rechner und arbeitet so auch mit gesperrtem Abo.
- **D1:** Ein bereiter, freier Rechnerplatz zeigt in `/api/seats` seinen eigenen Grund, wenn alle seine Konten zurückgehalten sind: Abo-Anteil bis wann, und was ihn löst (Agent neu starten, damit er die Plattform-Modelle anbietet; Codex ist angemeldet, aber nicht für Tickets).

**Was der Owner einmal tut:** den Agenten auf beiden Rechnern neu starten (`pnpm ugur node`); erst der neue Agent bietet „Plattform-Modelle“ an. Codex als zweites Abo: `pnpm ugur node coder login codex` (DE1).

## 7. Befund und Korrektur vom 11.12.2026

Live-Zustand von `api-dev` am 11.12.2026 gegen 20:15 Uhr (`/api/situation`, `/api/deliveries`, `/api/seats`, `/api/approvals`, `task_transitions`): `video-studio` stand seit dem 08.12.2026 still, obwohl Betriebsart „Selbstständig“ und Stufe „Maximal“ galten.

| # | Ursache | Beleg | Korrektur |
| --- | --- | --- | --- |
| D-B6 | **Die eigene App holte zurückgelegte Tickets nach „in Arbeit“.** Eine Sekunde, nachdem der Autopilot VS-27 zurückgelegt hatte, bewegte die Regel R1 es wegen eines Pushs von `uguroezdamar-agents-dev[bot]` wieder nach „in Arbeit“. Kein Ablauf gehörte dazu; das Lagebild zählte es drei Tage als laufende Arbeit | `task_transitions` 249 und 250 zu VS-27; dasselbe bei VS-29 und RC-11 | R1 bis R3 schweigen für einen Bot bei jedem Ticket, an dem schon ein Ablauf gearbeitet hat (`trace/rules.ts`). Ein Ticket „in Arbeit“ oder „Review“ ohne offenen Ablauf, dessen letzter Ablauf abgebrochen oder gescheitert ist und das zuletzt ein Ablauf oder ein Bot bewegt hat, geht nach einer ruhigen Stunde ins Backlog (`workflow/orphans.ts`) |
| D-B7 | **Ein Sprint-Ticket wartete auf ein zurückgelegtes.** VS-28 im aktiven Sprint S6 hing an VS-27, das in keinem Sprint mehr lag. Der Autopilot nimmt beim Zurücklegen nur Abhängige desselben Sprints mit | `/api/situation`, `waits` von video-studio | Solche Tickets folgen ihrer Abhängigkeit ins Backlog, ein dadurch leerer Sprint schließt, und der Planer bekommt den Plan wieder (`releaseStrandedTickets`) |
| D-B8 | **Die Rechner konnten Python und Go nicht prüfen.** Von 25 Lieferungen seit dem 06.12.2026 wurden vier gemergt; die übrigen endeten nach drei bis fünf Runden mit roter Prüfung auf dem Rechner (`install: Exit 1`, `check: Exit 127`) | `/api/deliveries`, Zusammenfassungen der Schritte | Werkzeug-Image mit Python und Go, PyPI und Go-Proxy als Paketquellen (ADR 0042, Nachtrag „Toolchains“) |
| D-B9 | **Einzelfreigaben halten weiter an** (D-B3, D4 offen): vier offene Freigaben in `repoan-cli` und `mein-neues-projekt`, drei davon Klasse `deps` bei Stufe „Hoch“, eine `pipeline` | `/api/approvals` | Mit Stufe „Maximal“ entstehen `deps`-Freigaben nicht mehr (Einstellungen unten); die vier offenen entscheidet der Owner, `pipeline` bleibt immer bei ihm. D4 bleibt der eigentliche Schritt |

**Was der Owner einmal tut:** den Agenten auf beiden Rechnern neu starten (`pnpm ugur node up`); erst der neue Agent baut das Werkzeug-Image.

**Einstellungen auf `dev` seit dem 11.12.2026** (alles im Office oder per `pnpm ugur autopilot mode` änderbar):

- Selbstständig (Stufe „Maximal“, Merge nach QA): `video-studio`, `repoan-cli`, `mein-neues-projekt`, `albiononlinepro`. Begleitet (Owner mergt): `uguroezdamar`, `viralsync-io`.
- Alle Projekte: Ausführung `local-only`, Coder `claude`. Tickets laufen damit nur auf den Rechnern und nur über das Claude-Abo, nie über freie oder Cloud-Modelle; ohne Rechner warten sie.
- Abo-Fenster 0–24 Uhr, Owner-Reserve 20 %. `video-studio`: zwei Tickets gleichzeitig (ein Ticket je Rechner).
