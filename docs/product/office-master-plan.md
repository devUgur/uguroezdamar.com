# Masterplan Office: Stand, Zielbild und Reihenfolge

- **Stand:** 01.12.2026 (Abschnitt 0 und E12, E13); Abschnitte 2 bis 9 vom 30.11.2026, geprüft gegen den Code auf `dev` (`875d0f2`)
- **Zweck:** Die eine Seite, die sagt, was das Office ist, was davon läuft, was fehlt und in welcher Reihenfolge es gebaut wird
- **Besitzer:** Owner (Ugur). Gepflegt bei jeder abgeschlossenen Phase und bei jeder Entscheidung aus Abschnitt 11
- **Abgelöst als Fahrplan am 06.12.2026** durch den [Masterplan Agentenplattform](platform-masterplan.md) ([ADR 0070](../architecture/decisions/0070-one-platform-three-products.md)). Dieses Dokument bleibt Verlauf und genaue Beschreibung der gebauten Bausteine; neue Schritte und Entscheidungen stehen dort.
- **Vorrang bis 06.12.2026:** Dieser Plan ersetzte als Fahrplan den [Agenten-Firmenplan](agent-company-plan.md), die [Office-Brain-Roadmap](../architecture/office-brain/roadmap.md) und die Reihenfolge der [Plattform-Migration](../architecture/platform-migration.md). Diese Dokumente bleiben als Verlauf und Detailquelle erhalten. Gültige ADRs gelten weiter; wo dieser Plan eine ADR ändern will, steht das in Abschnitt 11 als offene Entscheidung.

## 0. Jetzt, danach, später (Stand 30.11.2026, abends)

Dieser Abschnitt sagt, woran gerade gearbeitet wird. Es gibt genau einen Schritt unter „Jetzt“. Alles Weitere in diesem Dokument ist Hintergrund dazu.

### Warum es sich nach Stillstand anfühlte

| Eindruck des Owners | Ursache | Folge für die Arbeitsweise |
| --- | --- | --- |
| Projekte, Einträge und Verbrauch sind weg; nur noch `uguroezdamar.com` zu sehen | Es gibt drei getrennte Datenwelten: `api-dev` (D1, alle sechs Projekte), der lokale Docker-Stack (eigenes Postgres, nur das Startprojekt) und der lokale Node-Host (eigene Datei). Portal und Office auf `localhost` sprachen mit dem Docker-Stack | Eine Umgebung zum Ansehen: dev |
| Agenten stehen nach dem Neuladen woanders | Seit ADR 0047 weiß der Server nur, wer was tut; wo eine Figur im Leerlauf ist, rechnet jeder Browser für sich | Leerlauf aus der Uhrzeit ableiten, damit jedes Neuladen und jeder Browser dasselbe Bild zeigt |
| 30 Minuten Warten auf einen Cron | Der Beweislauf lief als Ausprobieren am lebenden System; das Zeitlimit von 40 Minuten ist ein Fangnetz und war der einzige Weg, einen hängenden Schritt zu bemerken | Rechner melden Beginn, Fortschritt und Ende; ein Verbindungsabbruch gibt das Ticket sofort zurück. Beweise laufen als Szenario-Test in Sekunden |
| Unklar, woran gearbeitet wird | Drei Sitzungen bauten gleichzeitig an Abläufen, Welt und Inspector | Ein Schritt zur Zeit, mit einer Abnahme, die der Owner in fünf Minuten auf dev sieht |
| Das eigentliche Ziel fehlt: mehrere Entwickler, mehrere Projekte, ein Rechner als sichtbarer Arbeitsbereich | Phase 2 wurde nie begonnen; die Zeit ging in Absicherung (Phase 1) und in die Welt | Phase 2 ist der nächste Schritt und wird zuerst gebaut |

### Arbeitsweise ab jetzt

1. **Eine Umgebung zum Ansehen.** Geschaut wird auf dev: `office-dev.uguroezdamar.com`, die Portal-Preview und `api-dev`. Lokale Oberflächen sprechen mit `api-dev`. Docker-Stack und lokaler Node-Host sind nur für Tests und bleiben sonst aus.
2. **Ein Schritt zur Zeit, senkrecht geschnitten.** Jeder Schritt enthält Daten, API, Oberfläche und Test und endet mit etwas, das im Office auf dev zu sehen ist.
3. **Beweis vor dem Ausprobieren.** Jeder Schritt bekommt einen Szenario-Test mit simuliertem Rechner und simuliertem GitHub, der in `pnpm check` in Sekunden läuft. Der Lauf auf dev bestätigt danach nur noch.
4. **Ereignisse vor Uhren.** Was passiert, wird gemeldet, sobald es passiert. Cron und Zeitlimit bleiben als Fangnetz.
5. **Jede Sitzung in ihrem Worktree, mit benanntem Bereich** (Abschnitt 9a). Diese Sitzung führt den Plan und die Reihenfolge.

### Die Schritte

| Stand | Schritt | Was der Owner danach auf dev sieht | Wer |
| --- | --- | --- | --- |
| Erledigt, vom Owner abgenommen am 30.11.2026 | **S1 Ein Ort, ein Bild.** Lokale Oberflächen sprechen standardmäßig mit `api-dev`. Leerlauf der Figuren folgt der Uhrzeit (gebaut, [ADR 0047, Nachtrag 2](../architecture/decisions/0047-office-world-of-hex-rooms-and-browser-simulation.md)). Verbindungsabbruch eines Rechners gibt das Ticket sofort zurück, der Rechner meldet Beginn und Ende je Phase | Lokal und auf `office-dev` dieselben sechs Projekte und derselbe Verbrauch; Neuladen ändert das Bild nicht; ein gezogener Stecker führt in Sekunden zu einem neuen Versuch | Plan-Sitzung (API, CLI), Office-Sitzung (Leerlauf) |
| **Jetzt** | **S2 Rechner ist ein Arbeitsplatz.** Mitarbeiter und Arbeitsplätze als eigene Daten (Phase 2). Ein gekoppelter Rechner erscheint als Arbeitsbereich mit seinem Entwickler; ein Klick zeigt Gerät, laufenden Auftrag und letzte Läufe | Zweiten Rechner koppeln: ein zweiter Arbeitsbereich mit eigenem Entwickler erscheint | Plan-Sitzung (Daten, API), Inspector-Sitzung (Ansicht), Office-Sitzung (Platz in der Welt) |
| Danach | **S3 Mehrere Projekte gleichzeitig.** Verteiler mit Schlange und Vorrang je Projekt; im Office steht an jeder Figur das Projekt und das Ticket, mit Projektfarbe und Filter | Zwei Tickets aus zwei Projekten laufen gleichzeitig auf zwei Plätzen, und man sieht, wer woran sitzt | wie S2 |
| Gebaut, Abnahme offen | **S4 Verbrauch vollständig und lesbar.** Kosten mit Cache und Nebenzeit, Tagessummen, Cloudflare-Plan und Kontingente, Guthaben, alle Grenzen an einer Stelle ([ADR 0053](../architecture/decisions/0053-usage-costs-quotas-and-limits.md)). Abo-Läufe stehen seit ADR 0057 mit Tokens und 0 $ darin. Offen: GPU-Sekunden von Modal | Verbrauch & Limits: Überblick, Limits, Infrastruktur, Läufe, Aufrufe, jede Zeile aufklappbar | Verbrauch-Sitzung |
| Später | **S5 Englisch und Routen.** Alle Texte englisch mit Wächter, Routen nach Abschnitt 7 | Kein deutsches Wort in der Oberfläche | offen |
| Gebaut, Abnahme mit echten Anmeldungen offen | **Mehrere CLIs und Abos.** Claude Code, Codex und GitHub Copilot hinter einem Vertrag, Wahl je Projekt, Ausweichen bei leerem Kontingent ([ADR 0052](../architecture/decisions/0052-coding-clis-behind-one-contract.md)) | Rechner meldet mehrere CLIs; ein Ticket läuft über Codex | CLI-Sitzung |
| Gebaut, kein echter Lauf | **Weitere Pläne für Claude Code.** Z.ai GLM Coding Plan und ein Modell auf dem Rechner (Ollama, LM Studio), jeder als eigener Plan; strenge Projekte nie an Z.ai, lokale Modelle nur mit Wahl am Projekt ([ADR 0052, Nachtrag 3](../architecture/decisions/0052-coding-clis-behind-one-contract.md)). Offen, Sache des Owners: Schlüssel von Z.ai anmelden, Ollama oder LM Studio starten und ein Modell wählen, je ein Ticket als Beleg | Ein Ticket läuft über ein lokales Modell, ohne dass ein Anbieter den Code sieht | CLI-Sitzung |
| Später | Egress-Proxy (Phase 6) | | |

**Autopilot (gebaut 04.12.2026):** [ADR 0067](../architecture/decisions/0067-autopilot.md).
- **Anlass:** Auf dev lief nichts. Sechs Projekte, keines mit Ziel, zwei Ziel-Entwürfe warteten seit Tagen auf eine Freigabe, kein Sprint. Das Lagebild kannte den nächsten Schritt je Projekt, nur ging ihn niemand.
- **Was er tut:** Der Autopilot geht diesen Schritt je Projekt selbst, über dieselben Funktionen wie ein Klick des Owners: Ziel, Entwurf, Plan und Rückblick freigeben, Rückfragen nach 30 Minuten mit dem Vorschlag beantworten, Sprints und Tickets starten, das nächste Vorhaben aus `PRODUCT.md` planen.
- **Grenzen:** Merge, Release, CI und neue Repositories bleiben bei Autonomie und Owner. Es gibt eine Sperre je Projekt, ein Betriebsfenster, höchstens zwei Vorhaben am Tag und einen Circuit Breaker.
- **Einschalten:** je Projekt unter *Einstellungen → Berechtigungen* oder mit `pnpm ugur autopilot on <projekt|all>`.
- **Damit ist O6 teilweise erledigt:** Das Ziel führt zum Vorhaben, und nach dem letzten Sprint folgt das nächste. Meilensteine als Daten und Abdeckung folgen mit Z5, der Tagesbericht mit O9.
- **Entscheidungen:** FL1 ist für Projekte mit Autopilot entschieden (mindestens „Hoch“), ebenso E6 („Ja“, und nicht nur innerhalb eines Meilensteins). FL4 ist ersetzt: Nicht der Chef handelt nach 60 Sekunden, sondern die Plattform nach der Frist, und nur bei Rückfragen.

**Audit der Agentenplattform (02.12.2026):** [Befunde und Reihenfolge](../architecture/agent-platform-audit-2026-12.md). Kurz: Fundament trägt; es fehlen eine Messung der Arbeitsqualität, Rollen und Skills als Daten und ein lesbares Gedächtnis. Gebaut dabei: Das Profil eines Mitarbeiters zeigt Workflows, Skills, Gedächtnis je Projekt und seine Läufe. Am selben Tag folgten die Schritte 2 bis 6 des Audits: Aufräumen, Seite *Qualität*, Rollen und Skills als Dateien (`apps/api/definitions`), Gedächtnis mit Fassungen und Korrektur, Wissensgraph als Bild und im Menü, Zeitleiste je Lauf, fremde Werkzeuge über MCP-Server (*Einstellungen → Werkzeuge*). Die Regressionssammlung zum Wiederholen ist ebenfalls gebaut (Aufgaben mit festem Ausgangsstand, Runden, die nie mergen; *Einstellungen → Qualität*). Offen: eine erste echte Runde und die Abnahme aller neuen Seiten im Browser.

**Wissenssystem (angenommen 04.12.2026, W1 und W2 gebaut):** [Plan](knowledge-plan.md), [ADR 0069](../architecture/decisions/0069-knowledge-system-stage-3.md). Hebt Wissen und Gedächtnis von Stufe 2 auf 3 und 4: erst eine Messung der Trefferqualität (W1, Recall@8 und MRR ohne Modell), dann Reranker, Kontext je Abschnitt und ADRs mit „ersetzt durch“ (W2), ein Code-Graph aus dem Workstation-Container mit `code_explore` und `code_impact` (W3), `.platform/context.md` für die Rechner und pgvector für den Node-Host (W4), Fakten mit Gültigkeit nach Graphiti (W5), Bibliotheks-Doku und Projekt-Wiki (W6, W7). Alles auf D1 und Vectorize, kein Vertex, keine Graphdatenbank. W1 erfüllt die Bedingung aus E4 vom 30.11.2026. E1 bis E6 sind wie empfohlen entschieden. W1 ist gebaut: Abrufsammlung und Messung unter *Einstellungen → Qualität*, Laufmaße in der Regressionsrunde. W2 ist gebaut: Reranker (je Projekt an), Kontext je Abschnitt (je Projekt aus, einschalten startet einen vollen Indexlauf), ADRs als Entscheidungen mit „ersetzt durch“ im Treffer. Als Nächstes: Vorschläge bestätigen, messen (die Messung zeigt die Zahlen mit und ohne Reranker), Kontext einschalten, erneut messen; dann W3.

**Produktzyklus vom Ziel bis zum Merge (Vorschlag 02.12.2026):** [ADR 0059](../architecture/decisions/0059-product-cycle-from-goal-to-merge.md). Jedes Projekt bekommt ein Ziel als `PRODUCT.md`. Daraus folgen Meilensteine, Vorhaben und Tickets. Ein Rückblick je Sprint ändert den Plan per Patch, statt neu zu planen. Der Verteiler kennt das Abo-Kontingent (5-Stunden-Fenster und Woche) und vergibt es nach Prioritätsklassen mit einer Reserve für den Owner. Reihenfolge Z1–Z7. Gebaut: Z1 (Kontingent sehen), Z2 (Klassen, Reserve, Betriebsfenster), Z3 (Ziel als `PRODUCT.md` mit Bestandsaufnahme, Freigabe per Pull Request), Z4 (Rückblick nach jedem Sprint mit Plan-Patch; ein leerer Patch lässt den nächsten Sprint von selbst starten). Entschieden: E1, E3, E4; offen: E2, E5, E6.

**Stand Nachvollziehbarkeit (02.12.2026):** Jede Antwort speichert, an welchem Arbeitsplatz, mit welchem Programm und Modell sie entstand, samt Verbrauch und Dauer; das Office zeigt es klein unter der Antwort, im Gespräch und im Protokoll. Jedes Gespräch zeigt sein Projekt, die Chat-Liste lässt sich nach Projekt filtern ([ADR 0057, Nachtrag](../architecture/decisions/0057-accounts-models-and-activity.md)). Offen: Abnahme im Browser durch den Owner; Herkunft der eigenen Nachrichten.

