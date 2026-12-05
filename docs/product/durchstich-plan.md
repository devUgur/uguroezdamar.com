# Durchstich: vom Wunsch bis zum PR, testbar im Office

> **Fahrplan ersetzt (30.11.2026):** Stand, Zielbild und Reihenfolge stehen jetzt im [Masterplan Office](office-master-plan.md). Dieses Dokument bleibt als Verlauf und Detailquelle erhalten; bei Widerspruch gilt der Masterplan.

**Zweck:** Zurück zum eigentlichen Ziel. Die Plattform soll mehrere Projekte in der Cloud automatisiert bearbeiten: Der Owner beschreibt im Office einen Wunsch für ein Repository. Das Team plant ihn, legt Tickets in GitHub an und arbeitet sie in einem Sprint bis zum Pull Request ab. Dieser Plan hat Vorrang vor weiterer Infrastruktur.

**Stand:** 29.11.2026, nach Prüfung von Code und Daten auf dev.

## Wo wir wirklich stehen

Daten auf dev (D1, nur gelesen, 29.11.2026):

| Was | Stand |
| --- | --- |
| Vorhaben (Planungsablauf) | **0** je gestartet |
| Tickets | 3, davon **0** als GitHub-Issue |
| Ticket-Abläufe | 2 gestartet, **beide abgebrochen** |
| Fehler in Agentenläufen | 16. Die häufigste Ursache lautet „All models … failed“. |
| Offene Freigaben | 9 angefragt |

**Hauptursache:**
1. Fünf der sechs Projekte sind private Repositories. Bis auf `video-studio` folgen sie der Sichtbarkeit, und damit gilt die strenge Datenrichtlinie: DeepSeek ist gesperrt, weil der Anbieter Daten auswertet.
2. Für Anthropic und Gemini liegt kein Schlüssel vor.
3. Damit bleibt in privaten Repositories **kein einziges Modell** übrig, und jeder Lauf scheitert im ersten Schritt.

DeepSeek selbst läuft: 85 erfolgreiche Aufrufe in öffentlichen Bereichen.

Dazu kam am 27.11. zweimal das erschöpfte Durable-Objects-Kontingent.

**Ehrlich gesagt:** Seit dem 27.11. ging die Arbeit fast nur in Robustheit und Portabilität: Verbrauch senken, Node-Host, Postgres, Docker, Tunnel, Zustand in D1. Das war nicht falsch, denn ohne Verbrauchssenkung fällt der Chat aus. Aber der eigentliche Weg vom Wunsch bis zum PR ist **noch nie ganz durchgelaufen**. Er scheitert an etwas Kleinem, der Modellfreigabe für private Repositories, nicht an der Architektur.

## Die Architektur in einem Bild

| Schicht | Was | Wo |
| --- | --- | --- |
| Oberflächen | Office: Team, Chats, Tafel, Vorhaben. Portal: Projekte, Schlüssel, Verbrauch, Organisation | Office als Cloudflare Worker, Portal auf Vercel |
| Agenten-API | Kern hinter Ports. Abläufe (Planung, Ticket), Policy und Freigaben, Modell-Router, GitHub-Werkzeuge | Cloudflare Worker, Daten in D1 |
| Ausführung | Ein Gespräch läuft in Stufen. Das Durable Object weckt die nächste Stufe, der Zustand liegt in D1 (R6a). | Cloudflare |
| GitHub | GitHub App: lesen, Branch, Commit, PR, CI-Status, Issues je Ticket | GitHub |
| Modelle | DeepSeek und weitere über den Router, je Projekt eine Datenrichtlinie | Anbieter |
| Versicherung | Node-Host, Postgres, Docker, Tunnel: dieselbe API ohne Cloudflare | lokal, später eigene Server |

Die unterste Zeile ist Versicherung und die Grundlage für Open Source. Für den Durchstich wird sie **nicht** gebraucht.

## Der Tunnel: wozu, und was er nicht ist

**Was er ist:** Der Node-Host auf deinem Rechner baut eine ausgehende Verbindung zu Cloudflare auf. Cloudflare leitet Anfragen an `agents-local.uguroezdamar.com` durch diese Verbindung zu ihm. Dafür braucht es keinen offenen Port, keine feste IP und keine Kreditkarte; TLS und Schutz vor Angriffen übernimmt Cloudflare.

**Wozu wir ihn gebaut haben:** Als Notausgang. Ist das Kontingent der Durable Objects erschöpft, kann dev für eine Weile auf deinen Rechner ausweichen. Northflank als bezahlte Alternative scheiterte an der Kreditkarte.

**Nutzen:**
- Kostet nichts.
- Ändert keine Schnittstelle: dieselbe API, derselbe Token, derselbe Live-Kanal.
- Beweist, dass die Plattform ohne Durable Objects läuft.

