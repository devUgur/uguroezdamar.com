# ADR 0054: Berechtigungen je Mitarbeiter, arbeitsbereite Plätze und Sprints nebeneinander

- **Status:** angenommen
- **Datum:** 01.12.2026
- **Bezug:** [ADR 0040](0040-platform-core-and-providers.md) (Policy), [ADR 0042](0042-hybrid-execution-nodes.md) (Rechner), [ADR 0048](0048-seats-are-machines.md) (Arbeitsplätze), [ADR 0050](0050-office-settings-and-data-view.md) (Einstellungen), [ADR 0051](0051-every-developer-is-a-person-and-agents-know-the-team.md) (Entwickler als Personen)

## Anlass

Der Owner konnte am 01.12.2026 nicht sehen, was ein einzelner Mitarbeiter darf, sprach den Entwickler seines Rechners an und bekam die Antwort scheinbar vom Entwickler in der Cloud, sah bei zwei „Rechnern“ dieselben Kerne und denselben Speicher und wusste nicht, ob ein Rechner Arbeit annimmt. Die Untersuchung ergab:

| Befund | Ursache |
| --- | --- |
| Berechtigungen gibt es nur je Projekt | `decide()` kannte weder Agent noch Rolle; was ein Agent kann, stand nur als Werkzeugliste im Code |
| Zwei Regeln der Autonomie waren unsichtbar | Umsetzung auf den eigenen Rechnern erst ab „Hoch“ (`nodes/implement.ts`), Merge ab „Maximal“ (`workflow/complete.ts`); weder die API noch die Oberfläche nannten sie. Projekte auf „Manuell“ oder „Ausgewogen“ liefen deshalb still in der Cloud |
| Die Antwort erschien beim falschen Entwickler | Alle Entwickler sind derselbe Agent `developer`; Ereignisse nannten keinen Arbeitsplatz. Das Office riet ihn aus einer Liste, in der ein gerade begonnenes Gespräch fehlte, und fiel auf die Cloud zurück. Das Rollenblatt des Entwicklers öffnete zudem immer das Gespräch ohne Platz |
| Zwei Arbeitsplätze, ein Computer | Auf dem PC des Owners liefen zwei Agenten mit zwei Identitäten; `node join` prüfte nie, ob das Gerät schon gekoppelt ist. Die Werte waren zweimal richtig |
| „online“ hieß nur „Verbindung steht“ | Ob Docker läuft, ein Coding-CLI angemeldet ist und Kontingent hat, prüfte erst der Verteiler. Die Oberfläche schrieb trotzdem „frei für den nächsten Auftrag“ |
| Ein Sprint lief streng nacheinander und endete nach dem ersten | `continueSprint` startete ein Ticket, solange keines lief; nur der erste Sprint eines Plans wurde je aktiv; „Starten“ von Hand änderte nur den Status |
| Einstellungen mit doppelten Namen | Das Menü stand an zwei Stellen mit abweichenden Namen und Reihenfolgen |

## Entscheidung

### 1. Die Stufe des Projekts ist der Rahmen, eine Grenze je Mitarbeiter engt ihn ein

- `project_policies` bleibt, wie es ist: die Stufe gilt für alle, die im Projekt arbeiten.
- Neu ist `agent_policies` (Migration 0042): die höchste Stufe, mit der ein Mitarbeiter arbeitet, für alle Projekte oder für eines. Die Grenze für ein Projekt gilt vor der für alle. Wirksam ist die strengere von Projektstufe und Grenze; **eine Grenze hebt niemanden über das Projekt**.
- `decide()` bekommt die wirksame Stufe. Hat die Grenze des Mitarbeiters gefragt, steht das in der Begründung der Freigabekarte.
- Was ein Mitarbeiter überhaupt kann, folgt aus den Werkzeugen seiner Rolle (`classesOf`). Wer nur liest und prüft, braucht keine Grenze. Rechte über die Werkzeuge der Rolle hinaus gibt es nicht.
- Die Entwickler aller Arbeitsplätze teilen eine Grenze, weil sie ein Agent sind (ADR 0048). Eigene Grenzen je Platz kommen erst mit eigenen Mitarbeitern je Platz.