**Projektfabrik (Vorschlag 03.12.2026):** [Plan](projektfabrik-plan.md). Ein neues Projekt vom Wunsch bis zum Löschen automatisch: Fragebaum mit Ja/Nein und Empfehlung, Repository aus einer Vorlage in einer eigenen GitHub-Organisation als Sandkasten, Umgebungen und Secrets je Projekt in Infisical mit OIDC, Inventar aller Ressourcen und Abbau. Es fehlen sieben Bausteine (B1–B7) und Zugänge, die nur der Owner anlegen kann (F0). Holt „Projektvorlagen“ und „DevOps-Provisionierung“ aus der Park-Liste (Abschnitt 3); das ist Entscheidung P1. Gebaut ist F1: Rückfragen als Ja/Nein oder Auswahl mit Empfehlung, ein Klick im Office beantwortet sie. Der Rest ist nicht gebaut.

**Im Fluss bleiben (Vorschlag 03.12.2026):** [Plan](flow-plan.md). Anlass: Auf „Was sollen wir jetzt machen?“ antwortet ein Agent mit „nichts auf meinem Tisch“, alles wartet auf Freigaben, die Rollen kommen nicht zum Einsatz. Ursachen: Autonomie steht ohne Wahl auf „Manuell“, es gibt kein Lagebild über Projekte und Firma, Auswahlknöpfe nur bei Rückfragen in Vorhaben, Gespräche gehen an einen Mitarbeiter statt an den Chef, Smalltalk läuft auf dem starken Modell, die Herkunft nennt keine Laufzeit. Reihenfolge K1 (Herkunft mit Laufzeit) bis K9 (mehrere Cloud-Entwickler); Kern sind K3 (Lagebild) und K4 (Weiter-Karte mit Auswahl A–E unter jeder Antwort). Gebaut am 03.12.2026: K1 bis K4, Abnahme auf dev offen. Offen: FL1 bis FL4, K5 bis K9.

**Nachverfolgbarkeit (freigegeben 03.12.2026):** [Plan](traceability-plan.md), [ADR 0062](../architecture/decisions/0062-project-keys-and-git-traceability.md). Jedes Projekt bekommt ein Kürzel und jedes Ticket eine Nummer (`UGR-42`). Commits, Branches, Pull Requests, CI und Deployments werden über Branchname, Commit-Text, Trailer und PR-Titel den Tickets zugeordnet und als Spiegel in D1 gehalten. Ein Merge in den Integrationsbranch mit grüner CI schließt ein Ticket ohne Handgriff; das ändert ADR 0035, Punkt 2. Das Office zeigt je Projekt einen Commit-Graphen wie VS Code (*Verlauf*) und am Ticket den Block *Entwicklung*. Reihenfolge N1 (Schlüssel) bis N8 (Pipeline und DORA-Kennzahlen); NV1 bis NV10 nach Empfehlung angenommen. Gebaut am 03.12.2026: N1 (Kürzel je Projekt, Nummer je Ticket, `/t/UGR-42`, Issue-Titel mit Schlüssel); Abnahme auf dev offen. N2: jeder Statuswechsel läuft über `work/transition.ts`, mit Quelle, Grund und Beleg in `task_transitions`; ein Wächter-Test verbietet rohe Statusänderungen. N3: Git-Spiegel je Projekt (Commits mit Eltern, Branches, PRs, CI, Bezüge zu Tickets) aus den Webhooks `push`, `pull_request` und `check_suite`, mit Nachladen und Abgleich im Cron; lesbar über `git/log` und `git/refs`. N4: Die Plattform schreibt Schlüssel in Branch, Commit-Trailer, PR-Titel und -Text der Agenten; für Menschen `pnpm ugur ticket`, ein Commit-Hook und Autolinks auf GitHub. N5: Regeln R1 bis R7 bewegen Tickets aus Git (Branch → in Arbeit, PR → Prüfung, Merge in den Integrationsbranch mit grüner CI → erledigt mit Notiz, Revert → Backlog); `trace_policy` je Projekt, nie aus `blocked`, nur über Webhooks. Die Abnahme auf dev fand zwei Fehler (D1-Grenze von 100 Werten, Check-Suites ohne Lauf), beide behoben; vor N6 kommt deshalb die Härtung H1 bis H4: Eingang für Webhooks mit Wiederholung, Grenzen und Mengen, schnellerer CI-Stand, Gesundheit in API, CLI und Smoke-Test (Plan, Abschnitt 14). H1 gebaut: Jede Zustellung von GitHub wird zuerst gespeichert und sofort beantwortet, die Arbeit läuft danach; Fehlschläge wiederholt der Cron (1, 5, 15, 60 Minuten), danach bleiben sie als tot sichtbar. H2 gebaut: Die Grenzen von D1 (100 Werte je Anweisung, 1.000 Abfragen je Aufruf) gelten in beiden Test-Adaptern und auf dem Node-Host; Tickets werden je Stapel aufgelöst (2.000 Commits einlesen: 2.926 → 155 Abfragen); PR-Commits mit Seiten; echte GitHub-Daten als Fixtures. H3 gebaut: Ein wartender Abschluss fragt GitHub sofort; es zählen die Pflicht-Checks des Integrationsbranchs (`trace_policy.checks`), eine rote Vorschau hält nichts mehr auf; das Fangnetz im Cron fragt nach 5 Minuten, die am längsten nicht gefragten zuerst. H4 gebaut: `GET /api/projects/:id/git/health`, `pnpm ugur trace status|sync` und ein Smoke nach jedem API-Deploy auf dev; damit ist die Härtung vor N6 abgeschlossen. N6 gebaut: Projektseite → *Verlauf* zeigt den Commit-Graphen wie in VS Code mit Branches, Tickets, PRs und CI; ein Klick öffnet Nachricht, Dateien und Diff je Datei, `j`/`k` wechseln, Filter nach Text, Ticket, Autor und „nur ohne Ticket“, darüber der Gesundheitsstand aus H4. Vergleichen und Live-Aktualisierung folgen. H5 gebaut: Nacharbeit aus einer Durchsicht von H1 bis H4 (abgebrochene Läufe, Fangnetz, Zeitlimit für GitHub, Eingang je Mandant, `pnpm ugur trace retry|dismiss`, Postgres-Tests in der CI).

**Umgebungen (freigegeben 03.12.2026):** [Plan](environments-plan.md), [ADR 0063](../architecture/decisions/0063-environments-and-urls-per-project.md). E1 bis E3 gebaut am 03.12.2026: Jedes Projekt hat Apps aus `.github/platform.json` (oder aus den Namen seiner GitHub-Umgebungen) und je App Produktion, Dev und Vorschauen je PR, gespiegelt aus GitHubs Deployments über den Eingang und den Cron. Ein erfolgreiches Deployment verknüpft die Tickets, die es brachte (R8). Das Office zeigt die Tafel *Umgebungen* auf der Projektseite, Chips an der Projektkarte, Links in der Projektliste und am Ticket „dev ✓ seit …“. Diese Plattform meldet `api` und `office` unter eigenen Umgebungen mit Adresse, `site` und `portal` über Vercel. Offen: Der Owner bestätigt `deployments: read` an der GitHub App. UV1 geändert am 03.12.2026: keine eigene Domain, Dev und Vorschau laufen auf Cloudflares `workers.dev`. E4 gebaut am 03.12.2026: der wiederverwendbare Workflow `project-deploy.yml` ([Anleitung](../operations/project-deploy.md)); offen sind der Tag `env-v1` mit einem ersten echten Lauf, E5 (Access im Plattformkonto, einmal durch den Owner) und E6 (Einrichten per Agent).

**Projekte, Repositories und Variablen (angenommen 03.12.2026):** [Plan](projects-plan.md), [ADR 0064](../architecture/decisions/0064-a-project-owns-repositories.md), [ADR 0065](../architecture/decisions/0065-project-variables-vault.md). Ein Projekt besitzt mehrere Repositories (Rolle, ein primäres); Portfolio-Projekte (ADR 0034) gehen darin auf. Jedes Projekt bekommt einen eigenen Variablen-Tresor je Stufe (AES-GCM in der Agenten-API, geteilte Gruppen, Lese-Tokens, `pnpm ugur vars`); kein Agent liest Werte. P1 gebaut am 03.12.2026: Migration `0072`, `GET /api/projects/:id`, Repositories zuordnen, Projektseite mit Reitern (Übersicht, Repositories, Planung, Wissen, Einstellungen), Projektliste als Karten. Die Agenten schreiben bis P2 (Git je Repository) nur ins primäre Repository. Die Umgebungen aus E1 bis E4 stehen im Reiter Übersicht und auf den Projektkarten. Als Nächstes P2 oder P3 (Tresor), nach Wahl des Owners; P2 gibt auch den Apps aus E1 ihr Repository.

**Orchestrierung (Plan 03.12.2026):** [Plan](orchestration-plan.md). Ein Assistent als Ansprechpartner, Rollen als Spezialisten mit `delegate`, Abläufe aus festen Bausteinen als Daten (Strukturprüfung, Ziel, Vorhaben, Recherche, Entwurf, Architektur, Plan, Sprint, Lieferung, Rückblick), ein UI/UX-Designer mit Wireframes in der Planung, installierbare Skills je Agent, Sprints je Bereich für große Projekte. Schritte O1 (Bausteine als Daten) bis O9 (Takt); Entscheidungen OR1 bis OR5. O1 gebaut am 03.12.2026: die vier Abläufe als Dateien unter `apps/api/definitions/flows/`, die Engine liest Ergebnis, Eingänge und Ende statt Namen.

**Die Agenten sprechen (Vorschlag 02.12.2026):** [ADR 0060](../architecture/decisions/0060-agents-speak.md), Entwurf mit Anbietervergleich in [Stimme der Agenten](../architecture/agent-voice.md). Jeder Mitarbeiter bekommt eine eigene Stimme. Mit eingeschalteter Stimme liest das Office vor, während der Text hereinströmt: Ziel ist der erste Ton nach höchstens 700 ms, Code wird nicht vorgelesen, Stopp sofort. Gesprochen wird auf dem Server hinter einem `SpeechPort`; die Adapter brauchen nur `fetch` und `WebSocket` und laufen damit im Worker wie im Node-Host. Es gelten dieselben Schlüssel, dieselbe Datenrichtlinie, derselbe Verbrauch und dieselben Limits wie bei den Modellen. Reihenfolge V1 (Durchstich mit ElevenLabs und Browser-Stimme) bis V6 (eigene Stimmen auf Modal). Offen: V-E1 bis V-E4 des Owners. Gebaut ist seit dem 05.12.2026 der Gesprächsmodus (V5) mit der Stimme des Browsers: Der Talk-Knopf neben dem Mikrofon im Eingabefeld beginnt ein Gespräch mit dem gewählten Mitarbeiter. Eine Pause sendet das Gesagte als Nachricht, die Antwort wird Satz für Satz vorgelesen, und die Figur spricht und hört in der Welt zu. Der Owner kann dem Mitarbeiter ins Wort fallen: Was das Mikrofon mithört, wird am Text von dessen eigenem Echo getrennt (am Computer an, am Telefon unter *Einstellungen → Darstellung* einschaltbar). Das läuft ohne Server, Anbieter und Schlüssel und mit den Stimmen des Geräts; Vollduplex wie bei einem Realtime-Modell braucht den Sprachkanal. Sprachkanal und Stimmen vom Server (V1 bis V4) sind nicht gebaut.