**Grenzen:**
- Er läuft nur, solange dein Rechner läuft.
- Er hat eine eigene Datenbank, sieht also die Daten von Cloudflare nicht.
- Umschalten heißt Portal und Office neu deployen.

**Einordnung:** Für das Ziel „automatisiert in der Cloud“ trägt er nichts bei. Er ist eine Rückversicherung und wird jetzt geparkt. Die eigentliche Ursache ist inzwischen an der Wurzel behandelt:
- Ein Gespräch ansehen kostet keinen Durable-Objects-Request mehr.
- Live-Nachrichten gehen gebündelt.
- Ein offenes Office ohne Arbeit verbraucht nichts.

Die dauerhafte Lösung ist **Workers Paid** (5 USD im Monat, keine Tagesgrenze), sobald die Karte funktioniert.

## Das Team: wer wann arbeitet, und wer am Anfang nötig ist

**Heute im Code:**

| Ablauf | Schritte und Agenten |
| --- | --- |
| Planung (ein Vorhaben) | Eingang (Chef) → Anforderungen (Product Owner) → Architektur (Tech Lead) → Konzeptprüfung (QA) → Backlog (Scrum Master) → Sprint (Scrum Master) → Zusammenfassung (Chef) |
| Ticket (je Ticket) | Eingang (Chef) → Anforderungen (Product Owner) → Plan (Tech Lead) → Umsetzung (Entwickler) → QA (Reviewer) → Bericht (Chef) |
| DevOps | in **keinem** Ablauf |

**Befund:**
- **Sechs Schritte je Ticket.** Vier davon schreiben nur Text, und zwei wiederholen, was die Planung schon festgelegt hat (Anforderungen, Plan).
- **Kosten jeder Übergabe:** Jede Übergabe kostet Modellaufrufe, Zeit und eine weitere Fehlerstelle.
- **Unnützer DevOps:** DevOps arbeitet nie. Der Scrum Master macht zwei Schritte hintereinander, die ein Planer in einem Zug erledigt.

**Vorschlag Start-Team** (die übrigen Rollen bleiben im Katalog und können später wieder in Abläufe):

| Rolle | Aufgabe | Warum |
| --- | --- | --- |
| **Chef** | Nimmt den Wunsch an, stellt Rückfragen und berichtet am Ende | Ein Ansprechpartner für dich |
| **Planer** (PO, Tech Lead und Scrum Master in einem) | Anforderungen, Architektur-Skizze, Tickets mit Akzeptanzkriterien und Abhängigkeiten, Sprintvorschlag; ein Schritt, ein Ergebnis | Eine Freigabe statt drei Übergaben |
| **Entwickler** | Ein Ticket umsetzen: Branch, Commits, PR, CI prüfen (`code_verify`) | Die eigentliche Arbeit |
| **QA-Reviewer** | Den PR unabhängig gegen die Akzeptanzkriterien prüfen | Billiger als ein Fehler in `main`; die Unabhängigkeit ist der Wert |

**Abläufe neu:**
- **Planung:** Chef → Planer → deine Freigabe. Danach werden die Tickets **automatisch als GitHub-Issues** angelegt (`syncTaskIssue` gibt es schon).
- **Ticket:** Entwickler → QA → deine Abnahme. Der Bericht kommt aus den Ereignissen, ohne eigenen Modellschritt.
- **Später:** DevOps kommt dazu, wenn Previews und Deploys automatisch laufen (Workstation, Workers Paid). Ein eigener Product Owner und Tech Lead kommen dazu, wenn Vorhaben zu groß für einen Planer werden.

## Entscheidungen des Owners (29.11.2026)

- **Modelle:** DeepSeek ist für die privaten Repositories des Owners erlaubt (Datenrichtlinie `open` je Projekt).
- **Team:** schlankes Start-Team wie oben.
- **Testrepository:** `mein-neues-projekt`.

## Schritte