Verworfen: Rechte je Werkzeug oder je Aktionsklasse je Mitarbeiter. Das wäre eine zweite Matrix neben den vier Stufen, und der Owner müsste wissen, welches Werkzeug was tut. Eine Stufe je Projekt und eine Grenze je Mitarbeiter lassen sich in einem Satz erklären.

### 2. Keine Regel der Autonomie steht nur im Code

`AUTOMATIONS` im Katalog nennt, was die Plattform ab welcher Stufe selbst tut: Umsetzung auf den eigenen Rechnern, Merge nach bestandener Prüfung ab „Maximal“. `nodes/implement.ts` und `workflow/complete.ts` lesen die Schwelle von dort, `GET /api/policies` liefert sie, und die Oberfläche zeigt sie neben den Aktionsklassen. Die Schwelle für die Rechner lag bei „Hoch“ und liegt seit dem Nachtrag unten bei „Ausgewogen“.

### 3. Ein Ereignis nennt seinen Arbeitsplatz

`emit()` liest den Platz aus dem Gespräch des Ereignisses und gibt ihn mit (`seatId`), ebenso der Live-Text. Das Office ordnet danach zu; seine Listen bleiben für Ereignisse ohne Angabe. Der Platz wird nicht gespeichert: er steht am Gespräch. Der Entwickler eines Rechners antwortet unter seinem Namen. Im Office bleibt ein Entwickler für Gespräch, Verlauf, Berechtigungen und Einstellungen an seinem Platz; nur das Profil der Rolle ist eine eigene Ansicht.

Unverändert bleibt, dass ein Gespräch in der Cloud geführt wird und Arbeit auf dem Rechner als Ticket läuft (ADR 0051). Das Gespräch direkt mit dem Coding-CLI auf dem Rechner ist der nächste Schritt (Masterplan, Abschnitt 0).

### 4. Arbeitsbereit ist mehr als verbunden

`GET /api/seats` liefert je Platz `readiness`: `ready`, `working`, `waiting`, `blocked` oder `offline`, mit den Gründen `offline`, `silent` (kein Lebenszeichen seit zwölf Minuten), `no_containers`, `no_coder`, `coder_paused`. Es sind dieselben Bedingungen, die der Verteiler prüft. Ein Platz ohne Verbindung sagt nur das: Was er früher über Docker und seine CLIs meldete, ist alt.

- Der Rechner meldet seinen Namen mit jedem Lebenszeichen. Gleicher Name und gleiche Hardware heißen: derselbe Computer, zweimal gekoppelt (`sameMachineAs`). Ein Agent von vor dieser Änderung nennt keinen Namen; dann genügt gleiche Hardware bis aufs Byte für „vermutlich“.
- `node join` und `node pair` lehnen eine zweite Identität auf einem gekoppelten Gerät ab. `--replace` ist für einen im Office entfernten Arbeitsplatz und verlangt, dass der alte Agent steht. (Seit Nachtrag 3 fragt der Rechner die Plattform; `--replace` braucht es nicht mehr.)
- Ändert sich, was ein Rechner über sich sagt, meldet es die API als `node_updated`; das Office lädt die Plätze neu.

Verworfen: schnellere Lebenszeichen. Sie kosten je Rechner Aufrufe des Durable Objects; vier Minuten bleiben, und die Oberfläche zeigt das Alter des letzten.

### 5. Ein Sprint nutzt, was die Limits erlauben, und führt zum nächsten