**Gespräch mit dem Mitarbeiter selbst, mit menschlicher Stimme (gebaut 05.12.2026, nur `dev`):** Standard des Talk-Knopfs. Was der Owner sagt, geht nach einer Pause als Nachricht an den gewählten Mitarbeiter, wie getippt; er antwortet mit seinen Werkzeugen und seinem Gedächtnis, und die Antwort wird Satz für Satz in einer menschlichen Stimme gesprochen. Der Owner kann hineinsprechen: Die Stimme wird sofort leiser und schweigt, sobald seine ersten Wörter verstanden sind (gemessen 0,9 s); was er sagt, ist seine nächste Nachricht. Erkennung (Whisper large-v3-turbo) und Stimme (Qwen3-TTS) laufen auf einer eigenen GPU bei Modal, ohne fremden Anbieter, in neun Sprachen. Wählbar bleiben *Plaudern* (Haru, unten) und *Browser*. Seit Stufe 1 (05.12.2026) verhält er sich dabei wie ein Gesprächspartner: Er weiß, dass er gehört wird, antwortet kurz und mündlich und sagt vor einem Werkzeug, was er tut; schweigt er trotzdem, sagt das Office „Moment, ich schau kurz nach“ und später „Ich bin noch dran“. Fällt der Owner ihm ins Wort, kommt sofort ein „Okay“, und der Mitarbeiter erfährt am nächsten Schritt, was der Owner will und wo er unterbrochen wurde, statt die alte Antwort zu Ende zu schreiben. Stufe 2 (05.12.2026): Reaktionen kommen nur einmal, nach einem fertigen Satz ist der Mitarbeiter nach gut einer halben Sekunde am Zug statt nach einer ganzen, und er spricht mit eigenen, entworfenen Stimmen (vier je Sprache, gleichbleibend von Satz zu Satz); sein eigenes Echo aus dem Lautsprecher hält das Office nicht mehr für den Owner. Offen: Abnahme nach Gehör und am iPhone, Tonfall je Satz und Zuhörlaute, Satzende am Tonfall erkennen, Verbrauch im Office, Freigabe für Produktion. Einzelheiten in [Stimme der Agenten](../architecture/agent-voice.md#gebaut-der-agent-selbst-mit-menschlicher-stimme-05122026) und [Stufe 1](../architecture/agent-voice.md#gebaut-menschlicher-sprechen-stufe-1-05122026).

**Plaudern mit menschlicher Stimme (gebaut 05.12.2026, nur `dev`):** Als Wahl *Plaudern* spricht der Talk-Knopf im Eingabefeld mit Haru-4B auf einer eigenen GPU bei Modal: beide Seiten gleichzeitig, mit Dazwischenreden, in neun Sprachen, jede Rolle mit eigener erzeugter Stimme. Der Ton geht vom Browser direkt zum Dienst, die API signiert nur das Ticket und schreibt die Rollenkarte. Die Stimme plaudert und ist nicht der Agent: keine Werkzeuge, kein Gedächtnis. Offen: Mitschrift, Verbrauch im Office, Freigabe für Produktion. Einzelheiten in [Stimme der Agenten](../architecture/agent-voice.md#gebaut-gespräch-mit-menschlicher-stimme-05122026).

**Gespräch mit Haru (Vorschlag 05.12.2026):** [Plan](voice-conversation-plan.md). Der Owner will auf dem iPhone mit einem Assistenten sprechen wie in einem Telefonat, mit dem Full-Duplex-Modell Haru-4B. Die Prüfung ergab: Haru lässt sich nach Sitzungsbeginn nicht per Text steuern, liefert keine Mitschrift der Nutzerseite und ist laut Autoren kein verlässlicher Assistent; Deutsch ist gelistet, aber nicht belegt. Deshalb kein eigenes Projekt, sondern ein Gesprächsmodus des Office (`/talk`, als Web-App auf dem Home-Bildschirm) mit einem Sprachkanal und zwei Spuren: Haru auf Modal plaudert, der Chef arbeitet und wird über den `SpeechPort` aus ADR 0060 vorgelesen. Reihenfolge G0 (Hörprobe auf Modal, ohne Code an der Plattform) bis G7; G1 baut den Sprachkanal, den auch V1 braucht. G0 läuft seit dem 05.12.2026 als Modal-App `uguroezdamar-voice-probe` hinter einem Schlüssel: Haru-4B hält die Echtzeit (A10: 51 bis 66 ms je 133-ms-Rahmen, L4 nur mit Triton-Codec verlässlich), der Kaltstart dauert etwa eine Minute, und Haru antwortet auf Deutsch; Messwerte im Plan, Abschnitt 10. Offen: die Hörprobe des Owners am iPhone und danach G-E2 bis G-E9; an der Plattform ist nichts gebaut. Die ADR für „Sprache zu Sprache“, die ADR 0060 zurückgestellt hat, entsteht mit diesen Entscheidungen.

**Stand Abos auf den Rechnern (01.12.2026):** Koppeln, Abo anmelden und Verbinden sind ein Ablauf (`pnpm ugur setup`, `pnpm ugur node join`, `pnpm ugur node coder login`); der Agent meldet eine neue Anmeldung oder gestartetes Docker innerhalb einer Minute; Sonnet ist die Regel, Haiku für kleine und Opus für kritische Tickets, nach einer Rückgabe der QA eine Klasse höher ([ADR 0052, Nachtrag 1](../architecture/decisions/0052-coding-clis-behind-one-contract.md), [Betrieb](../operations/coding-clis.md)). Offen, Sache des Owners: auf dem zweiten Computer das Abo anmelden, auf dem ersten Docker starten und den doppelten Arbeitsplatz entfernen; danach ein echtes Ticket je Rechner als Beleg. Offen, nicht gebaut: Start des Agenten ohne Terminal und Passphrase nach einem Neustart (E11). Seit dem Abend des 01.12.2026 gibt es dafür einen Befehl, `pnpm ugur node up`: Er fragt die Plattform, ob die Kopplung noch gilt, und koppelt einen im Office entfernten Rechner von selbst neu ([ADR 0054, Nachtrag 3](../architecture/decisions/0054-permissions-per-employee-and-ready-seats.md)).

**Konten, Modellwahl und Aktivität (01.12.2026, [ADR 0057](../architecture/decisions/0057-accounts-models-and-activity.md)):**

| Teil | Stand |
| --- | --- |
| Konto je Anmeldung | gebaut: Die Anmeldung fragt nach einem Namen; der Rechner meldet CLI, Art (Abo oder API-Schlüssel) und Namen. Gleicher Name auf zwei Rechnern ist ein geteiltes Abo. `pnpm ugur node coder name <cli>` benennt eine bestehende Anmeldung |
| Modell je Klasse und CLI | gebaut: *Einstellungen → Modelle*, neben dem Standardmodell je Rolle; gilt ab dem nächsten Auftrag |
| CLI mit API-Schlüssel statt Abo | gebaut für Claude Code (`login claude --api-key`), gebucht zum Listenpreis; nicht mit echtem Schlüssel geprüft |
| Abo-Läufe im Verbrauch | gebaut: jede Modellrunde eines CLI als Zeile mit 0 $ |
| Aktivität | gebaut: *Einstellungen → Aktivität* mit „Jetzt“, „Konten heute“ und „Verlauf“ |
| Vom Owner zu tun | Beide Agenten einmal neu starten (`pnpm ugur node up`), damit sie Konto und Modell kennen; auf jedem Rechner `pnpm ugur node coder name claude` |
| Offen | Abnahme auf dev mit zwei echten Tickets nebeneinander; Umgebungsvariablen je Projekt (ADR 0057, „Nicht entschieden“) |

Phase 1 ist bis auf den Beweislauf fertig (Abschnitt 9). Der Beweislauf wird als Szenario-Test in S1 nachgeholt und danach einmal auf dev bestätigt.

**Stand S1 (30.11.2026):**

| Teil | Stand |
| --- | --- |
| Lokale Oberflächen sprechen mit `api-dev` | erledigt: `pnpm dev:portal` und `pnpm dev:office` zeigen dieselben Daten wie dev; `UGUR_API=local` holt den Node-Host mit leerer Datenbank zurück |
| Rechner meldet seine Phasen | erledigt: `source`, `coding`, `verify` als Ereignis `local_implementation` (`phase: progress`) im Gespräch des Schritts. Das Office zeigt sie beim Mitarbeiter, am Ticket, auf der Tafel und im Überblick („Läuft gerade“), mit Rechner und Dauer; `GET /api/deliveries` liefert sie je laufendem Schritt (`progress`) |
| Verlorener Auftrag gibt das Ticket sofort zurück | erledigt: Der Rechner nennt mit jedem Heartbeat seinen Auftrag. Meldet er sich ohne ihn zurück, läuft der Schritt sofort neu. Bleibt er zwei Minuten weg, ebenfalls; ist kein Rechner da, übernimmt der Cloud-Entwickler. Beim zweiten Verlust entscheidet der Owner |
| Beweislauf als Test | erledigt: `tests/scenario-ticket-on-a-machine.test.ts` führt ein Ticket mit simuliertem Rechner und simuliertem GitHub von „bereit“ bis zum Merge, in Sekunden |
| Leerlauf folgt der Uhrzeit | offen, Office-Sitzung |
| Bestätigung auf dev | offen: braucht Docker auf dem Rechner, einen neu gestarteten `node connect` und Autonomie „max“ für `mein-neues-projekt` |

Das Zeitlimit von 40 Minuten bleibt als Fangnetz für Schritte in der Cloud, deren Lauf ohne Meldung endet.

**Stand S2 (30.11.2026):**

| Teil | Stand |
| --- | --- |
| Arbeitsplätze als Daten | erledigt ([ADR 0048](../architecture/decisions/0048-seats-are-machines.md)): Jeder gekoppelte Rechner ist ein Arbeitsplatz, die Cloud ein weiterer. Keine eigene Tabelle; ein Lauf nennt seinen Platz in `runs.seat_id` |
| `GET /api/seats` | erledigt: je Platz Name, Gerät, Fähigkeiten, eigener Entwickler (`occupant`), laufendes Ticket mit Projekt und Phase, die letzten fünf Läufe |
| Ein Ticket je Rechner | erledigt: Ein beschäftigter Rechner wird übersprungen; der nächste freie bekommt das Ticket, sonst die Cloud |
| Beweis als Test | erledigt: `tests/scenario-two-machines.test.ts` lässt zwei Tickets aus zwei Projekten gleichzeitig auf zwei Rechnern laufen, das dritte in der Cloud |
| Platz in der Welt je Rechner | gebaut: ein Schreibtisch je Eintrag aus `/api/seats` mit Schild (Name des Rechners, Projekt des laufenden Tickets, „frei“ oder „offline“) und dem `occupant` als eigener Figur; offline ist der Platz leer. Reine Zuordnung in `ui/office/seats.ts`, Test `tests/office-seats.test.ts`. Die Anzeige online/offline folgt dem nächsten Ereignis oder Neuladen, solange die API den Wechsel nicht meldet |
| Rechner als Auswahl im Inspector | gebaut (`?select=seat:…`): Gerät, Fähigkeiten, Projekt, laufender Auftrag mit Phasen, letzte Läufe, Weg zum Entwickler und zu `/settings/machines`. Ein Klick auf Figur oder Schild führt hin. Wörtliche Ausgabe des Auftrags, Koppeln und Widerrufen bleiben im Portal |
| Bestätigung auf dev mit zweitem Rechner | offen: braucht einen zweiten gekoppelten Rechner |

**Maschine verbinden ohne Nachschlagen (30.11.2026):**

| Teil | Stand |
| --- | --- |
| Seite `Settings · Machines` im Portal (`/settings/machines`) | erledigt: jeder Arbeitsplatz als Karte mit Gerät, Entwickler, laufendem Ticket und letzten Läufen; fehlt einer Maschine etwas (Verbindung, Docker, Claude Code), steht dort der Befehl zum Kopieren |
| Maschine hinzufügen | erledigt: drei Schritte mit kopierbaren Befehlen, ohne Code. Der Befehl öffnet den Browser, der Owner vergleicht den kurzen Code und bestätigt (ADR 0042, Nachtrag „Koppeln per Freigabe im Browser“) |
| Ein Befehl statt drei | erledigt: `pnpm ugur node join` koppelt per Freigabe im Browser und bleibt verbunden; `pnpm ugur node start` verbindet später wieder, ohne die Geräte-ID zu kennen |
| Aufbau | Feature `apps/portal/src/features/machines`: Befehle und Texte in `setup.ts`, Bausteine `CopyBlock`, `SetupSteps`, `AddMachine`, `MachineCard`, `MachinesView`; Texte englisch |
| Alte Stelle | Die Node-Verwaltung unter `/organization/manage` ist entfernt und verweist auf die neue Seite |
| Im Browser gesehen | Desktop und Handybreite mit den Daten von dev. Nicht ausgelöst: „Show the steps“, weil es einen echten Kopplungscode erzeugt |

**Was noch Terminal braucht, und der Weg davon weg (Entscheidung E11):**

1. **Heute:** Auf einer neuen Maschine muss das Repository liegen (`git clone`, `pnpm install`), weil der Agent Teil dieses Repositories ist. Die Passphrase wird im Terminal gewählt und bei jedem Start gefragt.
2. **Erledigt am 30.11.2026, Freigabe im Browser:** `node join` ohne Code. Der Befehl öffnet das Portal, der angemeldete Owner bestätigt, und der Agent holt sich die Kopplung selbst ab (Gerätefreigabe wie bei `gh auth login`). Noch nicht mit echtem Terminal und Browser durchgespielt.
3. **Danach, Agent als eigenes Paket:** ein einzelner Befehl ohne Repository (`npx`-Paket oder eine Datei zum Herunterladen), der Docker prüft, die Freigabe im Browser startet und sich als Dienst einträgt, damit er nach einem Neustart von selbst läuft.
4. **Offen ist die Passphrase:** Ein Dienst, der von selbst startet, kann keine Passphrase abfragen. Dafür müsste der Schlüssel im Schlüsselspeicher des Betriebssystems liegen statt hinter einer Passphrase. Das ändert eine Sicherheitsregel aus ADR 0042 und ist deshalb eine Entscheidung des Owners.

**Live-Protokoll jedes Laufs (30.11.2026, [ADR 0049](../architecture/decisions/0049-live-transcript-of-agent-runs.md)):**

| Teil | Stand |
| --- | --- |
| Cloud-Läufe | gebaut: Text neben Werkzeugaufrufen, `callId` und Cache-Tokens stehen in den Ereignissen; der Live-Text geht an den Hub des Mandanten |
| Coder auf dem Rechner | gebaut: Claude Code mit `stream-json`; der Node schickt gekürzte, geschwärzte Einträge (`job_transcript`) und Live-Text (`job_delta`), die API speichert sie als `coder_step` |
| Ansicht im Office | gebaut: Chat und Protokoll je Gespräch, Tokens und Kosten im Kopf, ältere Schritte nachladen; Einstieg über „Läuft gerade“, Arbeitsplatz und Lieferfortschritt |
| Bestätigung auf dev mit echtem Lauf | offen: braucht einen Cloud-Lauf und einen Lauf auf einem gekoppelten Rechner mit neuem CLI-Stand |

**Einstellungen im Office (01.12.2026, [ADR 0050](../architecture/decisions/0050-office-settings-and-data-view.md)):**

| Teil | Stand |
| --- | --- |
| Menü | gebaut: `/settings` als Menü auf der Bühne des Büros, erreichbar über die Seitenleiste, Strg + Komma, den Serverraum (Menü „Räume“ und Klick auf ein Rack) |
| Aus dem Portal übernommen | gebaut: Modelle und Schlüssel, Standardmodell je Rolle, Verbrauch mit Läufen, Limits (neu: auch je Projekt), Projekte mit GitHub, Sprints und Wissen, Mitarbeiter und Rollen, Autonomie, Rechner mit Freigabe im Browser |
| Datenbank | gebaut: `GET /api/data`, Umgebung, Zeilen je Tabelle, Zeilen ansehen; nur lesend, Geheimnisse verdeckt |
| Tafel | am Desktop Glasfläche, die Welt läuft darunter weiter. Auf dem Handy sind die Menüs deckende Schubladen von unten (seit 05.12.2026): unter Tafel, Chats, Projekten und Einstellungen steht die Welt still, die Simulation läuft weiter; Eingabe und Knöpfe kommen erst zurück, wenn die Schublade ganz weg ist, die Knöpfe von rechts, die Eingabe von unten |
| Bleibt im Portal | Team und Einladungen, Anfragen der Website, Portfolio (Neon) |
| Offen | Abnahme durch den Owner; danach Entscheidung, ob die Portal-Seiten entfallen. Schreibende Aktionen sind nicht gegen dev ausgelöst, nur getestet |

**Entwickler ansprechen und verfolgen (01.12.2026, [ADR 0051](../architecture/decisions/0051-every-developer-is-a-person-and-agents-know-the-team.md)):**

| Teil | Stand |
| --- | --- |
| Alle Entwickler im Eingabefeld, je Platz ein eigenes Gespräch | gebaut; seit ADR 0055 antwortet der Rechner selbst, die Cloud nur mit Begründung |
| „Was machst du gerade?“ | gebaut: `team_status` für jeden Agenten in Gesprächen |
| Wartet statt arbeitet | gebaut: Schritt mit offener Freigabe ist `waiting_approval`; ein schon offener Pull Request braucht keine Freigabe mehr. Seit 03.12.2026 nur, solange die Freigabe offen ist: entschieden, zurückgezogen oder abgelaufen (Uhr der Wartung) geht der Schritt zurück auf `running`; vorher zeigte der Cloud-Platz nach der Freigabe ein Warten ohne Freigabe. Nach einer Freigabe für lokale Arbeit schließt die Plattform den Schritt selbst ab (Nachweis, Pull Request, weiter zur QA); der Cloud-Entwickler wird dafür nicht mehr geweckt, nur ein Nein geht an ihn |
| Live-Text | gebaut: Sprechblase schreibt mit, Stream der Auswahl über dem Eingabefeld, beides unter „Ansicht“ einstellbar |
| Verlauf | gebaut: alle Läufe mit Schritten und Tokens, für alle, je Agent und je Platz |
| Gespräch direkt mit Claude Code auf dem Rechner, Ticket fest an einen Rechner | gebaut ([ADR 0055](../architecture/decisions/0055-conversations-on-machines-and-placement.md)), Abnahme auf dev offen |

**Sprechblasen als Chat der Welt, „An die Arbeit schicken“ (02.12.2026):**

| Teil | Stand |
| --- | --- |
| Sprechblasen als Stapel | gebaut: Breite, einheitliche Zeilen mit Gesicht, höchstens vier Zeilen Text; ein langer Text wird an Sätzen in mehrere Blasen geteilt (bis 6, mit „Lange Texte ganz zeigen“ bis 14). Der Text schreibt sich Buchstabe für Buchstabe in die Blase, die von Anfang an ihre volle Größe hat; die nächste Blase kommt erst, wenn die vorige geschrieben und gelesen ist. Jede neue schiebt die älteren eine Reihe nach oben, ohne Neues rücken sie im Takt selbst hoch, bis an den oberen Fensterrand. Doppelklick auf eine Blase öffnet den Verlauf im Inspector (`ui/bubbles/bubbles.ts`) |
| Live-Text in Blasen | gebaut: Was ein Agent gerade schreibt, wird Satz für Satz gesagt, sobald ein Satz zu Ende ist, und füllt die jüngste Blase auf, solange er hineinpasst. Wird der Text danach gespeichert (`model_result`, `message`), wird nichts erneut erzählt; nur was live fehlte, kommt dazu (`ui/bubbles/voice.ts`). Vorher verschwand der Text beim Speichern und lief ein zweites Mal ab |
| Text fließt im Gespräch | gebaut: Die API schickt Live-Text einmal pro Sekunde (`DELTA_FLUSH_MS`); Chat, Protokoll und Stream schreiben jeden Schub gleichmäßig aus (`ui/typing/`). Die geschriebene Zeile behält ihren Platz, wenn das Ereignis sie speichert, und die gespeicherte Nachricht schreibt dort weiter, wo die Live-Zeile stand: nichts steht doppelt da, nichts ist kurz weg. Die Liste bleibt am Ende, solange man nicht nach oben gescrollt hat |
| Wer an wen | gebaut: Eine Übergabe im Ablauf (`agent_handoff`) steht über dem, der übergibt, mit Pfeil zum Empfänger. Rückfragen (`ask_owner`) erscheinen als Blasen „an dich“ mit dem Wortlaut der Frage |
| An die Arbeit schicken | gebaut, nur Oberfläche: Ein Vorhaben, dessen Auftrag das Office schreibt (Projekt ansehen, Rückfragen stellen, nächsten Schritt planen), mit optionalem Hinweis; für ein Projekt, mehrere oder alle. Je Projekt eine Planung; Projekte, in denen schon geplant wird, bleiben außen vor. Einstieg: Rechtsklick auf eine Figur, Projektkarte, „Vorhaben“ (`ui/work/`) |
| Rückfragen wie im Chat beantworten | gebaut: Über dem Eingabefeld steht die älteste offene Rückfrage, eine zur Zeit. Was der Owner tippt, ist die Antwort; „Vorschlag übernehmen“ beantwortet sie mit einem Klick. Nach der letzten Antwort plant das Team weiter |
| Bewusst nicht | Kein neuer Ablauf und keine neue Route: Es ist die bestehende Planung (Chef, dann Planer). Wen man anklickt, ändert nicht, wer plant. Das selbstständige Vorschlagen des nächsten Vorhabens bleibt Z5 (ADR 0059) |
| Offen | Abnahme auf dev mit einem echten Lauf (das Einschreiben im Gespräch ist nur über Tests und das Welt-Labor geprüft); die Antwort des Owners erscheint nicht als eigene Blase; Rückfragen sind bei offenem Inspector nur unter „Vorhaben“ zu sehen; breite Blasen werden am Bildrand abgeschnitten |

**Projektübergreifend arbeiten (01.12.2026, Teil von S3 in der Oberfläche):**

| Teil | Stand |
| --- | --- |
| Projektwand | gebaut: im Entwicklungsraum, ein Feld je Repository mit Farbe, offenen und laufenden Tickets; Klick, Kopfleiste, Seitenleiste und Menü „Räume“ öffnen dasselbe Glasmenü |
| Repositories verwalten | gebaut: Stand je Projekt, Wechsel in das Projekt, Tafel, Aufgabe, Gespräch, Autonomie; unter „Verbinden“ GitHub-Konto, Repository verbinden und entfernen |
| Filter | gebaut: Bereich gilt für Büro, Tafel und Chats, wählbar auch am Eingabefeld; Projektreihe auf der Tafel |
| Projektfarbe | gebaut: an der Figur (Projekt des Tickets), auf Karten und in Menüs; wer in einem anderen Projekt arbeitet, ist im gewählten Bereich blasser beschriftet und im Team-Menü getrennt |
| Menüs als eine Einheit | gebaut: Tafel, Projekte, Chats und Einstellungen liegen im selben Rahmen mittig links vom Inspector, mit Bewegung beim Öffnen, Schließen und Wechseln; die Welt läuft weiter; Chats ohne Seitenwechsel |
| Offen | Abnahme durch den Owner; Projekt eines freien Gesprächs an der Figur (die API meldet es nicht); weitere Anbieter neben GitHub. Vorrang je Projekt ist gebaut (ADR 0055) |

**Berechtigungen, arbeitsbereite Plätze, Sprints nebeneinander (01.12.2026, [ADR 0054](../architecture/decisions/0054-permissions-per-employee-and-ready-seats.md)):**

Anlass war die Rückmeldung des Owners vom 01.12.2026: Berechtigungen je Mitarbeiter nicht einsehbar, falscher Entwickler antwortet, zwei Rechner mit denselben Werten, unklare Einstellungen, Sprints ohne Zusammenhang.

| Teil | Stand |
| --- | --- |
| Der gewählte Entwickler antwortet | gebaut: Ereignisse und Live-Text nennen den Arbeitsplatz ihres Gesprächs; das Office rät nicht mehr. Ein Entwickler bleibt für Gespräch, Berechtigungen und Einstellungen an seinem Platz |
| „Zwei Rechner, dieselben Werte“ | geklärt: Auf dem PC des Owners liefen zwei Agenten mit zwei Identitäten (`node connect d6fd9abe…` und ein zweites `node join`). Die Werte waren zweimal richtig; der zweite Computer hat keinen eigenen Platz. Das Koppeln lehnt das jetzt ab, und ein doppelt gekoppelter Computer wird als solcher gezeigt |
| Arbeitsbereit statt online | gebaut: je Platz Zustand und Gründe (Docker, Coding-CLI, Kontingent, Lebenszeichen) nach den Bedingungen des Verteilers; Gerätename, Speicher wie das System ihn nennt, Alter des letzten Lebenszeichens |
| Berechtigungen je Mitarbeiter | gebaut: Grenze je Mitarbeiter unter der Stufe des Projekts, für alle Projekte oder eines; Reiter „Berechtigungen“ beim Mitarbeiter und am Arbeitsplatz, im Rechtsklick-Menü, und unter *Einstellungen → Berechtigungen* |
| Versteckte Regeln sichtbar | gebaut: „Umsetzung auf deinen Rechnern“ und „Merge ab Maximal“ stehen im Katalog und in der Oberfläche. Die Rechner arbeiten seit E12 ab „Ausgewogen“; ein Projekt auf „Manuell“ zeigt, dass seine Tickets in der Cloud laufen |
| Einstellungen | gebaut: Arbeit (Projekte, Team, Berechtigungen), Ressourcen (Modelle, Rechner, Verbrauch), Office (Daten, Darstellung); ein Menü für Fenster, Übersicht und Seitenleiste |
| Sprints | gebaut: mehrere Tickets eines Sprints nebeneinander, soweit die Limits es erlauben (Vorgabe weiter eines je Projekt); ein fertiger Sprint schließt und startet den nächsten des freigegebenen Plans; „Starten“ beginnt die Arbeit |
| Vom Owner zu tun | Den zweiten Agenten auf dem PC beenden und den doppelten Arbeitsplatz im Office entfernen; auf dem anderen Computer `pnpm ugur node join` ausführen; laufende Agenten einmal neu starten, damit sie ihren Namen melden |
| E12 und E13 | entschieden und gebaut am 01.12.2026 (ADR 0054, Nachtrag 2): Rechner ab „Ausgewogen“, Abhängigkeit erst nach dem Merge erfüllt |
| Offen | Abnahme auf dev, auch ein echtes Ticket auf einem Rechner bei „Ausgewogen“ |

**Plan ansehen, überarbeiten lassen, freigeben; Sprints mit Ziel (01.12.2026, [ADR 0054, Nachtrag 1](../architecture/decisions/0054-permissions-per-employee-and-ready-seats.md#nachtrag-1-01122026-plan-überarbeiten-sprints-mit-prüfbarem-ziel)):**

| Teil | Stand |
| --- | --- |
| Änderungen verlangen | gebaut: Wartet der Plan auf die Freigabe, schickt der Owner ihn mit seinen Wünschen zurück (`POST /api/initiatives/:id/revise`), so oft er will. „Planung“ läuft erneut mit seinen Worten und dem vorigen Plan |
| Keine doppelten Tickets | gebaut: Jeder neue Durchgang von „Planung“ verwirft zuerst, was der Planer angelegt und niemand angefasst hat (Tickets, leere Epics, leere geplante Sprints). Das gilt auch nach Rückfragen und nach einem Zeitlimit. Was der Owner selbst angelegt oder gestartet hat, bleibt. Die Tickets entstehen weiter vor der Freigabe, als Entwurf im Backlog; warum nicht als eigener Entwurf, steht in der ADR |
| Sprints mit Sinn | gebaut: `sprint_propose` verlangt ein Ziel in einem Satz, nimmt nur Tickets des eigenen Vorhabens, die in keinem Sprint liegen, und lehnt eine Abhängigkeit in einen späteren Sprint ab. Sprints laufen in der Reihenfolge der Vorschläge. Der Planer schneidet nach: prüfbares Ergebnis je Sprint, Abhängigkeiten früher, Paralleles in denselben Sprint |
| Prompt und Werkzeug passen zusammen | gebaut: Der Planer klassifiziert Tickets nicht mehr; das leitet die Plattform ab |
| Planansicht | gebaut: beim Vorhaben je Sprint Ziel, Tickets, Abnahmekriterien, Abhängigkeiten mit Sprint, wie viele Tickets nebeneinander starten können, Tickets ohne Sprint, bisherige Änderungswünsche; „Änderungen verlangen“ neben „Planung freigeben“ (`GET /api/initiatives/:id/plan`) |
| Gespräch zum Vorhaben | gebaut: „Mit dem Planer sprechen“ öffnet ein Gespräch, das am Vorhaben hängt. Der Planer kennt dort Wunsch, Stand und Plan, legt selbst keine Tickets an und schickt Änderungswünsche mit `plan_revise` in die Planung |
| Beweis als Test | `tests/planning-workflow.test.ts` (Überarbeitung ohne Doppel, Prüfungen von `sprint_propose`, Gespräch), `tests/office-plan.test.tsx` (Ansicht); grün auf SQLite und Postgres |
| Offen | Abnahme durch den Owner auf dev mit einem echten Lauf des Planers; im Browser ist die Ansicht noch nicht gesehen. „Abbrechen“ lässt den Entwurf im Backlog stehen. `sprint_propose` prüft nicht, ob ein Sprint in die Plätze passt. Das Gespräch öffnet sich im Menü „Chats“, nicht neben dem Plan |

**Lokal arbeiten wie am eigenen Rechner (01.12.2026, [ADR 0055](../architecture/decisions/0055-conversations-on-machines-and-placement.md)):**

| Teil | Stand |
| --- | --- |
| Auftrag `ask` neben `implement` | gebaut: Das Coding-CLI liest im Container den Stand des Projekts, bekommt Verlauf und neue Nachricht und antwortet mit Text. Geänderte Dateien werden auf dem Rechner verworfen, die Antwort nennt nur ihre Zahl. Protokoll und Live-Text über `job_transcript` und `job_delta` |
| Weg in der Laufzeit | gebaut: Gespräch mit Platz und Projekt geht an den Rechner, wenn er arbeitsbereit und frei ist. Sonst antwortet die Cloud und beginnt mit „Aus der Cloud beantwortet: …“ und dem Grund (offline, kein Docker, beschäftigt, kein Projekt, nur Cloud, älterer Agent). Der Satz kommt von der Plattform, nicht vom Modell |
| Verbrauch | gebaut: Der Lauf steht mit `seat_id` und Tokens, ohne Dollarbetrag. Übernimmt die Cloud die Runde, ist es ein Lauf der Cloud |
| Ein Auftrag je Rechner | bleibt: Wer umsetzt, beantwortet nichts; wer antwortet, bekommt kein Ticket. `GET /api/seats` zeigt den Rechner so lange als arbeitend (`answering`), das Schild am Platz sagt „im Gespräch“ |
| Ältere Agenten | Ein Rechner meldet, welche Aufträge er kennt (`capabilities.jobs`). Ohne diese Angabe setzt er weiter Tickets um; für Gespräche muss sein Agent einmal neu gestartet werden, und die Antwort aus der Cloud sagt das |
| Aus dem Gespräch wird Arbeit an diesem Platz | gebaut: „Bau das“ wird ein Ticket im Backlog mit `tasks.seat_id`; nur dieser Rechner setzt es um, und ist er nicht frei, wartet das Ticket auf ihn. Starten bleibt beim Owner. `PATCH /api/tasks/:id` mit `seatId: null` löst es |
| Vorrang je Projekt | gebaut: `local-first` (Vorgabe), `local-only`, `cloud-only`, auf der Projektseite unter „Umsetzung“ zusammen mit dem Coding-CLI des Projekts. Bei `local-first` nennt der Schritt den Grund, wenn die Cloud umsetzt. Bei `local-only` wartet das Ticket und sagt, worauf; es startet, sobald ein Rechner frei wird oder sich arbeitsbereit meldet |
| Beweis als Test | erledigt: `tests/scenario-conversation-on-a-machine.test.ts` mit simuliertem Rechner, simuliertem GitHub und der echten Laufzeit |
| Offen | Abnahme auf dev mit einem neu gestarteten Agenten; Platz eines Tickets an der Karte im Office; Wartezeit vor dem Rückfall bei `local-first`; Gespräch stoppen bricht den Lauf auf dem Rechner nicht ab; jede Frage lädt den Quellstand neu |

**Nächste Schritte daraus, in dieser Reihenfolge:**

1. **Planung auf dev abnehmen.** Ein Vorhaben planen lassen, den Plan lesen, einmal zurückschicken, einmal im Gespräch ändern lassen, freigeben. Danach entscheiden: verwirft „abbrechen“ den Entwurf, und sollen Entwürfe auf der Tafel gekennzeichnet sein?
2. **Lokal arbeiten wie am eigenen Rechner auf dev abnehmen.** Gebaut am 01.12.2026 (ADR 0055, Tabelle oben): Das Gespräch mit dem Entwickler eines Rechners führt das dort angemeldete Coding-CLI, im Checkout des Projekts; ein Wunsch aus diesem Gespräch wird ein Ticket für genau diesen Platz; der Vorrang je Projekt ersetzt den stillen Rückfall auf die Cloud. Zur Abnahme den Agenten auf dem Rechner neu starten, den Entwickler des Rechners in einem Projekt etwas fragen, „bau das“ sagen und das Ticket starten.
3. **Sprint passt in die Plätze.** Die Planung kennt die Limits und die arbeitsbereiten Plätze und schneidet danach, wie viel nebeneinander läuft.

**Bewusst noch nicht:** eigene Einstellungen je Platz (Modell, Budget) und eine feste Zahl von Cloud-Plätzen. Rolle und Mitarbeiter sind in der Tabelle `agents` weiter eins; ADR 0048 nennt, wann sich das ändert.

## 1. Die Idee in drei Sätzen

Ugur ist ein einzelner Entwickler ohne Firma. Das Office ist sein persönlicher Arbeitsraum: Er beschreibt einen Wunsch für eines seiner Repositories, und ein kleines Team aus Agenten plant, baut, prüft und merged ihn, in der Cloud oder auf seinen eigenen Rechnern. Alles, was dabei passiert und verbraucht wird, ist im Office als spielbare 3D-Welt sichtbar und einstellbar.

Daraus folgt die Einordnung der drei Oberflächen:

| App | Rolle | Sprache |
| --- | --- | --- |
| `apps/site` | Portfolio eines Entwicklers. Tritt nicht als Unternehmen auf. | EN/DE wie heute |
| `apps/office` | Der tägliche Ort: Welt, Chat, Board, Freigaben, Verbrauch. **Bedienen.** | Englisch |
| `apps/portal` | Einstellungen und Verwaltung: Repositories, Modelle, Agenten, Rechner, Zugänge. **Konfigurieren.** | Englisch |

Der Begriff „KI-Entwicklungsfirma“ entfällt. Der Bereich über allen Projekten heißt im Office künftig „Studio“ statt „Firma“.

## 2. Wo wir wirklich stehen

### Läuft und ist im Repository

| Bereich | Stand |
| --- | --- |
| Agenten-API | Kern hinter Ports, Cloudflare Worker mit D1; Gesprächszustand in D1 (R6a), Durable Object führt nur aus |
| Abläufe | SQL-Engine (`workflow_runs`, `workflow_steps`). Planung: Chef → Planer. Ticket: Entwickler → QA. Nacharbeit höchstens zweimal |
| Policy | Vier Autonomiestufen je Projekt, Entscheidung je Werkzeugaufruf mit Protokoll |
| GitHub | Eine GitHub App per Manifest (ADR 0046): lesen, Branch, Commit, PR, Issues, CI-Status |
| Merge ohne Owner | Bei Stufe „max“ nach QA mit grünem Lauf auf dem Head-Commit (L2), nie im Repository der Plattform |
| Lokale Rechner | Koppeln, Presence, `code_verify` im Container (L1), Claude Code als Entwickler über das Abo (L3) |
| Verbrauch | `runs`, `model_calls`, `tool_calls`; Trace je Lauf; Cloudflare-Tageswerte (Worker, Durable Objects, D1, KV) |
| Office | Eigene App auf Workers, 3D-Raum, Live-Kanal, Board, Vorhaben, Freigaben-Eingang, Autonomie-Widget |

### Befunde aus der Prüfung

**A. Der ganze Weg ist noch nicht bewiesen.** L0 bis L3 sind einzeln erledigt, aber kein Vorhaben ist ohne Eingriff bis zum Merge durchgelaufen (L4), und kein zweites Projekt lief parallel (D5).

**B. Zuverlässigkeit: Stellen, an denen ein Lauf hängen bleibt.**

| Befund | Ort | Folge |
| --- | --- | --- |
| Kein Zeitlimit für Ablaufschritte | `workflow/engine.ts` | Ein Schritt bleibt für immer auf `running` |
| Verbindung zum Rechner bricht mitten im Auftrag ab: Ergebnis verloren | `nodes/implement.ts`, `NodeSession` | Schritt hängt, niemand merkt es |
| Rechner belegt: Auftrag wird abgelehnt und zählt als Fehler | `nodes/implement.ts` | Ticket wartet auf den Owner statt in einer Schlange |
| Keine Aufträge mit Lease auf Cloudflare | `scheduled_jobs` nutzt nur der Node-Host | Keine Wiederaufnahme, kein Cron |
| `agents.active` wird nicht geprüft | `thread-runtime.ts`, `startDelivery` | Ein pausierter Agent arbeitet weiter |
| Keine globale Grenze für Parallelität | gesucht, nicht gefunden | Von Hand gestartete Tickets laufen unbegrenzt nebeneinander |
| Budget nur je Agent und Tag | `thread-runtime.ts:321` | Kein Stopp je Projekt, Ticket oder gesamt |

**C. Das Agentenmodell lässt sich nicht skalieren.** In der Tabelle `agents` ist die ID zugleich der Schlüssel der Rolle im Code, und die Tabelle hat keine Mandantenspalte. Zwei Entwickler sind damit nicht möglich. Keine Route und keine Oberfläche legt einen ausführbaren Agenten an.

**D. Rollen ohne Arbeit.** Tech Lead, DevOps und Scrum Master stehen in keinem Ablauf. Sie haben Plätze im Büro, laufen herum und tun nichts.

**E. Code ohne Aufrufer.** (Stand vor Phase 0; Wissensgraph, Episoden und Context Assembler sind seit dem 30.11.2026 nicht mehr in der Arbeitskopie, siehe Phase 0.)
- `knowledge/context-assembler.ts` (`assembleAgentContext`) wird nirgends aufgerufen.
- `recordEpisode` wird nirgends aufgerufen; `episode_search` findet deshalb nie etwas.
- Der Graph-Import existiert nur als Route, die nichts aufruft.
- Aus der Ticket-Klassifizierung (ADR 0043) werden `execution_mode`, `review_level` und das Kostenlimit gespeichert, aber nie benutzt.

**F. Arbeitskopie.** (Erledigt in Phase 0.) 63 Dateien sind nicht committet, darunter die Migrationen `0028`, `0030` und `0031`. Die Migrationen `0032` bis `0034` sind dagegen committet. Die ADRs 0043 und 0044 stehen auf „accepted“, ihr Code liegt aber nur lokal. Solange das so ist, beschreibt die Dokumentation einen Stand, den `dev` nicht hat.

**G. Oberfläche.**
- **Sprache:** Office rund 97 % deutsch, Portal rund 75 % deutsch und 25 % englisch, API-Texte, Prompts und Werkzeugbeschreibungen vollständig deutsch. Es gibt keinen Mechanismus, der das ordnet.
- **Doppelt:** Board (Portal `/work` und Office), Wissensgraph (Portal `/knowledge` und Office-Dialog), Verbrauch (Portal `/usage` und Office-Überblick).
- **Dialoge:** Chat, Agentenblatt, Board, Vorhaben und Wissensgraph öffnen sich als Dialog oder Sheet über der 3D-Ansicht und verdecken sie.
- **Welt:** seit 30.11.2026 sieben Räume als Wabe mit Simulation (ADR 0047). Rechner erscheinen im Office gar nicht, nur im Portal unter `/organization/manage`.
- **Veraltete Texte:** Portal und API sagen noch, ein Rechner könne keine Aufgaben ausführen.

**H. Verbrauch.** Es fehlen Workers-AI-Neurons, Vectorize, R2, GitHub-Rate-Limit, Vercel, Neon und die Laufzeit der Abo-Läufe auf den Rechnern. Die Cloudflare-Werte gibt es nur für heute, ohne Verlauf.

### Abstand zum Ziel

| Ziel | Abstand | Was fehlt |
| --- | --- | --- |
| Wunsch → Merge ohne Eingriff | nah | Beweislauf L4, Befunde B |
| Mehrere Projekte gleichzeitig | mittel | Befund C, Verteiler, Grenzen |
| Hybrid lokal und Cloud | nah | Schlange statt Ablehnung, Codex, Rechner im Office |
| Alles im Office sichtbar | mittel | Inspector, Rechner, Zonen |
| Konfigurierbar (Agenten anlegen) | weit | Befund C, Oberfläche dafür |
| Verbrauch aller Anbieter | mittel | Befund H, Budgets |
| Englisch, klare Routen | mittel | reine Fleißarbeit, kein Risiko |
| Welt, die Spaß macht | weit | Zonen, Figuren, Verhalten |

## 3. Schichten: was bleibt, was ruht, was geht

Der Stapel ist breiter geworden, als ein Einzelner ihn braucht. Regel: Was dem Weg „Wunsch → Merge, sichtbar im Office“ nicht dient, ruht.

| Schicht | Entscheidung | Grund |
| --- | --- | --- |
| Agenten-API auf Cloudflare mit D1 | **bleibt, Hauptweg** | läuft, günstig, Ports halten den Wechsel offen |
| Policy-Engine, SQL-Ablauf-Engine, Verbrauchsprotokoll | **bleibt** | Kern des Produkts |
| Lokale Rechner (ADR 0042) | **bleibt, wird ausgebaut** | größter Hebel für Kosten: Das Abo arbeitet |
| Node-Host, Postgres-Dialekt, Docker Compose (R1–R4) | **eingefroren** | funktioniert als Versicherung; keine neue Funktion wird dafür doppelt gebaut. `pnpm test:pg` bleibt als Wächter |
| Cloud-Host auf Northflank/Railway (R5), Failover (R6), Tunnel | **ruht** | löst kein heutiges Problem |
| Cloudflare-Workstation im Container (ADR 0036) | **ruht** | die Rechner übernehmen Bauen und Testen; erst mit Workers Paid wieder prüfen |
| Mandanten für Fremde (ADR 0032, Stufe 3 und 4) | **ruht** | es gibt einen Nutzer. `tenant_id` und der SQL-Wächter bleiben |
| Open Source (P6), Projektvorlagen, DevOps-Provisionierung (6b) | **ruht** | erst wenn der eigene Betrieb trägt |
| GitHub Projects V2 mit eigener OAuth App | **entfernt** (30.11.2026) | ADR 0046 ersetzt den Zugang; Issues reichen als Spiegel |
| Portfolio-Produkte im Portal (`/portfolio`) | **ruht** | Gruppierung ohne Nutzer; die Site liest ihre Inhalte aus Git |
| Der erste Wissensgraph (ADR 0044), episodisches Gedächtnis, Context Assembler | **entfernt** (30.11.2026) | ohne Daten und Aufrufer; siehe Phase 0. Der heutige Wissensgraph ist ein anderer: aus Bestandsdaten je Anfrage gebaut (ADR 0056, G1) und läuft |
| Graphify im Portal-Agenten | **ruht** | lokaler Pilot genügt |
| Rollen Tech Lead, Scrum Master, DevOps | **aus dem Büro nehmen** | bleiben als Rollenprofil im Katalog, bekommen keinen Platz, bis ein Ablauf sie braucht |
| Schritt „Bericht“ durch ein Modell | **bleibt weg** | der Bericht entsteht aus Ereignissen |

## 4. Bausteine nach dem Muster von Mastra

Mastra (Stand der Doku-Übersicht vom 30.11.2026) gliedert in Agents, Tools, Workflows, Harness, Memory, Processors, Evals, Observability, Sandboxes, Skills und Model Router. Die Entscheidung aus dem Firmenplan bleibt: **Begriffe und Gliederung übernehmen, die eigene Laufzeit behalten.** Policy, Datenrichtlinie, Rechner und Verbrauch sind gebaut und getestet; ein Wechsel der Laufzeit brächte heute nur Umbau.

| Baustein | Bei uns | Zustand | Lücke |
| --- | --- | --- | --- |
| Agent | Rolle in `agents/registry.ts`, Einstellungen in `agent_settings` | läuft | Rolle und Mitarbeiter sind dasselbe (Befund C) |
| Tool | `defineTool` in `core/tool.ts` (Zod-Schema, Prüfung, Typen; ADR 0056, A1), `tools/*`, gefiltert je Rolle | läuft | `sandbox_run` und `memory_save` gehören keiner Rolle |
| Workflow | `workflow/*` mit `WorkflowPort` | läuft | kein Zeitlimit, keine parallelen Schritte |
| Harness (Dauer, Zeitpläne, Signale) | Alarme der Durable Objects, `scheduled_jobs` nur im Node-Host | teilweise | Aufträge mit Lease und ein Cron auf Cloudflare |
| Memory | Arbeitsgedächtnis, Thread-Zusammenfassung, Wissensindex, Wissensgraph aus Bestandsdaten (ADR 0056, G1) | läuft | episodisch fehlt |
| Processors und Guardrails | Policy-Engine, Schwärzung der Ausgaben, Datenrichtlinie | läuft | nichts |
| Evals und Scorer | Ergebnis je Ticket wird gespeichert | Ansatz | keine Auswertung, kein Vergleich je Modell |
| Observability | Verbrauchsprotokoll mit Trace | läuft | Infrastruktur nur für heute |
| Sandbox | Container auf dem Rechner | läuft | Cloud-Variante ruht |
| Skills | `.claude/skills` für Menschen und CLI | fehlt in der API | Skills je Rolle laden, später |
| Model Router | `models/router.ts`, 15 Anbieter (mit NVIDIA, Cerebras), Stufen T0–T4, Modi Fest, Auto und Auto-Free mit gelernter Zuverlässigkeit und Qualität je Modell aus den Urteilen der QA ([ADR 0066](../architecture/decisions/0066-automatic-and-free-model-routing.md)) | läuft | lokale Modelle der Rechner sind nicht angebunden |

Für den Code heißt das: `apps/api/src` bekommt dieselben fünf Einstiege wie ein Mastra-Projekt, nämlich `agents/`, `tools/`, `workflows/`, `triggers/` und `seats/`. Jede Definition ist ein Objekt mit Schema, und jede ist im Office anzeigbar. Mehr Umbau ist nicht nötig.

## 5. Wer wann arbeitet

### Rollen

| Rolle | Arbeitet in | Anzahl | Modell |
| --- | --- | --- | --- |
| **Chef** | Chat mit dem Owner; Planung, Schritt „Eingang“ (Rückfragen) | 1 | Cloud, günstig bis mittel |
| **Planer** | Planung, Schritt „Plan“: Anforderungen, Tickets mit Kriterien, Abhängigkeiten, Sprint, Klassifizierung je Ticket | 1 | Cloud, stark; läuft selten |
| **Entwickler** | Ticket, Schritt „Umsetzung“: Branch, Änderungen, Tests, PR | **1 je Arbeitsplatz** | lokal: Claude Code oder Codex über das Abo; Cloud: API-Modell |
| **Reviewer** | Ticket, Schritt „QA“: Diff und Laufnachweis gegen die Kriterien | 1 | Cloud, mittel; anderes Modell als der Entwickler |
| **Plattform** (kein Agent) | Commit, PR, Merge, Issues, Verteilung, Zeitlimits, Bericht | — | kein Modell |

### Vom Wunsch zum Merge

| Nr. | Schritt | Wer | Modellaufrufe | Wartet auf den Owner |
| --- | --- | --- | --- | --- |
| 1 | Wunsch im Office beschreiben | Owner | 0 | — |
| 2 | Rückfragen | Chef | wenige | nur wenn Fragen offen sind |
| 3 | Plan, Tickets, Sprints | Planer | ein Lauf, je Änderungswunsch ein weiterer | Freigabe des Plans oder Änderungswünsche, außer bei „max“ |
| 4 | Issues in GitHub anlegen | Plattform | 0 | — |
| 5 | Ticket einem freien Arbeitsplatz zuteilen | Plattform (Verteiler) | 0 | — |
| 6 | Umsetzung mit Tests | Entwickler | lokal über das Abo, sonst Cloud | nur bei harten Regeln |
| 7 | Commit und PR | Plattform | 0 | je nach Autonomiestufe |
| 8 | QA | Reviewer | ein kurzer Lauf | — |
| 9 | Merge, Issue schließen, nächstes Ticket | Plattform | 0 | unter „max“ ja |
| 10 | Bericht des Vorhabens | Plattform, aus Ereignissen | 0 | — |

## 6. Skalierung: Mitarbeiter, Arbeitsplätze, Verteiler

**Grundsatz:** Denkende Rollen werden nicht vervielfacht, ausführende schon. Chef, Planer und Reviewer halten keinen eigenen Zustand zwischen zwei Läufen; eine Identität bedient beliebig viele Gespräche. Der Engpass ist immer die Umsetzung, und die hängt an einem Ort, an dem Code läuft.

**Drei Begriffe statt einem:**

| Begriff | Was | Wo |
| --- | --- | --- |
| **Rolle** | Prompt, Werkzeuge, Grenzen; versioniert | Code (`agents/`) |
| **Mitarbeiter** | Eine Figur im Office: Name, Rolle, Zone, Modell, Budget, aktiv | Datenbank, je Mandant, eigene ID |
| **Arbeitsplatz** (Seat) | Ein Ort, an dem genau ein Ticket zur Zeit umgesetzt wird | Datenbank; lokal je gekoppeltem Rechner, in der Cloud je eingestelltem Platz |

**Regeln:**
1. Jeder gekoppelte Rechner erzeugt einen Arbeitsplatz und dazu einen Entwickler als Mitarbeiter. Beide erscheinen im Office. Wird der Rechner widerrufen, verschwindet der Platz; der Verlauf bleibt.
2. Die Cloud hat eine einstellbare Zahl von Plätzen, zu Beginn einen.
3. Ein Entwickler arbeitet an einem Ticket zur Zeit. Mehr Durchsatz heißt mehr Plätze, nicht mehr Prozesse je Agent. So bleibt jedes Ticket einer Figur und einem Platz zugeordnet.
4. Je Projekt ist zu Beginn ein Ticket in Umsetzung. Das vermeidet Konflikte zwischen Branches. Der Wert ist je Projekt einstellbar, sobald Tickets ohne Abhängigkeit sicher erkannt werden.
5. Über Projekte hinweg laufen so viele Tickets gleichzeitig, wie Plätze frei sind, begrenzt durch eine globale Obergrenze und die Budgets.

**Verteiler:** Ein Ticket auf „bereit“ kommt in eine Schlange. Die Plattform teilt es zu, ohne Modell:

1. Passt die Datenrichtlinie des Projekts zum Platz?
2. Erfüllt der Platz die Anforderungen des Tickets (Container, Coding-CLI, Betriebssystem)?
3. Vorrang nach Priorität des Tickets, dann nach Einstellung des Projekts: `local-first` (Standard), `local-only`, `cloud-only`. Gebaut mit ADR 0055; `cloud-first` entfällt. Ein Ticket kann zusätzlich einem Rechner gehören (`tasks.seat_id`).
4. Ist kein lokaler Platz frei, wartet das Ticket eine einstellbare Zeit und geht danach in die Cloud, sofern das Projekt es erlaubt. Stand: Bei `local-first` geht es sofort in die Cloud und nennt den Grund, bei `local-only` wartet es ohne Frist (`workflow_waits`).

Jeder Auftrag hat eine Lease. Läuft sie ab, kommt das Ticket zurück in die Schlange und der Wechsel steht im Verlauf.

**Beispiel:** Desktop und Laptop gekoppelt, ein Cloud-Platz. Das ergibt drei Entwickler im Office und bis zu drei Tickets gleichzeitig, verteilt über drei Projekte. Chef, Planer und Reviewer gibt es je einmal.

## 7. Office: Aufbau der Oberfläche

### Die Welt füllt die Fläche, alles andere liegt darüber (Stand 30.11.2026)

Wie in einem Spiel: Die Welt ist immer da, wird nie ausgehängt und nie neu aufgebaut. Bedient wird sie über Ebenen darüber. Auf Wunsch des Owners ersetzt das die drei Spalten.

| Ebene | Inhalt |
| --- | --- |
| Seitenleiste links | Bereichswahl (Studio oder Projekt), Büro, Tafel, Chats, Portal, Einstellungen. Einklappbar auf Symbole (Strg B), auf dem Handy ein Blatt. Derselbe Rahmen für Büro und Chats |
| Kopfleiste, schwebend | Bereich, **Team** als Menü mit Porträts (Auswahl sieht der Person ins Gesicht und folgt ihr; Untermenü und Rechtsklick auf die Figur bieten dieselben Aktionen), **Ansicht** (3D oder Karte, Kamera, Beschriftung, Bildschärfe), Verbindung, „wartet auf dich“, Tafel, Inspector |
| Unten links | **Räume** als Menü mit Untermenüs (hinfliegen, wer dort ist, Funktion des Raums wie Tafel, Verbrauch oder Freigaben) und die Kamera |
| **Inspector** rechts | Liegt über der Welt, in der Breite ziehbar, ganz einklappbar; eingeklappt bleibt die Auswahl als kleine Karte. Unter 1024 px ein Blatt von unten. Die Kamera mittet auf den freien Teil des Bildes |
| **Tafel** | Dialog nur über der Welt, mit Schnellfiltern (braucht dich, läuft, blockiert), Suche, Filter, Sortierung, Spalten oder Liste. Der Inspector daneben bleibt bedienbar und zeigt das gewählte Ticket. Keine eigene Ansicht mehr |

Der Inspector hat `AgentChatDialog`, `AgentConfigSheet`, `BoardDialog` und `InitiativeDialog` ersetzt (Stand 30.11.2026, `ui/inspector/`). Die Welt bleibt sichtbar.

| Auswahl | Inspector zeigt | Reiter |
| --- | --- | --- |
| nichts | Überblick: offene Freigaben, laufende Vorhaben, Verbrauch heute, Schlange | — |
| Mitarbeiter | Gespräch mit ihm, darüber Status und aktuelles Ticket | Chat · Activity · Settings · Memory |
| Arbeitsplatz oder Rechner | Gerät, Fähigkeiten, aktueller Auftrag mit Live-Ausgabe, letzte Läufe, koppeln und widerrufen | Status · Jobs · Capabilities |
| Ticket (auf dem Board oder über einer Figur) | Kriterien, Ablauf mit Schritten, PR, QA-Urteil, Freigaben | Details · Timeline · Changes |
| Board an der Wand | öffnet die Tafel über der Welt | — |
| Server-Rack | Verbrauch je Anbieter gegen die Grenze | Today · History |

Die Auswahl steht in der URL (`/?select=agent:developer&tab=chat`, `?view=board` für die Tafel). Ein Link führt damit genau an eine Stelle, und der Browser-Zurück-Knopf funktioniert.

### Die Welt

- **Zonen statt eines Raums**, aus Daten gebaut (Stand 30.11.2026, ADR 0047): Forum (Mitte, Übergaben am Forumstisch), Command (Chef), Planning (Planer), Dev (Entwickler), QA (Reviewer), Server (Cloud-Plätze und Verbrauchsanzeigen) und Lounge (Pausen). Namen im Code: `forum`, `command`, `planning`, `dev`, `server`, `qa`, `lounge`; die Anzeige ist noch deutsch und wird mit Phase 3 englisch.
- **Plätze:** In der Entwicklung gehört jeder Schreibtisch zu einem Arbeitsplatz (Rechner oder Cloud): Kommt ein Rechner dazu, kommt ein Tisch mit eigenem Entwickler dazu. Alle anderen Tische hängen an der Rolle. Die Entwicklung wächst je vier Plätze um einen Raum.
- **Arbeitsplätze zeigen ihr Gerät:** Schild mit dem Namen des Rechners, leerer Platz bei „offline“ (gebaut). Offen: Laptop oder Tower je Gerät, Licht aus bei „offline“.
- **Projektfarbe:** Wer an einem Ticket arbeitet, trägt die Farbe des Projekts. Bei gewähltem Projekt sind die anderen Figuren gedimmt.
- **Verhalten nur aus Ereignissen:** Gearbeitet wird immer am eigenen Platz (tippen bei Umsetzung), Übergaben finden am Forumstisch statt, Hand heben bei offener Freigabe, rot bei Fehler. Einen Gang zum Board bei Zuteilung gibt es nicht. Leerlauf sind Pausen in Lounge und Forum (Kaffee, Sofa, plaudern, Kicker); sie rechnet der Browser allein und sie kosten keinen Request.
- **Figuren und Möbel:** derzeit eigene Bauteile aus Code, keine GLTF-Modelle. Die Gestaltung der neuen Welt hat der Owner am 30.11.2026 freigegeben; nach E7 bleiben die eigenen Bauteile.

### Routen

**Office (bedienen):**

| Route | Inhalt | Heute |
| --- | --- | --- |
| `/` | Welt und Inspector | `/` |
| `/board` | Board in voller Breite, Vorhaben und Sprints | Dialog |
| `/activity` | Läufe und Trace | Portal `/usage/runs/[id]` |
| `/usage` | Verbrauch: Modelle, Infrastruktur, Budgets | Portal `/usage` |
| `?view=chats&thread=` | Alle Gespräche als Menü über dem Büro | `/chat/[threadId]` (leitet weiter) |

**Portal (konfigurieren):**

| Route | Inhalt | Heute |
| --- | --- | --- |
| `/` | Inbox: Kontaktanfragen der Site | `/` |
| `/settings/repositories` | Repositories, Autonomie, Datenrichtlinie, Vorrang lokal oder Cloud | `/projects`, `/projects/[id]` |
| `/settings/agents` | Rollen und Mitarbeiter anlegen, pausieren, entfernen | `/organization`, `/organization/manage` |
| `/settings/machines` | Rechner koppeln und widerrufen, Cloud-Plätze | Teil von `/organization/manage` |
| `/settings/models` | Anbieter, Schlüssel, Standardmodelle | `/models` |
| `/settings/team` | Admin-Konten | `/admin/team` |

**Entfällt:** Portal `/work` (doppelt), `/costs`, `/knowledge` und `/portfolio` (ruhen, siehe Abschnitt 3). Alte Pfade leiten weiter.

### Sprache

- Alle sichtbaren Texte in Office und Portal sind englisch. Es gibt eine Sprache und deshalb keine i18n-Bibliothek; Texte stehen als Konstanten beim Feature.
- Fehlermeldungen der API, Prompts und Werkzeugbeschreibungen werden englisch. Die Agenten antworten in der Sprache, in der sie angesprochen werden.
- Ein Wächter in `pnpm guard` meldet Umlaute und ß in Zeichenketten unter `apps/office`, `apps/portal` und `apps/api/src`.
- Dokumentation und `AGENTS.md` bleiben vorerst deutsch (Entscheidung E3).

## 8. Verbrauch und Kosten

**Ziel:** Jede verbrauchte Einheit jedes Anbieters steht an einer Stelle, mit Grenze, Verlauf und Zuordnung zu Projekt und Ticket.

| Quelle | Heute | Ergänzen |
| --- | --- | --- |
| Modellaufrufe (API-Anbieter) | Tokens, Cache, Kosten, Latenz je Aufruf | Cache-Tarife je Anbieter |
| Abo-Läufe auf dem Rechner | nichts | Dauer, Züge und gemeldete Tokens je Auftrag, als eigene Art „subscription“ ohne Dollarbetrag |
| Cloudflare Worker, Durable Objects, D1, KV | Tageswerte live | Tagesstand speichern (Verlauf), Durable-Objects-Dauer |
| Workers AI, Vectorize, R2 | nichts | Neurons, abgefragte Dimensionen, Operationen |
| GitHub | nichts | verbleibendes Rate-Limit aus den Antwort-Headern, ohne zusätzlichen Aufruf |
| Vercel, Neon | nichts | Tageswerte über deren APIs, einmal täglich |

**Umsetzung:** eine Tabelle `resource_usage_daily` (Anbieter, Messgröße, Menge, Grenze, Tag) hinter dem vorhandenen `InfraUsagePort`, gefüllt von einem täglichen Cron. Ein Cron-Aufruf am Tag kostet einen Worker-Request.

**Budgets als harte Grenzen:** je Ticket, je Projekt und Tag, gesamt und Tag (umgesetzt in Phase 1, vom Owner eingestellt). Bei 100 % starten keine neuen Modellaufrufe und keine neuen Tickets. Offen ist die Warnung bei 80 % im Überblick des Office.

**Sparhebel, nach Wirkung:**
1. Umsetzung über das Abo auf dem Rechner statt über API-Tokens.
2. Zwei Modellschritte je Ticket statt sechs; Bericht und Verteilung ohne Modell.
3. Ein Prüflauf gilt je Commit und Befehl eine Stunde; die QA wiederholt ihn nicht.
4. Stabile Prompts vorn, damit der Prompt-Cache greift; englische Prompts sind kürzer.
5. Modellstufe je Ticket aus der Planung, nicht je Aufruf.
6. Kein Request ohne Zuschauer: Live-Ereignisse nur bei offener Verbindung, Leerlauf im Browser.

## 9. Phasen

Jede Phase endet auf `dev` mit grünem `pnpm check` und einer Abnahme, die der Owner im Office nachvollziehen kann. Die Phasen 1 und 3 berühren verschiedene Dateien und können nebeneinander laufen.

### Phase 0: Sauberer Boden (erledigt 30.11.2026)

- **Übernommen:** Ticket-Klassifizierung (ADR 0043, Migration `0030`), Neu-Indexierung des Wissens bei einem Push auf den Zielbranch, leisere Fehlerprotokolle im Office.
- **Verworfen:** GitHub Projects OAuth (Migration `0028`). ADR 0046 hat die eigene OAuth App ersetzt, und die neue Owner-Prüfung sperrte den Verbinden-Fluss für andere Mandanten.
- **Verworfen:** Wissensgraph, episodisches Gedächtnis und Context Assembler (Migration `0031`, ADR 0044). Sie hatten keine Daten und keine Aufrufer und hätten den festen Prompt des Chefs von unter 8.500 auf 10.317 Zeichen vergrößert. ADR 0044 war nie committet; Entscheidung E4 ist damit im Sinn der Empfehlung getroffen.
- **Nicht übernommen:** der Wechsel von `@cloudflare/workers-types` auf eine erzeugte Typdatei und die geänderte Observability in `wrangler.jsonc`. Beides war nicht begründet und nicht geprüft.
- **Entfernt:** `docs/plan01.md` und `docs/plan02.md`; ihr Inhalt steht in ADR 0043.
- **Korrigiert:** Texte in API und Portal, nach denen ein Rechner keine Aufgaben ausführen könne.
- **Sicherung:** Die ganze Arbeitskopie vor dem Aufräumen liegt lokal als Patch unter `.parked/` (nicht in Git).
- **Lücken in der Nummerierung:** In `apps/api/migrations` fehlen die Nummern `0014`, `0015`, `0027`, `0028` und `0031`. Die letzten beiden fehlen bewusst; angewendete Migrationen werden nicht umnummeriert.

**Abnahme:** `pnpm check` grün mit 381 Tests; `git status` leer.

### Phase 1: Verlässlicher Durchlauf

**Stand 30.11.2026, erster Teil erledigt:**
- **Zeitlimit:** Ein laufender Schritt, dessen Gespräch 40 Minuten lang kein Ereignis schreibt, wird beendet (`reapStaleSteps` in `workflow/engine.ts`). Beim ersten Mal startet derselbe Schritt neu, beim zweiten Mal und bei der QA wartet das Ticket mit Grund auf den Owner. Schritte, die auf eine Freigabe warten, bleiben unberührt.
- **Uhr:** Auf Cloudflare ruft ein Cron alle 15 Minuten `runMaintenance` auf (`src/maintenance.ts`), auf dem Node-Host der vorhandene Sweep.
- **Rechner:** Eine Antwort, die nach dem Ende ihres Schritts eintrifft, wird protokolliert und verworfen; sie erzeugt keinen Commit mehr. Ein belegter oder nicht erreichbarer Rechner lehnt nicht das Ticket ab, sondern die Umsetzung geht wie bisher an den Cloud-Entwickler.
- **Pausierte Agenten:** Ein Agent mit `active = 0` bekommt keinen Schritt; der Ablauf wartet mit dem Grund auf den Owner.
- **Gespräche von Schritten:** Ein spätes oder gestopptes Gespräch eines Schritts ändert den Status des Tickets nicht mehr an der Engine vorbei.

**Stand 30.11.2026, zweiter Teil erledigt (Limits, `apps/api/src/work/limits.ts`, Migration `0035`):**
- **Geld:** Tagesbudget für alle Projekte (Standard 10 $), optional je Projekt, und ein Budget je Ticket über alle seine Läufe (Standard 2 $). Geprüft wird vor jeder Stufe eines Laufs und vor dem Start eines Tickets. Ist ein Limit erreicht, endet der Lauf mit dem Grund, und der Ablauf wartet auf den Owner.
- **Gleichzeitig:** höchstens 3 Tickets insgesamt und 1 je Projekt in Umsetzung (beides einstellbar). Ein abgelehntes Ticket bleibt auf „bereit“.
- **Weiter ohne Eingriff:** Ein Sprint, der wegen voller Plätze oder leerem Budget stand, läuft weiter, sobald ein Ticket endet, spätestens beim nächsten Cron.
- **Einstellen:** `GET/PUT /api/limits` (nur Owner, mit Versionsprüfung, Ereignis `limits_changed`). Im Portal unter „Verbrauch“ das Formular „Limits“ für alle Projekte; Limits je Projekt vorerst nur über die API.
- **Bewusst anders als geplant:** Das Kostenlimit aus der Ticket-Klassifizierung (ADR 0043) wird nicht als harte Grenze benutzt. Die Werte sind Schätzungen einer Stichwort-Heuristik (0,20 $ für ein Standard-Ticket) und würden echte Tickets abbrechen. Hart ist nur, was der Owner einstellt.
- **Grenze:** Läufe über das Abo auf dem Rechner kosten hier 0 $ und werden nur durch die Obergrenze für gleichzeitige Tickets gebremst.

**Stand 30.11.2026, dritter Teil erledigt (Wiederholungen):**
- **Commit:** Ergeben dieselben Dateien auf demselben Head denselben Baum, entsteht kein zweiter Commit; das Werkzeug meldet den vorhandenen Stand (`unchanged`).
- **Pull Request:** Gibt es schon einen offenen PR des Branches in dasselbe Ziel, kommt dieser zurück (`existing`), statt eines Fehlers von GitHub.
- **Merge:** Findet der Abschluss keinen offenen PR mehr, aber einen bereits gemergten mit dem grün geprüften Head-Commit, gilt das Ticket als erledigt, ohne zweiten Merge.
- **Bewusst ohne Schlüsseltabelle:** Die drei Aktionen erkennen die Wiederholung am Zustand in GitHub. Eine eigene Tabelle mit Idempotenzschlüsseln wäre eine zweite Wahrheit neben GitHub.
- **Grenze:** Zwei Aufrufe, die im selben Augenblick laufen, sind damit nicht ausgeschlossen. Der Fall, um den es geht, ist die Stufe, die nach einem Absturz noch einmal läuft.

**Beweislauf, erster Durchgang am 30.11.2026 (noch nicht bestanden):**

| Befund | Ursache | Stand |
| --- | --- | --- |
| Das Office zeigte auf den Ticket-Karten keinen Stand des Teams | `GET /api/deliveries` scheiterte an alten Läufen mit dem Schritt `intake`, den kein Ablauf mehr kennt | behoben (`stepLabel`) |
| Ticket 2 blieb auf „läuft“, obwohl der Rechner fertig war | Zwei `node connect`-Prozesse desselben Rechners nahmen sich gegenseitig die Verbindung; das Ergebnis wurde verworfen, weil seine Verbindung weg war | behoben: Ergebnisse warten auf die nächste Verbindung, ein zweiter Prozess startet nicht, und die verdrängte Verbindung beendet sich (Code 4001) statt zurückzudrängen |
| Während eines Auftrags (bis 25 Minuten) sieht man im Office nichts | Der Rechner meldet erst am Ende | erledigt: Phasen je Auftrag im Inspector |
| In `video-studio` hat der Chef den Wunsch aus dem Chat allein umgesetzt: Commit und PR #11 in zwei Minuten, ohne Planer und ohne QA | Es gibt zwei Eingänge, Chat und Vorhaben; der Chat führt am Team vorbei | offen, Entscheidung E9 |
| Der Rückfall auf den Cloud-Entwickler wäre sofort gescheitert | Das Tagesbudget je Agent (1 $) war schon verbraucht | offen, Entscheidung E10 |
| Der Commit von Ticket 3 scheiterte mit 403 („Resource not accessible by personal access token“) | Die GitHub App aus der Datenbank wurde nur bei Anfragen und Agentenläufen geladen. Die Antwort eines Rechners und der Cron nutzten den alten persönlichen Token | behoben: `githubToken` lädt die App selbst |
| Ticket 2 wartete nach bestandener QA auf den Owner | GitHub lehnte den Merge wegen eines Konflikts ab; der Branch stammt von vor dem Merge von PR #7 | behoben: Bei einem bestätigten Konflikt geht das Ticket zurück in die Umsetzung auf einem frischen Branch vom Ziel (`…-r2`), der alte PR wird mit Begründung geschlossen. Das zählt als Nacharbeit; nach zwei Runden entscheidet der Owner |
| Auf dem Rechner läuft seit über einem Tag der Docker-Stack des geparkten Selbsthostings (Tunnel, API, Postgres) | nie gestoppt | Owner: `docker compose down` in `deployments/docker` |

Was schon belegt ist: Das Zeitlimit hat um 18:30 einen hängenden Schritt beendet und neu gestartet, die QA lief danach ohne Eingriff, der Sprint hat das nächste Ticket von selbst begonnen. Zwei Projekte arbeiten gleichzeitig (Ticket 2 auf dem Rechner, `video-studio` in der Cloud), die Policy „hoch“ lässt Commit und PR ohne Freigabe durch, und `code_verify` wählt Rechner, dann CI.

**Stand 30.11.2026, vierter Teil erledigt (Policy für den Rechner, `c4a05f7`):**
- Commit und PR vom Rechner laufen durch `decide()` mit der aktuellen Stufe. Freigaben entstehen als normale Karte, der Schritt wartet.
- Der Merge sperrt bei geschützten Dateien (CI, Deploy, Anmeldung, Freigaberegeln) auf jeder Stufe.
- **Grenze:** Nach einer Freigabe führt der Cloud-Entwickler das Gespräch des Schritts weiter, ohne den Verlauf des Rechners.
- **Nicht live belegt:** Ein Auftrag an den Rechner startet erst ab Stufe „hoch“, und das Projekt steht seit dem Beweislauf auf „ausgewogen“.

**Folge für den Beweislauf:** Ein Durchlauf ganz ohne Eingriff geht nur mit Tickets ohne geschützte Dateien. Ticket 3 des Testvorhabens legt einen GitHub-Actions-Workflow an; es verlangt richtigerweise eine Freigabe, und sein Merge bleibt beim Owner.

**Noch offen:** Beweislauf wiederholen (ein Ticket ohne geschützte Dateien ohne Eingriff bis zum Merge), Aufträge mit Lease auf Cloudflare.

- Zeitlimit je Ablaufschritt und ein Cron, der abgelaufene Schritte und Aufträge zurückholt.
- Aufträge mit Lease auch auf Cloudflare (`scheduled_jobs` aus dem Node-Host übernehmen).
- Rechner: belegter Rechner reiht ein statt abzulehnen; ein Verbindungsabbruch beendet den Auftrag sichtbar und gibt das Ticket zurück.
- `agents.active` in Laufzeit und Abläufen prüfen.
- Budgets je Ticket, Projekt und gesamt; globale Obergrenze für gleichzeitige Tickets.
- Idempotenzschlüssel für Commit, PR und Merge.

**Abnahme (L4 und D5):** Ein Vorhaben mit drei Tickets läuft in `mein-neues-projekt` ohne Eingriff bis zum Merge. Währenddessen läuft ein zweites Vorhaben in einem zweiten Repository. Ein absichtlich getrennter Rechner führt zu einem sichtbaren Rückfall, nicht zu einem hängenden Ticket.

### Phase 2: Mitarbeiter und Arbeitsplätze

- Tabelle `agents` trennen: eigene ID je Mitarbeiter, `role_key`, `tenant_id`. Migration der bestehenden Zeilen und Verweise.
- Tabelle `seats`; ein gekoppelter Rechner legt Platz und Entwickler an.
- Verteiler mit Schlange, Vorrang je Projekt und Wartezeit bis zum Cloud-Rückfall.
- API und Portal: Mitarbeiter anlegen, pausieren, entfernen; Cloud-Plätze einstellen.
- Tech Lead, Scrum Master und DevOps bekommen keinen Platz mehr.

**Abnahme:** Ein zweiter Rechner wird gekoppelt, ein zweiter Entwickler erscheint, und zwei Tickets aus zwei Projekten laufen gleichzeitig auf zwei Plätzen.

### Phase 3: Office-Rahmen

- Alle Texte englisch, mit Wächter.
- Routen nach Abschnitt 7 mit Weiterleitungen; doppelte Seiten entfernen.
- Drei Spalten mit Inspector; Chat, Einstellungen, Ticket und Überblick ziehen aus den Dialogen dorthin. **Gebaut am 30.11.2026:** Überblick (zuerst, was auf den Owner wartet), Mitarbeiter (Gespräch, Arbeit, Einstellungen, Profil), Ticket, Vorhaben, Freigaben, Autonomie, Arbeit und Verbrauch; einklappbar, ziehbar, Tafel über der Welt (Aufbau nach Abschnitt 7). Die Ansicht „Memory“, der Verlauf des Verbrauchs je Anbieter und die wörtliche Ausgabe eines Auftrags fehlen noch (seine Phasen sind zu sehen); die Texte sind noch deutsch. Die Gestaltung hat der Owner am 30.11.2026 freigegeben. Muster ohne Anmeldung, nur lokal: `/lab/office`.
- Rechner und Arbeitsplätze sind auswählbar und haben ihre Inspector-Ansicht.

**Abnahme:** Nur die Tafel liegt über der Welt, und sie hängt sie nicht aus. Ein Klick auf eine Figur öffnet rechts ihr Gespräch; ein Klick auf einen Schreibtisch zeigt den Rechner mit laufendem Auftrag. Kein deutsches Wort in der Oberfläche.

### Phase 4: Die Welt

**Vorgezogen am 30.11.2026 ([ADR 0047](../architecture/decisions/0047-office-world-of-hex-rooms-and-browser-simulation.md)):**

- Erledigt: Zonen aus Daten als Wabe (Forum, Leitung, Planung, Entwicklung, Serverraum, Prüfstand, Lounge), Anbau bei mehr Agenten, Wegfindung, ein Tempo für alle, Verhalten aus Ereignissen, Übergaben am Forumstisch, Pausen in Lounge und Forum, menschliche Figuren mit Gesicht und Kleidung, eingerichtete Räume mit echten Wänden, freie Kamera, alles aus eigenen Bauteilen, 60 Bilder je Sekunde auf dem Laptop des Owners, WebGPU mit WebGL-2-Rückfall, 2D-Karte aus derselben Simulation.
- Offen: Gerätetyp je Platz (braucht Phase 2), Projektfarbe und Dimmen, Verbrauchsanzeigen im Serverraum. Die Gestaltung hat der Owner am 30.11.2026 freigegeben.
- **Verknüpfungen in den Räumen (02.12.2026, Entwurf zur Abnahme; ersetzt den Hof vor dem Gebäude):** Was die Firma angeschlossen hat, steht dort, wo es hingehört, und ist nach Art getrennt. Repositories stehen als Ordner in Projektfarbe im neuen Raum „Archiv“ hinter der Planung (Regale zu je 24 Ordnern, das Archiv entsteht erst mit dem ersten Projekt). Werkzeug-Server (MCP) stecken als Stecker in ihrer Farbe in der Steckerwand des Serverraums, mit Kabel in den Bodenkanal, Kabelfähnchen mit dem Namen und einem Datenpuls, der das Kabel hochläuft, solange die Agenten arbeiten; ein abgeschalteter Server hängt ausgesteckt unter seiner Buchse, die Lampe neben der Buchse zeigt den Zustand (blinkt rot bei Fehler). MCP-Geräte (etwa Claude Desktop) sind Funkstecker ohne Kabel, mit Antenne und Funkwellen. Eine freie Buchse führt zu „Dienste anschließen“; die Racks sind die eigenen Server des Office und blinken mit der Last. Die Modellanbieter mit Schlüssel (etwa Anthropic mit Claude, Workers AI) schweben als leuchtende Kerne in Glasvitrinen im neuen Raum „Modelle“ hinter der Leitung, der meistgenutzte neben der Tür; der Kern pulsiert mit der Arbeit der Agenten, sein Ring zeigt den Zustand (rot ohne Guthaben oder bei kaputtem Schlüssel), die Karte nennt Schlüsselquelle, Modelle, Kosten und Aufrufe der letzten 30 Tage. Die Leitung rückt dafür ihren Schreibtisch zur Seite. Rechner sind keine eigene Verknüpfung, sondern die Arbeitsplätze: Der Platz zeigt das Gerät (Laptop, Monitor bei Windows, Monitor mit Tower bei Linux/VPS, Laptop mit Wolke beim Cloud-Platz), ein kleiner Tischaufsteller vorn am Tisch nennt Rechner und Auftrag. Ein Klick auf Gerät oder Aufsteller öffnet die Karte des Arbeitsplatzes: wer dort sitzt, Rechner (System, Kerne, Speicher), Coding-CLIs mit Konto, Docker, Projekte, Zustand und der laufende Auftrag, dazu „Verlauf und Gespräche“ im Inspector. Wird ein Raum voll, wächst er entlang seiner Achse nach außen (Serverraum 2, Archiv 2, höchstens sechs je Art); der vordere Raum lässt hinten die Tür frei. Schild beim Überfahren, ein Klick öffnet die Karte mit Fakten, „Hinfliegen“ und dem Weg in die Einstellungen. Code: `features/agents/links.ts` (was), `world/rooms.ts` und `world/floorplan.ts` (wo, `Equipment`), `ui/world/fixtures/` (`Binder`, `Plug`, `Core`, `DeskDevice`, `DeskSpot`, `Sign`). Offen: Live-Nachladen der Werkzeug-Server, Wissen als Karteikasten im Archiv, weitere Arten (Datenbanken, Domains), sobald die API sie als Verknüpfung kennt.

**Abnahme:** Jede Aussage über Arbeit (am Platz, wartet, Fehler, Übergabe) lässt sich auf ein Ereignis im Verlauf zurückführen; Pausen sind Stimmung und als solche erkennbar. Ein offenes Office ohne Arbeit verbraucht weiter keinen Request.

### Phase 5: Verbrauch vollständig

- `resource_usage_daily` mit Cron, Verlauf im Office unter `/usage`.
- Workers AI, Vectorize, R2, GitHub-Rate-Limit, Vercel, Neon.
- Abo-Läufe als eigene Art; Cache-Tarife je Anbieter.
- Budgets im Portal einstellbar, Warnung und Stopp im Office sichtbar.

**Abnahme:** Die Summen eines Tages stimmen mit den Dashboards der Anbieter überein. Ein auf 0,10 $ gesetztes Ticket-Budget stoppt einen Lauf.

### Phase 6: Hybrid vertiefen

- Codex als zweites Coding-CLI hinter demselben Auftragsvertrag.
- Lokale Modelle der Rechner (Ollama, LM Studio) als Anbieter im Router, für Chef und Reviewer wählbar.
- Egress-Proxy für den Container: nur Modell-API und Paketquellen.
- Auswertung je Modell und Platz aus den gespeicherten Ticket-Ergebnissen.

**Abnahme:** Ein Projekt auf `local-only` läuft vollständig ohne API-Modell.

## 9a. Ordnung im Repository und Sammelliste (Stand 30.11.2026)

Am 30.11.2026 arbeiteten drei Sitzungen gleichzeitig im selben Checkout. Ein Commit hat dabei fremde, halbfertige Arbeit mit auf `dev` gebracht (`db3c68a`); CI, API-Deploy und Office-Deploy waren danach rot. Der Owner hat diese Reihenfolge bestätigt:

1. **Eine Sitzung, ein Worktree.** Niemand teilt sich Index und Arbeitsverzeichnis. Ausnahme auf Wunsch des Owners (30.11.2026): Die eine Sitzung, die gerade sichtbare Oberfläche baut, arbeitet im Haupt-Checkout, damit er live mitsieht; Pushes der anderen holt der laufende Dev-Server von selbst. Gestagt werden nur einzeln benannte Dateien; vor dem Commit steht `git diff --cached --stat`.
2. **`dev` zuerst grün.** Kein Push bei roter Prüfung. Das Ergebnis eines Pushs wird aus `gh run list --branch dev --commit <sha> --json name,conclusion` gelesen.
3. **Bereiche je Sitzung.** Office-Welt: `apps/office/**`, `apps/api/src/office/**`. Rechner und Merge: `apps/api/src/nodes/implement.ts`, `apps/api/src/workflow/complete.ts`. Masterplan, Limits, Zeitlimit, Rechner-CLI, GitHub-Zugang: die Sitzung, die diesen Plan führt.
4. **Phase 1 abschließen, bevor Neues beginnt.** Offen: Policy für Commits vom Rechner und geschützte Dateien beim Merge, Umgang mit Merge-Konflikten, Beweislauf ohne Eingriff bis zum Merge.
5. **Danach das Office** (Phasen 3 und 4), gegen Abschnitt 7 dieses Plans.

**Sammelliste kleiner Fehler** (werden gebündelt behoben, nicht einzeln zwischendurch):

| Fehler | Ort |
| --- | --- |
| Ohne GitHub-Verbindung antwortet `GET /api/github/repositories` mit 500 statt mit einem klaren „nicht verbunden“; die Seite `/projects` wirft deshalb einen Fehler statt eines Hinweises. Sichtbar im lokalen Portal gegen den lokalen Node-Host | `apps/api/src/projects/repositories.ts`, `apps/portal/src/features/projects/queries.ts` |
| Während eines Auftrags auf dem Rechner (bis 25 Minuten) zeigt das Office nichts | erledigt: Phasen im Inspector |
| Tests scheiterten unter Last am Zeitlimit (kalter Start von PGlite und Next, wenn mehrere Sitzungen gleichzeitig prüfen) | erledigt: Zeitlimits in `vitest.config.ts` auf 120 Sekunden; ein echter Hänger fällt weiter durch, nur später |
| `pnpm test:pg` schwankt: „waits briefly for running checks“ bricht gelegentlich mit „10000 timers“ ab (künstliche Uhr des Tests zusammen mit PGlite); beim nächsten Lauf grün | `tests/api-verify.test.ts` |
| Das Limits-Formular im Portal ist nicht im Browser geprüft | `apps/portal/src/features/usage/ui/LimitsForm.tsx` |

## 10. Was bewusst nicht passiert

- Kein zweites Agenten-Framework und keine neue Laufzeit.
- Kein Agent mergt nach `main` dieses Repositories oder deployt Produktion.
- Kein Shell-Text eines Modells läuft auf einem Rechner außerhalb des Containers.
- Keine Aussage über Arbeit im Office ohne Ereignis, kein Polling für Leerlauf. Pausen freier Agenten zeichnet der Browser (Owner, 30.11.2026, ADR 0047).
- Keine neue Rolle, bevor ein Ablauf sie braucht und ihr Nutzen gemessen ist.
- Kein Auftritt als Unternehmen.

## 11. Entscheidungen des Owners

| Nr. | Frage | Empfehlung |
| --- | --- | --- |
| E1 | Workers Paid (5 $ im Monat)? | Ja, sobald die Karte funktioniert. Die Tagesgrenze der Durable Objects hat den Chat schon zweimal stillgelegt; mit dem Cron aus Phase 1 und mehreren Plätzen steigt die Last |
| E2 | Park-Liste aus Abschnitt 3 so annehmen? | Ja. Sie ändert ADR 0032, 0035, 0036 und 0045 im Status „ruht“, nicht im Inhalt |
| E3 | Dokumentation und `AGENTS.md` auf Englisch? | Vorerst nein. Erst die Oberfläche; die Doku liest nur der Owner |
| E4 | Wissensgraph, Episoden und Context Assembler: anschließen oder entfernen? | **Entschieden 30.11.2026:** entfernt, samt Tabellen (die Migration war nie angewendet). Neu bauen erst, wenn eine Messung zeigt, dass Kontext fehlt |
| E5 | Tech Lead, Scrum Master, DevOps aus dem Büro nehmen? | Ja |
| E6 | Reihenfolge: zuerst Phase 1 oder zuerst Phase 3? | Beide nebeneinander; bei nur einem Strang zuerst Phase 1 |
| E7 | Stil der Figuren: eigene Bauteile aus Code (heutiger Stand, ADR 0047) oder fertige Low-Poly-Modelle mit freier Lizenz? | **Entschieden 30.11.2026:** Die Gestaltung ist freigegeben, damit bleiben die eigenen Bauteile. Sie kommen ohne Ladezeit und ohne fremde Lizenz aus |
| E8 | „Studio“ als Name des Bereichs über allen Projekten? | Ja |
| E9 | Ein Eingang statt zwei (Chat und Vorhaben)? | Ja: Alles beginnt als Nachricht an den Chef. Eine kleine Änderung setzt er direkt um, aber jeder Pull Request geht durch die QA. Was mehr als ein Ticket braucht, startet er als Vorhaben mit dem Planer. „Vorhaben anlegen“ bleibt als Abkürzung |
| E10 | Tagesbudget je Agent behalten? | Nein. Die Limits je Tag, Projekt und Ticket ersetzen es; ein Budget je Rolle blockiert nur den Rückfall auf die Cloud |
| E11 | Maschinen ohne Terminal verbinden: Freigabe im Browser, Agent als eigenes Paket, Schlüssel im Schlüsselspeicher des Betriebssystems statt Passphrase? | Ja zu Freigabe im Browser und eigenem Paket. Zum Schlüsselspeicher erst nach einer kurzen Prüfung je Betriebssystem; bis dahin bleibt die Passphrase |
| E12 | Umsetzung auf den eigenen Rechnern schon ab „Ausgewogen“ statt ab „Hoch“? | **Entschieden 01.12.2026:** ja, gebaut. Der Commit läuft allein auf den Arbeitszweig, der Pull Request wartet auf den Owner. Projekte auf „Manuell“ bleiben in der Cloud. Ein echtes Ticket auf dev steht als Beleg noch aus |
| E13 | Abhängigkeit erst erfüllt, wenn das Ticket gemergt ist (`done`), statt schon in der Prüfung (`qa`)? | **Entschieden 01.12.2026:** ja, gebaut, und zwar immer, nicht erst bei mehreren Tickets je Projekt: Auch nacheinander startete ein abhängiges Ticket ohne den Code, auf dem es aufbaut. Unter „Maximal“ wartet es auf die Abnahme des Owners |

## 12. Verwandte Dokumente

- [Im Fluss bleiben](flow-plan.md): Auswahl statt Leerlauf, Lagebild, Chef als Empfang, Autonomie-Vorgabe (K1–K9)
- [Orchestrierung](orchestration-plan.md): Assistent, Delegation, Bausteine, Designer, Skills, Skalierung (O1–O9)
- [Nachverfolgbarkeit](traceability-plan.md): Projektkürzel, Ticketnummern, Git-Spiegel, Regeln, Commit-Graph, Pipeline (N1–N8)
- [Umgebungen je Projekt](environments-plan.md): App × Stufe mit URL, GitHub-Deployments als Spiegel, wiederverwendbarer Deploy-Workflow, Access, Office-Tafel (E1–E8, freigegeben 03.12.2026, nach H2 bis H4)
- [Durchstich-Plan](durchstich-plan.md) und [Plan für den lokalen Entwickler](local-developer-plan.md): Verlauf und Details zu D0–D5 und L0–L4
- [Agenten-Firmenplan](agent-company-plan.md), [Office-Brain-Roadmap](../architecture/office-brain/roadmap.md), [Plattform-Migration](../architecture/platform-migration.md): frühere Fahrpläne, als Verlauf
- [Cloudflare-Verbrauch](../operations/cloudflare-usage.md): Kontingente und Verbrauchsmodell
- [ADR 0042](../architecture/decisions/0042-hybrid-execution-nodes.md) (Rechner), [ADR 0043](../architecture/decisions/0043-task-intelligence-and-deterministic-model-routing.md) (Klassifizierung), [ADR 0046](../architecture/decisions/0046-one-github-app-from-a-manifest.md) (GitHub App), [ADR 0055](../architecture/decisions/0055-conversations-on-machines-and-placement.md) (Gespräch auf dem Rechner, Vorrang je Projekt)