| Nr. | Schritt | Ergebnis, das du siehst |
| --- | --- | --- |
| D0 ✓ | **Blocker lösen** (erledigt 29.11.2026: Richtlinie `open` für `albiononlinepro`, `viralsync-io` und `mein-neues-projekt` über die API, protokolliert als `project_policy_changed`; ein Werkzeug prüft jetzt seine Argumente, bevor eine Freigabe entsteht, ein Commit ohne Dateien erreicht dich nicht mehr; keine Freigabe offen): Für deine privaten Repositories ist ein Modell erlaubt. Entweder DeepSeek je Projekt ausdrücklich freigeben, oder einen Schlüssel für Anthropic oder Gemini hinterlegen. Offene Freigaben aufräumen. Ein Testrepository wählen. | Ein Chat im Testprojekt antwortet |
| D1 ✓ | **Abläufe verschlanken** wie oben (erledigt 29.11.2026). Planung: Eingang (Chef) → Planung (Planer, technisch der Product Owner mit `sprint_propose`). Ticket: Umsetzung (Entwickler) → QA (Reviewer). Ein Ablauf ist fertig, wenn sein letzter Schritt durch ist, und wartet dann auf dich. | Planung in 2 Schritten, Ticket in 2 Schritten |
| D2 ✓ | **Tickets nach GitHub** (erledigt 29.11.2026: nach deiner Freigabe des Plans höchstens 20 Issues je Freigabe, Epics zuerst; ein GitHub-Fehler stoppt den Sprint nicht und steht als `github_issue_sync_failed` im Verlauf): Nach deiner Freigabe des Plans entstehen Issues mit Akzeptanzkriterien, Labels und Sprint; die Tafel zeigt die Issue-Nummern | Issues im Repository |
| D3 | **Sprint abarbeiten:** Tickets laufen nacheinander nach Abhängigkeit, je Ticket Branch `agent/<ticket>` und PR, CI, QA-Kommentar am PR, deine Abnahme im Office | PRs mit QA-Kommentar |
| D4 | **Abnahmetest im Office** (siehe unten), auf Cloudflare dev | Ein Vorhaben von Anfang bis Ende |
| D5 | **Mehrere Projekte:** derselbe Weg in einem zweiten Repository, Autonomiestufe und Verbrauch je Projekt | Zwei Projekte parallel |

**Geparkt, bis D4 steht:**
- R6 (gemeinsame Datenbank aller Hosts)
- Northflank und Railway
- Tunnel-Umschaltung
- Docker-Workstation

**Abnahmetest (D4):**
1. Office dev öffnen, Projekt `mein-neues-projekt` wählen, neues Vorhaben anlegen: „Lege eine README mit Projektbeschreibung und eine GitHub-Actions-CI für Lint an.“
2. Die Rückfragen des Chefs beantworten.
3. Den Plan des Planers lesen und freigeben.
4. Im Repository erscheinen 2 bis 3 Issues.
5. Der Sprint startet: je Ticket ein PR, CI grün, QA-Kommentar.
6. Im Office abnehmen. Das Vorhaben steht auf „erledigt“, und unter Verbrauch stehen die Kosten.

## Testlauf D4 am 29.11.2026 (Vorhaben „README und CI“ in `mein-neues-projekt`)

| Schritt | Ergebnis |
| --- | --- |
| Eingang (Chef) | Zuerst gescheitert. Befund 1: `github_repositories_list` nannte 14 private, nicht freigegebene Repositories und sperrte das Gespräch für alle Modelle. Behoben, sie erscheinen nur noch als Anzahl. Danach vier gute Rückfragen mit Vorschlag. |
| Planung (Planer) | Vollständiger Plan: 2 Epics, 4 Tickets mit Abnahmekriterien und Abhängigkeiten, Sprint mit Gegenprobe (absichtlich rote CI), `AGENTS.md` als Folge-Ticket |
| Freigabe des Plans | Sprint aktiv, erstes Ticket gestartet |
| Issues | Befund 2: GitHub antwortet mit 403, der Agenten-Zugang darf keine Issues schreiben. **Owner:** Issues-Schreibrecht ergänzen, dann `POST /api/initiatives/:id/publish` (holt fehlende Issues nach) |
| Umsetzung, Ticket 1 | Der Entwickler schlägt den richtigen Commit auf `agent/markdownlint-config` vor; er wartet auf die Freigabe des Owners im Office |
| Freigaben | Schwer zu finden, weil jede in einem anderen Gespräch steckt. Jetzt gibt es den Freigaben-Eingang in der Office-Übersicht: alle offenen Freigaben des Bereichs, mit Datei-Vorschau (Commit) oder Titel und Text (PR), direkt freigeben oder ablehnen |
| Autonomie | `mein-neues-projekt` auf „ausgewogen“ (Owner, 29.11.2026): Commits auf `agent/…` laufen ohne Freigabe, PRs und alles Richtung `main` brauchen sie weiter |


## Weiter nach dem ersten Durchlauf

Der erste Durchlauf hat gezeigt: Ohne einen Ort, an dem Code läuft, kann die QA nicht bestehen, und jeder Ablauf endet beim Owner. Der nächste Plan baut dafür einen hybriden, lokalen Entwickler, der über das Abo von Claude Code oder Codex arbeitet, und einen Weg ohne Owner-Abnahme bis zum Merge: [Plan: Entwickler arbeitet lokal](local-developer-plan.md).