- `continueSprint` startet jedes bereite Ticket, dessen Abhängigkeiten erfüllt sind, bis ein Limit des Owners greift (`work/limits.ts`). Mit einem Ticket je Projekt, der Vorgabe, bleibt es nacheinander; mit zwei arbeiten zwei Plätze am selben Sprint.
- Wartet ein Ticket des Sprints auf den Owner, startet nichts Neues: Was es aufhält, hält womöglich auch das nächste auf.
- Sind alle Tickets eines Sprints fertig, schließt er, und der nächste geplante Sprint eines freigegebenen Plans im selben Projekt beginnt. Die Freigabe eines Plans gilt für alle seine Sprints. Ein von Hand angelegter Sprint startet nicht von selbst.
- Je Projekt läuft ein Sprint. „Starten“ macht die Tickets bereit und beginnt die Arbeit.

### 6. Einstellungen: ein Wort je Bereich, ein Menü

`apps/office/src/lib/settingsMenu.ts` ist die eine Liste für Fenster, Übersicht und Seitenleiste: Arbeit (Projekte, Team, Berechtigungen), Ressourcen (Modelle, Rechner, Verbrauch), Office (Daten, Darstellung). Was in einem Bereich steckt, sagt eine Zeile darunter. Die Routen bleiben.

## Folgen

- Der Owner sieht je Mitarbeiter und Projekt, was allein läuft, was eine Freigabe braucht und was immer eine braucht: im Reiter „Berechtigungen“ beim Mitarbeiter und am Arbeitsplatz, im Rechtsklick-Menü der Figur und unter *Einstellungen → Berechtigungen*.
- Ein Projekt auf „Manuell“ oder „Ausgewogen“ zeigt jetzt, dass seine Tickets in der Cloud umgesetzt werden und ab welcher Stufe die eigenen Rechner arbeiten.
- Die Agenten laufender Rechner müssen einmal neu gestartet werden, damit sie ihren Namen melden.

## Offen

| Frage | Stand |
| --- | --- |
| Rechner ab „Ausgewogen“, Abhängigkeit erst nach dem Merge | Entschieden und gebaut: Nachtrag 2 |
| Planung als Gespräch mit Überarbeitung | Entschieden und gebaut: Nachtrag 1 |
| Gespräch mit dem Coding-CLI auf dem Rechner | offen seit ADR 0051 |

## Nachtrag 1, 01.12.2026: Plan überarbeiten, Sprints mit prüfbarem Ziel

### Anlass

Der Owner will einen Plan ansehen, ändern lassen und erst dann freigeben. Der Code vor diesem Nachtrag:

| Befund | Ursache |
| --- | --- |
| Der Plan ließ sich nur freigeben oder abbrechen | `workflow/engine.ts` kannte für `awaiting_acceptance` nur `approvePlanning` und `cancelWorkflow` |
| Tickets und Sprints entstehen vor der Freigabe | Der Planer ruft `task_create` je Ticket und `sprint_propose` je Sprint auf; beide schreiben sofort Zeilen in `tasks` (Status `backlog`) und `sprints` (Status `planned`). Die Freigabe legt nichts an: Sie macht den ersten Sprint aktiv und überträgt die Tickets als Issues |
| Ein zweiter Lauf der Planung verdoppelte Tickets | Nach beantworteten Rückfragen und nach einem Zeitlimit lief der Schritt „Planung“ erneut und legte alles noch einmal an. Dagegen stand nur die Bitte im Prompt, mit `tasks_list` zu prüfen |
| Ein Sprint konnte alles enthalten | `sprint_propose` prüfte Projekt, Backlog und Abnahmekriterien; kein Ziel, keine Zugehörigkeit zum Vorhaben, keine Abhängigkeiten, und ein Ticket ließ sich still in einen zweiten Sprint verschieben |
| Sprints derselben Sekunde hatten keine Reihenfolge | `created_at` zählt Sekunden, und nach ihm werden der erste und der nächste Sprint gewählt |
| Der Prompt verlangte, was nicht gespeichert wird | Der Planer sollte jedes Ticket nach neun Merkmalen klassifizieren; `task_create` nimmt davon nur eine Abweichung in vier Feldern an, den Rest leitet `classifyTask` ab |
| Vom Plan waren nur Zähler und Rohtext zu sehen | `GET /api/initiatives` lieferte Anzahlen je Art und die Antworten der Schritte |

