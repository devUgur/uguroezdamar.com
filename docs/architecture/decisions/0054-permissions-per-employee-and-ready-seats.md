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

`AUTOMATIONS` im Katalog nennt, was die Plattform ab welcher Stufe selbst tut: Umsetzung auf den eigenen Rechnern ab „Hoch“, Merge nach bestandener Prüfung ab „Maximal“. `nodes/implement.ts` und `workflow/complete.ts` lesen die Schwelle von dort, `GET /api/policies` liefert sie, und die Oberfläche zeigt sie neben den Aktionsklassen. Die Schwellen selbst sind unverändert.

### 3. Ein Ereignis nennt seinen Arbeitsplatz

`emit()` liest den Platz aus dem Gespräch des Ereignisses und gibt ihn mit (`seatId`), ebenso der Live-Text. Das Office ordnet danach zu; seine Listen bleiben für Ereignisse ohne Angabe. Der Platz wird nicht gespeichert: er steht am Gespräch. Der Entwickler eines Rechners antwortet unter seinem Namen. Im Office bleibt ein Entwickler für Gespräch, Verlauf, Berechtigungen und Einstellungen an seinem Platz; nur das Profil der Rolle ist eine eigene Ansicht.

Unverändert bleibt, dass ein Gespräch in der Cloud geführt wird und Arbeit auf dem Rechner als Ticket läuft (ADR 0051). Das Gespräch direkt mit dem Coding-CLI auf dem Rechner ist der nächste Schritt (Masterplan, Abschnitt 0).

### 4. Arbeitsbereit ist mehr als verbunden

`GET /api/seats` liefert je Platz `readiness`: `ready`, `working`, `waiting`, `blocked` oder `offline`, mit den Gründen `offline`, `silent` (kein Lebenszeichen seit zwölf Minuten), `no_containers`, `no_coder`, `coder_paused`. Es sind dieselben Bedingungen, die der Verteiler prüft. Ein Platz ohne Verbindung sagt nur das: Was er früher über Docker und seine CLIs meldete, ist alt.

- Der Rechner meldet seinen Namen mit jedem Lebenszeichen. Gleicher Name und gleiche Hardware heißen: derselbe Computer, zweimal gekoppelt (`sameMachineAs`). Ein Agent von vor dieser Änderung nennt keinen Namen; dann genügt gleiche Hardware bis aufs Byte für „vermutlich“.
- `node join` und `node pair` lehnen eine zweite Identität auf einem gekoppelten Gerät ab. `--replace` ist für einen im Office entfernten Arbeitsplatz und verlangt, dass der alte Agent steht.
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
| Umsetzung auf den Rechnern schon ab „Ausgewogen“? | Commit und Pull Request vom Rechner laufen seit Phase 1 durch `decide()`; die Schwelle „Hoch“ stammt aus der Zeit davor. Ab „Ausgewogen“ würde der Commit allein laufen und der Pull Request auf den Owner warten. Entscheidung des Owners (Masterplan, E12) |
| Wann gilt eine Abhängigkeit als erfüllt? | Heute bei `done` oder `qa`; ein abhängiges Ticket startet dann vom Ziel-Branch ohne den noch nicht gemergten Code. Für Arbeit nebeneinander wäre `done` richtig, hält aber unter „Maximal“ jeden Sprint bis zur Abnahme an (E13) |
| Planung als Gespräch mit Überarbeitung | Der Plan lässt sich nur freigeben oder abbrechen; die Tickets entstehen vor der Freigabe. Nächster Schritt im Masterplan |
| Gespräch mit dem Coding-CLI auf dem Rechner | offen seit ADR 0051 |