### Entscheidung

**1. Der Entwurf sind die Zeilen selbst, und jeder neue Durchgang der Planung beginnt leer.** Zur Wahl standen (a) ein Plan als eigener Entwurf, aus dem erst die Freigabe Tickets und Sprints macht, und (b) das Aufräumen dessen, was der Planer angelegt und niemand angefasst hat, vor jedem neuen Lauf. Gewählt ist (b).

- (a) braucht eine zweite Darstellung derselben Sache: eine Entwurfsablage mit eigenen Kennungen für `parentId` und `dependsOn`, eine zweite Prüfung neben `createTask`, eine Übersetzung bei der Freigabe, die nach der Hälfte scheitern kann, und eine Migration in D1 samt Postgres-Stand. `tasks_list`, die Planansicht und der Planer müssten beide Welten lesen.
- (b) nutzt, was schon gilt: Ein Ticket im Backlog in einem geplanten Sprint startet nicht. Es bleibt ein Ort für die Prüfung, und die Planansicht liest vor und nach der Freigabe dieselben Zeilen.
- Der Preis von (b): Tickets eines nicht freigegebenen Plans stehen wie bisher im Backlog der Tafel, und ihre Kennungen wechseln mit jedem Durchgang. Darauf verweist nichts, weil Issues erst mit der Freigabe entstehen.
- (a) wird richtig, sobald die Tafel Entwürfe nicht zeigen soll oder zwei Fassungen eines Plans nebeneinander verglichen werden.

**2. Was verworfen wird, steht in `work/plan.ts` (`discardDraft`).** Tickets des Vorhabens, die ein Agent angelegt hat, die im Backlog stehen und weder Issue noch Gespräch, Lauf, Prüfung oder Freigabe haben; Epics, unter denen danach nichts mehr hängt; geplante Sprints eines Agenten, die danach leer sind. Was der Owner selbst angelegt, verschoben oder gestartet hat, bleibt mit seinem Epic und seinem Sprint. Alles in einer Transaktion.

**3. Verworfen wird beim Start des Schritts, nicht in einer Route.** Ein Schritt mit `redrafts` (heute „Planung“) räumt in `startStep` auf. Damit gilt die Zusage für jeden Weg zum zweiten Durchgang: Änderungswunsch, beantwortete Rückfragen, Neustart nach einem Zeitlimit. Der Planer erfährt im Prompt, wie viel verworfen wurde und dass bleibt, was `tasks_list` noch zeigt.

**4. Überarbeiten.** `POST /api/initiatives/:id/revise` nimmt im Zustand `awaiting_acceptance` einen Text von 10 bis 4.000 Zeichen und startet „Planung“ erneut. Die Änderungswünsche liegen neben den Artefakten (`planning_artifacts`, Art `change_request`, eine Fassung je Runde), ohne Migration; der Planer liest alle Runden und seinen vorigen Plan. Der Owner kann das beliebig oft tun. Freigegeben wird weiter nur mit `approve`.

**5. Ein Sprint hat ein Ziel und eine Stelle in der Reihenfolge.** `sprint_propose` verlangt ein Ziel in einem Satz (10 bis 200 Zeichen, eine Zeile), höchstens 20 Tickets, nur Stories und Tasks des eigenen Vorhabens, die in keinem Sprint liegen, und lehnt ab, wenn ein Ticket etwas braucht, das weder fertig ist noch in diesem oder einem schon vorgeschlagenen Sprint liegt. Sprints laufen in der Reihenfolge, in der sie vorgeschlagen werden; `created_at` steigt dafür je Projekt streng. Der Prompt des Planers nennt die Schnittregel: Jeder Sprint liefert etwas Prüfbares, Abhängigkeiten liegen früher, was nebeneinander laufen kann, steht im selben Sprint.

**6. Der Prompt verlangt keine Klassifizierung mehr.** Modellklasse, Reasoning und Prüftiefe leitet die Plattform ab; der Planer schreibt in die Beschreibung, was ein Ticket schwierig macht, und setzt `intelligence` nur für eine begründete Abweichung.

**7. Die Planansicht hat eine eigene Route.** `GET /api/initiatives/:id/plan` liefert Epics, Sprints in Reihenfolge mit Ziel und Tickets (Abnahmekriterien, Abhängigkeiten mit Titel), Tickets ohne Sprint und die Änderungswünsche. Nicht in `GET /api/initiatives`: Diese Liste liest das Office bei jedem Neuladen für alle Vorhaben.

**8. Das Gespräch zum Vorhaben ist ein Gespräch des Planers, das am Vorhaben hängt und kein Schritt ist.** `POST /api/initiatives/:id/conversation` findet oder öffnet es. Der Planer bekommt dort Wunsch, Stand und Plan in den Prompt (`planConversation`) und statt der schreibenden Werkzeuge `plan_revise`, das denselben Weg geht wie die Route. Er legt im Gespräch keine Tickets an: Den Entwurf schreibt nur der Planungsschritt, sonst gäbe es zwei Quellen für einen Plan.

### Verworfen

- **Der Planer ändert seinen Entwurf mit Werkzeugen** (`task_update`, `task_delete`, Sprint umbauen). Jeder Durchgang ist ein neues Gespräch ohne Erinnerung; ob das Ergebnis doppelt oder lückenhaft ist, hinge am Modell. Neu schreiben mit dem vorigen Plan vor Augen ist dieselbe Arbeit und per Bauart frei von Doppeln.
- **Eine Spalte für die Reihenfolge der Sprints.** Eine Migration für eine Eigenschaft, die `created_at` trägt, sobald es je Projekt nicht gleich sein kann.
- **Den Plan in `GET /api/initiatives` mitliefern.** Siehe 7.

### Offen

| Frage | Stand |
| --- | --- |
| Abbrechen einer Planung | Lässt den Entwurf im Backlog stehen, wie bisher. Ob „abbrechen“ ihn verwirft, ist eine Entscheidung des Owners |
| Passt ein Sprint in die Plätze? | `sprint_propose` prüft es nicht; die Ansicht zeigt, wie viele Tickets nebeneinander starten können |
| Entwürfe auf der Tafel | Tickets eines nicht freigegebenen Plans stehen im Backlog. Ein Kennzeichen oder Ausblenden wäre der kleine Schritt, (a) der große |
| Lauf mit echtem Modell | Die Abläufe sind mit gestellten Agentenläufen getestet (SQLite und Postgres). Wie gut der Planer nach den neuen Regeln schneidet und ob er im Gespräch `plan_revise` zur rechten Zeit ruft, zeigt erst ein Lauf auf dev |

## Nachtrag 2, 01.12.2026: Rechner ab „Ausgewogen“, Abhängigkeit erst nach dem Merge

Der Owner hat am 01.12.2026 beide offenen Fragen entschieden (Masterplan, E12 und E13).

1. **Die eigenen Rechner setzen ab „Ausgewogen“ um** (`AUTOMATIONS.local.from`). Das ist die Stufe, ab der ein Commit auf den Arbeitszweig des Tickets allein läuft: Was der Rechner gebaut und geprüft hat, wird committet, sein Prüflauf ist der Nachweis für diesen Commit. Der Pull Request folgt der Stufe wie jeder andere, wartet bei „Ausgewogen“ also auf den Owner. Bei „Manuell“ bleibt die Umsetzung in der Cloud, weil dort jeder Commit eine Freigabe braucht und der Nachweis des Rechners an einem nicht geschriebenen Commit hinge.
   - Grenze, unverändert aus Phase 1: Nach der Freigabe des Pull Requests führt der Entwickler in der Cloud das Gespräch des Schritts mit einem API-Modell zu Ende. Das sind wenige Aufrufe, aber nicht null.
   - Belegt durch `tests/node-implement.test.ts` („works on the machine from 'balanced' on“); auf dev noch nicht mit einem echten Ticket.
2. **Eine Abhängigkeit ist erfüllt, wenn ihr Ticket `done` ist**, also gemergt. Bisher genügte `qa`; das abhängige Ticket startete dann vom Ziel-Branch ohne den Code, auf dem es aufbaut. Unter „Maximal“ wartet ein abhängiges Ticket deshalb auf die Abnahme des Owners; Tickets ohne diese Abhängigkeit laufen weiter. Verworfen: das abhängige Ticket auf dem Branch des Vorgängers aufbauen. Gestapelte Branches verlangen bei jeder Nacharbeit am Vorgänger einen Rebase und machen den Merge von der Reihenfolge abhängig.

## Nachtrag 3, 01.12.2026: Die Plattform sagt, ob eine Kopplung gilt; ein Befehl für den Arbeitsplatz

Anlass: Der Owner entfernte im Office beide Arbeitsplätze seines Laptops. Auf dem Laptop meldete `node join` weiter „schon gekoppelt“. Entfernen widerruft den Rechner auf der Plattform; Schlüssel und Profil bleiben auf dem Rechner, und die CLI entschied allein nach diesen Dateien. Der Ausweg `--replace` stand nur in der Fehlermeldung.

1. **Der Rechner fragt die Plattform.** `POST /api/nodes/state` (öffentlich, höchstens acht IDs, gedrosselt wie das Koppeln) antwortet je ID mit `active` oder `removed`, sonst nichts. Eine ID ist eine zufällige UUID, nennt keinen Mandanten und öffnet nichts. Verworfen: eine mit dem Geräteschlüssel signierte Abfrage. Sie verlangte die Passphrase einer Identität, die es vielleicht nicht mehr gibt.
2. **Was die Plattform nicht mehr kennt, zählt nicht.** `identityPlan` (`tooling/cli/src/commands/node-identity.ts`) behält von den Identitäten eines Rechners die eine gültige (von mehreren die mit einer Anmeldung), nennt überzählige und räumt entfernte weg. Ohne Antwort der Plattform gelten die Dateien, wie zuvor. `--replace` entfällt.
3. **Anmeldungen überleben das Neukoppeln**, wenn die neue Passphrase dieselbe ist: Sie sind mit der Passphrase verschlüsselt, nicht mit dem Geräteschlüssel. Mit einer anderen Passphrase bleiben sie zu und werden gelöscht.
4. **Ein Befehl:** `pnpm ugur node up` startet Docker, koppelt (oder koppelt neu), meldet ein Coding-CLI an und verbindet. Derselbe Befehl nach jedem Neustart. `setup` übergibt an ihn, `doctor` und `node status` zeigen den Zustand aus derselben Quelle, das Office nennt an jedem fehlenden Punkt diesen Befehl. `node join` und `node start` bleiben als ältere Namen.
5. **Ein laufender Agent hört auf**, wenn sein Arbeitsplatz entfernt wird: sofort bei der Nachricht der Plattform, sonst nach wenigen abgewiesenen Verbindungen und einer Nachfrage. Vorher versuchte er es endlos weiter.
6. Löschen unter Windows: Schlüssel, Profil und Anmeldung sind für das eigene Konto nur lesbar; `removeProtected` holt sich das Recht vor dem Löschen. Ohne das blieben die Dateien liegen, auch beim alten `--replace`.

Belegt durch `tests/node-cli-connection.test.ts` und `tests/node-link.test.ts`. **Nicht belegt:** ein Durchlauf von `node up` in einem echten Terminal (Passphrase und Browser des Owners).
