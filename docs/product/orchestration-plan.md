# Orchestrierung: ein Assistent, Rollen als Spezialisten, Abläufe aus festen Bausteinen

- **Stand:** 03.12.2026; O1 gebaut (Abschnitt 5a), O2 bis O9 offen
- **Anlass:** Wunsch des Owners vom 03.12.2026 (Abschnitt 1), Untersuchung aller Abläufe in `apps/api` am selben Tag
- **Baut auf:** [Flow-Plan](flow-plan.md) K1–K4 (gebaut), ADR 0059 (Ziel, Vorhaben, Sprints), [So arbeiten die Agenten](../architecture/agents-operating-model.md)
- **Ersetzt:** K5 im Flow-Plan geht in O2 auf; K7 und K8 bleiben dort und werden hier eingeordnet

## 1. Der Wunsch

Der Owner will mit Leichtigkeit auch große Projekte bauen. Dafür nennt er sieben Wünsche:

1. Die Agenten teilen die Arbeit auf, delegieren und stimmen sich ab, für jedes Projekt gleich und ohne feste Muster je Projekt.
2. Jede Antwort jedes Agenten endet mit den Schritten, die wirklich passen, nicht immer fünf.
3. Ein Klick führt aus, was er verspricht.
4. Statt eines „Chefs“ gibt es vielleicht einen direkten Assistenten.
5. Jeder Agent bekommt eigene Skills, die man installieren kann.
6. Ein UI/UX-Designer entwirft Wireframes und Designs, eingebunden in die Planung.
7. Der Ablauf ist gut getaktet, mit festen Bestandteilen, die immer gesetzt sind.

## 2. Was heute da ist

**Abläufe.** Es gibt vier Arten (`apps/api/src/workflow/flows.ts`):

| Ablauf | Schritte | Wer |
| --- | --- | --- |
| `onboarding` | Ziel | Product Owner |
| `planning` | Aufnahme, dann Plan | Chef, dann Product Owner |
| `delivery` | Umsetzung, dann Prüfung | Entwickler, dann Reviewer |
| `review` | Rückblick nach dem Sprint | Product Owner |

Jeder Schritt ist ein eigener Thread. Ein Cron alle 15 Minuten setzt Hängengebliebenes fort.

**Die Kette, wie sie läuft:**

| Übergang | Heute |
| --- | --- |
| Ziel → Vorhaben | **manuell**. Ein freigegebenes Ziel startet nichts |
| Vorhaben → Plan | automatisch |
| Plan → Sprint | Freigabe durch Ugur, dann automatisch: höchstens 20 Issues, erster Sprint startet |
| Sprint → Tickets → Umsetzung → Prüfung | automatisch |
| Prüfung → Merge | nur bei Autonomie „Maximal“ automatisch, sonst Abnahme durch Ugur |
| Sprint-Ende → Rückblick → nächster Sprint | automatisch, solange der Rückblick nichts ändern will |
| Nach dem letzten Sprint | nichts |

**Rollen.** Nur vier Rollen haben einen Schritt im Ablauf:

- **Mit Schritt:** Chef (Aufnahme, Standard im Gespräch), Product Owner (Ziel, Plan, Rückblick), Entwickler (Umsetzung), Reviewer (Prüfung).
- **Ohne Schritt seit 29.11.2026:** Tech Lead, Scrum Master und DevOps. Ihre Regeln trägt der Planer als Skills. Ein Ticket mit `role: "devops"` landet trotzdem beim Entwickler (`workflow/steps.ts`).

**Skills.**

- Markdown-Dateien unter `apps/api/definitions/skills/`, beim Build kompiliert.
- Gewählt nur nach Rolle, Schritt und Projektprofil.
- Nur in Ablaufschritten, nicht in Gesprächen.
- Installieren zur Laufzeit geht nicht. Je Agent zuschaltbar sind nur MCP-Werkzeugserver.

**Delegation.**

- Ein Werkzeug „gib das an Rolle X“ gibt es nicht.
- Der Chef erreicht andere Rollen nur über `initiative_start`, also über eine Planung.
- `agent_handoff` ist eine Anzeige, kein Mechanismus.

**Auswahl unter Antworten (K4, seit heute vollständig).**

- Jeder Agent kann sie in jedem Gespräch anbieten, nicht nur der Chef.
- Die Plattform prüft jede Aktion gegen die Daten und merkt sich, worauf sie zeigt.
- Je Klick gibt es drei Wirkungen, und die Karte nennt sie vorher:
  - **startet sofort:** Ziel erarbeiten, Ticket als Team-Lieferung, Sprint;
  - **öffnet die Stelle:** Rückfragen, Abnahme, Ticket, Freigaben, Autonomie, Neues Vorhaben;
  - **geht als Antwort an den Agenten:** alles ohne Aktion.

## 3. Die Lücken, nach Gewicht

1. **Keine Delegation.** Rollen sind nur als fest verdrahtete Schritte erreichbar. Wer im Gespräch „bau das“ sagt, bekommt die Arbeit vom gerade angesprochenen Agenten, egal wofür er da ist. So hat der Chef am 03.12.2026 `PRODUCT.md` selbst geschrieben und direkt auf `dev` committet, statt den Product Owner zu beauftragen.
2. **Abläufe sind Code.** Engine und Schrittstart verzweigen nach Ablauf- und Schrittnamen (`engine.ts`, `steps.ts`). Ein neuer Schritt oder eine neue Rolle braucht Änderungen an der Engine. Es gibt keine parallelen Schritte und keine Unterabläufe.
3. **Kein oberes Ende.**
   - Meilensteine fehlen.
   - Nach dem Ziel geht es nicht automatisch in die Planung.
   - Nach dem letzten Sprint folgt kein nächstes Vorhaben (Z5–Z7, K8).
4. **Ugur bremst überall.**
   - Die Autonomie steht standardmäßig auf „Manuell“.
   - Abhängige Tickets warten auf seine Abnahme.
   - Eine einzige wartende Lieferung friert den ganzen Sprint ein.
   - Je Projekt läuft nur ein Sprint gleichzeitig.
5. **Der Plan ist ein einziger Durchgang.** Der Product Owner spielt Product Owner, Tech Lead und Scrum Master zugleich. Recherche, Design und Architektur haben keinen eigenen Schritt und keine eigene Übergabe.
6. **Ergebnisse sind nur Text.** Für Wireframes und Designs gibt es keinen Ort.
7. **Skills sind statisch.** Es gibt kein Installieren, keine Version je Agent, und Gespräche haben keine Skills.

## 4. Zielbild

### 4.1 Ein Assistent vorn, Spezialisten dahinter

Der Chef wird zum **Assistenten**: Ugurs einziger Ansprechpartner, wenn er niemanden gezielt anspricht.

- **Was er tut:** Er versteht den Wunsch, liest das Lagebild und entscheidet, wer es macht. Er antwortet immer mit einer Auswahl.
- **Was er nicht tut:** Er schreibt selbst keinen Code und keine Produktdokumente.
- **Seine Werkzeuge:** lesen, Lagebild, Auswahl, `delegate`, Rückfragen.
- **Repository-Schreibrechte:** nimmt ihm die Rollendefinition, die Policy muss das nicht tun.

**Entschieden am 03.12.2026 (OR1, OR2):**

- **Name:** „Assistent“ im Büro, im Chat und in der Organisation. Die interne ID bleibt `chef`, damit Verläufe, Gedächtnis und Kosten weiter zugeordnet sind. Figur und Raum „Leitung“ bleiben.
- **Nur lesen und delegieren:** lesen, Lagebild, Auswahl, `delegate`, Rückfragen. Kein Commit, kein Pull Request, keine Projektanlage.
- **Wohin seine bisherigen Schreibwerkzeuge gehen:**
  - Der Eingangsschritt der Planung bleibt beim Assistenten, er schreibt nur Notizen.
  - `/run` startet ohne Angabe die Team-Lieferung beim Entwickler.
  - Commits und Pull Requests im Plattform-Repository macht der Entwickler.
  - `project_register`, `repo_create` und Vorschauen gehören DevOps.

Jeder andere Agent bleibt direkt ansprechbar (Klick auf die Figur) und antwortet ebenfalls mit Auswahl. Spricht Ugur den Entwickler an und es geht um Planung, bietet der Entwickler „An den Product Owner geben“ als Option an.

### 4.2 Delegation als ein Werkzeug

`delegate({ role, auftrag, projekt, bezug? })` ist für alle Rollen da. Was es startet, hängt von der Rolle ab:

| Rolle | `delegate` startet |
| --- | --- |
| Product Owner | Ziel oder Planung |
| Entwickler | Schnellauftrag oder Team-Ticket (siehe unten) |
| Reviewer | Prüfung |
| DevOps | Projekt registrieren, Repository anlegen, Vorschau |
| Tech Lead, Scrum Master, Designer (bis O4) | Delegation als Gespräch |

**Entschieden am 03.12.2026:**

- **Wo `delegate` gilt:** in Gesprächen, für jede Rolle. Schritte eines Ablaufs delegieren nicht; dort bestimmt der Ablauf, wer weitermacht.
- **Delegation als Gespräch:** Für eine Rolle ohne eigenen Ablauf öffnet `delegate` ein Gespräch mit dem Auftrag. Ihre Antwort kommt als Rückmeldung in das Gespräch zurück, aus dem delegiert wurde. Bekommt die Rolle später einen Ablauf (der Designer mit O4), startet `delegate` diesen.
- **Was der Aufrufer bekommt:** Er wartet nicht. Er bekommt die ID zurück und bietet als Auswahl „Verlauf ansehen“ an.
- **Wer die Übergabe sieht:** In beiden Gesprächen steht „Assistent → Entwickler: Login reparieren“, und in der Welt geht die Figur hin.
- **Was die Plattform verhindert:** Delegation an sich selbst, Schleifen und Ketten über mehr als drei Stufen.
- **Freigabe:** Delegieren selbst braucht keine. Was der Auftrag dann tut, folgt Autonomie und Policy wie sonst.

**Rückmeldungen im Gespräch.** Die Plattform schreibt sie ohne Modell in das Gespräch, aus dem delegiert wurde, jeweils mit Auswahl:

| Moment | Auswahl |
| --- | --- |
| Übernommen | Verlauf ansehen |
| Rückfragen | Beantworten |
| Wartet auf dich (etwa: Plan liegt bereit) | Plan ansehen · Freigeben · Ändern lassen |
| Hängt | Erneut versuchen · Ansehen · Abbrechen |
| Fertig | nächster Schritt aus dem Lagebild |

Die Glocke im Büro meldet „wartet auf dich“ auch aus delegierter Arbeit.

**Schnellauftrag.** Für kleine Änderungen gibt es einen eigenen Ablauf neben der Team-Lieferung:

- **Wer:** nur der Entwickler, ohne Reviewer.
- **Tor:** Pull Request mit grüner Prüfung.
- **Ende:** immer Ugurs Abnahme, nie ein Merge nach Autonomie.
- **Grenze:** Die Plattform prüft höchstens drei geänderte Dateien und keine geschützten Dateien. Ist der Pull Request größer, wartet sie auf Ugur: „Größer als ein Schnellauftrag. Als Team-Ticket mit Review weiter?“
- **Wahl:** Der Assistent bietet Schnellauftrag und Team-Ticket in seiner Auswahl an und empfiehlt eines.

### 4.3 Abläufe aus festen Bausteinen

Ein Ablauf ist eine Liste von Bausteinen in einer Datei unter `apps/api/definitions/flows/`, wie heute Rollen und Skills. Er steht nicht mehr als Code in der Engine.

**Jeder Baustein beschreibt sich selbst:**

- **Rolle:** wer ihn ausführt;
- **Eingänge:** welche Ergebnisse er liest;
- **Ergebnis:** was er liefert (Artefaktart);
- **Tor:** wann es weitergeht (automatisch, Rückfragen beantwortet, Freigabe durch Ugur, grüne Prüfung);
- **Parallelität:** ob er neben anderen laufen darf.

Die Engine kennt nur diese Eigenschaften, keine Namen.

**Die festen Bausteine, immer in dieser Reihenfolge:**

| # | Baustein | Rolle | Ergebnis | Tor |
| --- | --- | --- | --- | --- |
| 1 | Strukturprüfung (K7) | Tech Lead | Lückenliste als Tickets | automatisch |
| 2 | Ziel | Product Owner | `PRODUCT.md` mit Meilensteinen | Freigabe |
| 3 | Vorhaben wählen | Product Owner | nächstes Vorhaben aus dem Meilenstein (K8) | automatisch ab „Hoch“, sonst Auswahl |
| 4 | Recherche | Product Owner | Fragen, Annahmen, Rückfragen an Ugur | Rückfragen beantwortet |
| 5 | Entwurf | **Designer** | Nutzerfluss, Wireframes, Bildschirme | Freigabe, nur bei Vorhaben mit Oberfläche |
| 6 | Architektur | Tech Lead | Schnitt, Schnittstellen, Datenmodell, Risiken | automatisch, Freigabe bei neuer Abhängigkeit |
| 7 | Plan | Product Owner | Sprints und Tickets mit Rolle, Abhängigkeiten, Bereich | Freigabe |
| 8 | Sprint | Engine (kein Modell) | Tickets laufen nach Abhängigkeit und Kapazität | automatisch |
| 9 | Lieferung je Ticket | Rolle des Tickets, dann Reviewer | PR mit grüner Prüfung | Abnahme oder Merge nach Autonomie |
| 10 | Rückblick | Product Owner | Plananpassung | automatisch, Freigabe bei Änderung |
| 11 | Meilenstein fertig | Assistent | Bericht an Ugur, weiter mit 3 | automatisch |

**Wie die Bausteine je Vorhaben sitzen:**

- **Fest gesetzt** sind 2, 7, 9 und 10: Kein Vorhaben überspringt sie.
- **Je Vorhaben zuschaltbar** sind 4, 5 und 6. Der Product Owner entscheidet beim Wählen des Vorhabens, ob es Oberfläche, Architektur oder Recherche braucht, und die Entscheidung steht im Plan.
- **Für kleine Vorhaben (Bugfix, Text)** gibt es die Kurzform 3 → 7 → 9.

### 4.4 Skalierung für große Projekte

**Bereiche statt eines einzigen Sprints.**

- Der Plan teilt Tickets Bereichen zu (heute schon `area`).
- Je Bereich darf ein Sprint laufen, jeweils mit eigener Kapazität.
- Beispiele für Bereiche: Frontend, API, Infrastruktur.

**Kein Einfrieren.** Eine wartende Lieferung blockiert nur Tickets, die von ihr abhängen, nicht den ganzen Sprint.

**Abhängigkeit erfüllt bei grüner Prüfung.**

- Ein Folgeticket startet auf dem Zweig des Vorgängers, sobald dessen Prüfung grün ist, nicht erst nach dem Merge.
- Vor dem Merge baut die Engine die Kette in Reihenfolge neu auf.

**Große Pläne in Wellen.**

- Statt 60 Tickets auf einmal plant der Product Owner den ersten Sprint fein und die folgenden grob.
- Jeder Rückblick verfeinert den nächsten.
- Das spart Tokens und hält Pläne aktuell.

**Plätze (K9).** Mehrere Entwickler in der Cloud und auf Rechnern. Die Engine verteilt nach Bereich und freiem Platz.

### 4.5 Skills, die man installiert

> **Stand 04.12.2026:** Ausgearbeitet in [ADR 0068](../architecture/decisions/0068-installed-skills.md). Statt einer Tabelle `agent_skills` sind es vier (Quelle, Version, Installation, Schalter je Schritt), und die Quelle ist jede öffentliche GitHub-URL, skills.sh oder ein `npx skills add`-Befehl.

- **Katalog.**
  - Die heutigen Skills aus `definitions/skills/` bleiben die eingebauten.
  - Dazu kommen installierte Skills: eine Tabelle `agent_skills` mit Skill, Version, Quelle (Repository plus fester Commit), Agent und Projekt (leer heißt alle).
  - AGENTS.md verlangt für Skills einen geprüften, festen Stand. Deshalb wird nie automatisch aktualisiert.
- **Installieren.**
  - Im Office unter *Mitarbeiter → Profil → Skills*.
  - Es gibt drei Quellen:
    - der eigene Katalog im Repository;
    - eine Git-URL mit Commit;
    - ein Skill, den ein Agent selbst vorschlägt.
  - Ein vorgeschlagener Skill erscheint als Auswahl: „Skill ‚Accessibility-Check‘ für den Designer installieren?“.
  - Installieren ist eine Freigabe, keine stille Änderung.
- **Laden.**
  - Wie heute nach Rolle, Schritt und Profil, zusätzlich nach Agent.
  - Im Prompt steht von jedem Skill zuerst nur eine Zeile, also Name und Wann. Den vollen Text lädt der Agent mit einem Werkzeug `skill_read`, wenn er ihn braucht. So bleiben Prompts klein, auch bei vielen installierten Skills.
- **Auch in Gesprächen.** Die Kurzzeilen stehen auch im Gesprächsprompt. Heute sind Skills dort unsichtbar.

### 4.6 Designer

- **Rolle:**
  - `definitions/agents/designer/AGENT.md`;
  - Modell `planner-strong`, für Bilder ein Modell mit Bildausgabe, sobald der Router eines führt;
  - Werkzeuge: lesen, `design_submit`, `ask_owner`, Lagebild, Auswahl.
- **Ergebnis:** eine neue Artefaktart `design`.
  - **Text:** Nutzerfluss, Bildschirme, Zustände (leer, Laden, Fehler), Komponenten aus dem Design-System des Projekts.
  - **Wireframes:** als HTML mit den Tokens des Projekts, gerendert in einer Vorschau im Office.
  - **Ablage:** zusätzlich als Datei `docs/design/<vorhaben>.md` im Pull Request des Vorhabens, damit es versioniert neben dem Code liegt.
- **Skills:**
  - Design-System des Projekts lesen;
  - Barrierefreiheit;
  - Wireframe-Konventionen;
  - Formulare und leere Zustände.
- **In der Planung:**
  - Baustein 5 liegt vor Architektur und Plan.
  - Der Plan verweist je Ticket auf den Bildschirm, den es baut.
  - Der Reviewer prüft gegen den Entwurf.
- **Im Büro:** ein eigener Platz und eine eigene Figur.

### 4.7 Takt

Ein fester Takt macht den Fortschritt vorhersehbar, ohne dass Ugur ihn anstoßen muss:

- **Ereignisgetrieben.** Jeder Baustein startet den nächsten, sobald sein Tor offen ist. Das gibt es heute schon für Plan → Sprint → Lieferung.
- **Cron als Wecker, nicht als Motor.** Er setzt nur Hängengebliebenes fort, wie heute alle 15 Minuten.
- **Tagesbericht.** Einmal am Tag schreibt der Assistent je Projekt einen Bericht. Er wird ohne Modell aus dem Lagebild erzeugt, nur die Zusammenfassung kommt vom günstigen Modell. Inhalt:
  - was fertig wurde;
  - was wartet;
  - was als Nächstes kommt.
- **Bündeln.** Freigaben und Abnahmen, die zur selben Zeit anfallen, kommen als eine Karte (K6).

## 5. Schritte

Jeder Schritt ist für sich lieferbar und ändert nur, was er nennt.

| # | Schritt | Inhalt | Abhängig von |
| --- | --- | --- | --- |
| **O1** | **Bausteine als Daten** | Ablaufdefinitionen als Dateien. Die Engine liest Rolle, Eingänge, Ergebnis, Tor und Parallelität statt Namen. Die vier heutigen Abläufe werden ohne Verhaltensänderung umgeschrieben; die bestehenden Workflow-Tests sind der Beweis | – |
| **O2** | **Assistent und `delegate`** | Chef → Assistent (Name, nur lesen und delegieren, Schreibwerkzeuge an Entwickler und DevOps); `delegate` in Gesprächen für alle Rollen, Delegation als Gespräch für Rollen ohne Ablauf; Rückmeldungen mit Auswahl und Glocke; Ablauf „Schnellauftrag“; sichtbare Übergabe im Gespräch und in der Welt. Ersetzt K5. Entschieden am 03.12.2026, siehe 4.1 und 4.2; gebaut, siehe 5b | O1 |
| **O3** | **Rolle je Ticket** | `tasks.role` wird zur Zuweisung: DevOps-Tickets an DevOps, Design-Tickets an den Designer, Rest an den Entwickler. Der Reviewer bleibt für alle. Gebaut, siehe 5c (der Designer folgt mit O4) | O1 |
| **O4** | **Designer** | Rolle, Artefaktart `design`, Vorschau im Office, Baustein „Entwurf“ zuschaltbar. Gebaut, siehe 5d | O1, O3 |
| **O5** | **Planung in Bausteinen** | Recherche, Entwurf und Architektur als eigene, zuschaltbare Bausteine; Tech Lead im Ablauf; Plan in Wellen | O1, O4 |
| **O6** | **Oberes Ende** | Meilensteine in `PRODUCT.md`, Ziel → Vorhaben, nächstes Vorhaben nach dem Rückblick (K8), Bericht beim fertigen Meilenstein | O5 |
| **O7** | **Skills installieren** | Tabelle, Office-Ansicht, Kurzzeilen plus `skill_read`, Skills in Gesprächen, Vorschlag durch Agenten als Auswahl. In fünf Schritten O7a bis O7e nach [ADR 0068](../architecture/decisions/0068-installed-skills.md); O7a (Import) gebaut, siehe 5e | – |
| **O8** | **Skalierung** | Sprint je Bereich, kein Einfrieren, Abhängigkeit bei grüner Prüfung, Plätze (K9) | O1, Entscheidung FL3 |
| **O9** | **Takt** | Tagesbericht, gebündelte Freigaben (K6) | O6, Entscheidung FL1 |

**Nachtrag 04.12.2026:** Der [Autopilot (ADR 0067)](../architecture/decisions/0067-autopilot.md) schließt die Kette für Projekte, in denen er an ist.
- **Was er übernimmt:** die Übergänge „Ziel → Vorhaben“ und „nach dem letzten Sprint → nächstes Vorhaben“ (Teil von O6). Dazu die Tore Ziel, Entwurf, Plan und Rückblick, die sonst auf Ugur warten.
- **Was offen bleibt:** Meilensteine als Daten (Z5), Bericht beim fertigen Meilenstein, Tagesbericht und gebündelte Freigaben (O9).

**Reihenfolge:**

1. O1 zuerst. Ohne Bausteine als Daten wird jeder weitere Schritt eine Sonderregel in der Engine.
2. Dann O2 und O3: Sie machen die Rollen sichtbar und richtig zugewiesen.
3. O4 und O5 bringen Design und Architektur in die Planung.
4. O6 schließt die Kette nach oben.
5. O7 ist unabhängig und kann parallel laufen.
6. O8 und O9 kommen, wenn die Kette steht und ein Projekt sie wirklich auslastet.

## 5a. Stand O1 (03.12.2026)

Die vier Abläufe liegen als Dateien unter `apps/api/definitions/flows/<ablauf>/`. `pnpm --filter @ugur/api definitions` übersetzt sie wie Rollen und Skills nach `src/definitions.generated.ts`.

**`FLOW.md` beschreibt den Ablauf:**

| Feld | Bedeutung |
| --- | --- |
| `order` | Platz in der Kette |
| `on` | `ticket` oder `initiative` |
| `finish` | was nach dem letzten Schritt geschieht: `owner` (Ugur nimmt ab), `autonomy` (Merge nach Autonomie, sonst Ugur), `empty-patch` (ein leerer Rückblick lässt den Plan weiterlaufen) |
| `subject`, `draft`, `changes` | Wörter für Prompt und Meldungen |

Der Text darunter sagt der Rolle, was zu tun ist, wenn Ugur das Ergebnis zurückschickt.

**Je Schritt `<n>-<name>.md`:**

| Feld | Bedeutung |
| --- | --- |
| `role` | wer den Schritt ausführt |
| `produces` | das Ergebnis, siehe unten |
| `reads` | `goal`, `capacity`, `product-template`, `own-round`, `sprint-report` |
| `brief` | welcher Teil des Projektprofils |
| `redrafts` | `true`, wenn jeder Durchgang den Plan neu schreibt |

Darunter steht die Anweisung.

**Was die Engine aus `produces` macht:**

| `produces` | Was die Engine tut |
| --- | --- |
| `code` | Rechner oder Cloud. Pull Request und grüne Prüfung sind das Tor; nächste Runde auf demselben Branch |
| `verdict` | unabhängige Prüfung. Nacharbeit geht an den `code`-Schritt |
| `notes`, `plan`, `goal`, `patch` | Artefakt für Ugur. Offene Rückfragen halten den Ablauf an. `plan`, `goal` und `patch` dürfen auf einem Rechner laufen |

**Verhalten unverändert.** Die bestehenden Workflow-Tests laufen ohne Änderung, auf SQLite und auf Postgres. Ausnahme ist nur eine Anzeige: Das Profil eines Mitarbeiters listet seine Abläufe jetzt in der Reihenfolge der Kette (Ziel, Planung, Rückblick) statt in der Reihenfolge, in der der Code sie aufzählte.

**Was die Prüfung abfängt.** Der Compiler lehnt eine Ablaufdatei ab, wenn:
- die Rolle unbekannt ist;
- ein Ergebnis nicht zum Ablauf passt (Code in einer Planung, ein Plan an einem Ticket);
- ein Urteil ohne vorangehenden Code-Schritt steht;
- die Nummerierung Lücken hat;
- Eingänge unbekannt sind.

`tests/workflow-blocks.test.ts` prüft das. Derselbe Test stellt sicher, dass `engine.ts`, `steps.ts` und `scorers.ts` keinen Schritt mehr beim Namen vergleichen. Die alte Engine hatte 13 solche Stellen.

**Noch nicht in O1:**
- **Parallelität:** Eigenschaft und Engine kommen mit O8, sobald ein Ablauf sie braucht.
- **Endpunkte, die zu genau einem Ablauf gehören,** prüfen weiter dessen Namen: Plan freigeben, Rückblick annehmen, Ticket abnehmen. Ebenso die Stellen, die einen bestimmten Ablauf starten, etwa der Rückblick nach dem Sprint.
- **Planungsschritt:** Er schreibt seine Anweisung weiter in einer Zeile, damit der Prompt wörtlich gleich bleibt.

## 5b. Stand O2 (03.12.2026)

**Assistent.** Der Chef heißt im Büro „Assistent“; die interne ID bleibt `chef` (Migration `0061`). Er liest, nutzt Lagebild und Auswahl, fragt nach und gibt weiter. Schreibwerkzeuge haben nur noch Entwickler und DevOps. Ein Ticket ohne zugewiesenen Agenten startet die Team-Lieferung. Kein Agent committet direkt auf `dev`.

**Schnellauftrag.** Ablauf `quick` unter `definitions/flows/quick/` mit `max-files: 3`. Die Engine prüft Dateizahl und geschützte Dateien nach dem Code-Schritt. Ist der Pull Request zu groß, wartet sie mit `TOO_BIG` auf Ugur; `POST /api/tasks/:id/delivery/team` führt ihn als Team-Ticket zum Reviewer weiter, ohne neu zu bauen.

**`delegate`.** Das Werkzeug steht in jedem Gespräch, nicht im Plangespräch und nicht in einem Schritt (`work/delegation.ts`):

| Rolle | `delegate` startet |
| --- | --- |
| Product Owner | Vorhaben mit Planung |
| Entwickler | Schnellauftrag (`quick: true`) oder Team-Ticket, aus einem bereiten oder einem neuen Ticket |
| Reviewer | Prüfung eines Tickets im Review |
| alle anderen, auch DevOps | ein Gespräch mit dem Auftrag |

Jede Übergabe steht in der Tabelle `delegations` (Migration `0060`) mit Stufe und Kette. Die Plattform lehnt ab: an sich selbst, mehr als drei Stufen, zurück an eine Rolle der Kette. In der Welt sagt die Figur „Übernimm bitte: …“ (`agent_handoff`, Phase `delegation`).

**Rückmeldungen** (`work/delegation-report.ts`). Die Plattform schreibt sie ohne Modell in das Gespräch, aus dem delegiert wurde, über `AgentRuntimePort.notice`. Läuft dort gerade ein Lauf, wartet die Meldung und folgt seiner Antwort. Jeder Moment wird einmal gesagt (`last_moment`).

| Moment | Woher | Auswahl |
| --- | --- | --- |
| Übernommen | nach der Übergabe | Verlauf ansehen |
| Rückfragen, Freigabe | Ablauf wartet | Beantworten · Freigaben öffnen |
| Wartet auf dich | Plan oder Ticket fertig | Plan ansehen · Freigeben · Ändern lassen, oder Abnehmen |
| Hängt | Ablauf hängt, Schnellauftrag zu groß | Erneut versuchen · Ansehen · Abbrechen, oder Als Team-Ticket weiter |
| Fertig | Ablauf fertig, Gespräch antwortet | nächster Schritt aus dem Lagebild, Gespräch öffnen |

Die Auswahlen `conversation`, `retry`, `cancel`, `team` und `approve_plan` setzt nur die Plattform (`PLATFORM_KINDS`); ein Agent kann sie nicht anbieten.

**Glocke.** Antworten delegierter Gespräche zählen in „Wartet auf dich“, bis Ugur das Gespräch öffnet, aus dem delegiert wurde (`GET /api/delegations/unread`). Delegierte Abläufe stehen dort ohnehin, mit ihren Freigaben, Plänen und Tickets.

**Tests:** `tests/delegation.test.ts`, `tests/quick-job.test.ts`.

## 5c. Stand O3 (03.12.2026)

**Wer baut.** Der Code-Schritt von Team-Lieferung und Schnellauftrag geht an die Rolle des Tickets, wenn sie baut (`BUILDERS` in `workflow/flows.ts`: Entwickler und DevOps); sonst an den Entwickler. Alle anderen Schritte bleiben bei der Rolle ihres Bausteins, die Prüfung also beim Reviewer. Nacharbeit nach der Prüfung geht wieder an die Rolle des Tickets.

**Woher die Rolle kommt.**
- Der Planer setzt sie je Ticket (`developer` oder `devops`).
- Wählt Ugur im Ticket unter „Zuständig“ Entwickler oder DevOps, wird das auch die Rolle des Tickets. Ohne Zuständigen zeigt das Ticket seine geplante Rolle als „DevOps (geplant)“.
- `delegate` an DevOps mit `ticket` oder `quick` legt ein DevOps-Ticket an oder übernimmt eines und startet den Ablauf; ohne beides bekommt DevOps ein Gespräch.

**DevOps baut** wie der Entwickler: `repo_commit_files` und `repo_open_pull_request`, Modell `coder`, Tagesbudget 1 $ (Migration `0064`, nur wo Ugur nichts geändert hat). Auf einem Rechner arbeitet das CLI im Namen der Rolle des Tickets: Autonomie, Freigaben und Ereignisse laufen unter DevOps (`nodes/implement.ts`).

**Tests:** `tests/ticket-role.test.ts`.

## 5d. Stand O4 (03.12.2026)

**Die Rolle.** `definitions/agents/designer/AGENT.md`: Modell `planner-strong`, Werkzeuge zum Lesen und `ask_owner`, schreibt nichts ins Repository. Skills `wireframes` und `interface-states` (Barrierefreiheit, Formulare, leere, ladende und fehlerhafte Zustände). Platz in der Planung (Migration `0065`, Tisch 4/2), eigene Figur.

**Wo er zeichnet.** Wie der Plan geht der Entwurf zuerst an einen Rechner des Projekts (`planOnMachine`, Zweck `design`, `machineDesignRules`): Ugurs Abo und dessen stärkstes Modell zeichnen, ohne Werkzeuge der Plattform; offene Fragen stehen im Text. Nur ohne freien Rechner zeichnet die Cloud. Ein Projektprofil setzt der Designer nicht (Brief `implement`, ohne `project_profile`). Anlass war der erste Durchlauf auf dev am 03.12.2026: api-dev hat keinen Schlüssel für Claude oder Gemini, der Designer fiel auf Llama 3.3 zurück, scheiterte an den Werkzeugen und setzte nebenbei das Profil des Übungsprojekts.

**Wie die Tickets ihn bekommen.** Der freigegebene Entwurf erreicht dev erst, wenn Ugur seinen Pull Request merged. Bis dahin fehlt `docs/design/` im Checkout eines Rechners, und ein Entwickler ohne Entwurf rät: MNP-12 ging am 03.12.2026 dreimal an QA, weil weder Entwickler noch QA den Entwurf lesen konnten. Deshalb gibt die Plattform ihn selbst weiter (`designForTicket`): dem Bauschritt eines Tickets und der QA-Prüfung den Text ganz und die Wireframes, so weit Platz ist; was nicht passt, steht mit dem Branch des Entwurfs da. Dazu sperren die Werkzeuge einen Branch mit dem Schlüssel eines anderen Tickets (`foreignTicketKey`), und QA schickt nicht zurück, was der Entwickler nicht beheben kann: fehlende CI (dann gilt `code_verify`), Pull Requests anderer Tickets, Prüfungen, die nur ein Mensch macht. Solche Prüfungen schreibt der Planer als „Bei der Abnahme durch Ugur:“ in die Beschreibung, nicht in die Kriterien. Im fünften Durchgang bestand QA, doch die Plattform hielt das Bestehen an: `package-lock.json` verbrauchte das Diff-Budget von `repo_read_pull_request`, der Diff galt als abgeschnitten. Lockfiles zeigt das Werkzeug seither ohne Diff (`isLockFile`); eine Installation im `code_verify`-Lauf belegt sie.

**Der Baustein.** Die Planung hat drei Schritte: Eingang → Entwurf → Planung (`definitions/flows/planning/2-design.md`). Zwei neue Felder eines Schritts im Ablauf-Compiler:
- `when: design`: Der Schritt läuft nur, wenn das Vorhaben einen Entwurf will (`workflow/design.ts`, `designWanted`): Ugurs Wahl (`tasks.design`), sonst das Projektprofil (`design` in `profiles/catalog.ts`: an für Web-App, Mobile-App, Spiel und Website).
- `gate: owner`: Nach dem Schritt hält der Ablauf (`awaiting_acceptance` auf diesem Schritt), bis Ugur freigibt oder Änderungen verlangt.

**Das Ergebnis.** Die Antwort des Designers ist Text in Markdown und je Bildschirm ein Block ` ```html <name> ` mit einem vollständigen HTML-Dokument, die Tokens des Projekts als CSS-Variablen. Die Plattform liest und prüft ihn (`designIn`: höchstens sechs Bildschirme, kein Skript, gültige Namen). Die Planung liest den Entwurf ohne die Wireframes.

**Freigabe.** Dieselben Knöpfe wie beim Plan (`/api/initiatives/:id/approve` und `/revise`) wirken am Tor auf den Entwurf:
- Freigeben (nur mit `github:write`): Commit von `docs/design/<titel>.md` und `docs/design/<titel>/<name>.html` auf `agent/entwurf-<id>`, Pull Request, `tasks.design_pr`; dann startet die Planung mit dem Pfad als Hinweis. Ohne Repository bleibt der Entwurf ein Artefakt.
- Ändern lassen: Der Wunsch wird als „Zum Entwurf: …“ gespeichert, der Designer zeichnet neu. Den Plan freizugeben lehnt die Plattform ab, solange der Entwurf wartet.
- Im Ursprungsgespräch meldet sich der Entwurf mit „Entwurf ansehen“, „Freigeben“ und „Ändern lassen“.

**Im Office.** Die Vorhaben-Ansicht zeigt Text und Wireframes in einer Sandbox ohne Skripte (`iframe sandbox=""`), schmal oder breit, und am Tor die Entscheidung. „Neues Vorhaben“ hat den Schalter „Mit Entwurf“, vorbelegt nach dem Profil des Projekts; bleibt er offen, entscheidet seit 05.12.2026 der Eingang (5g). `delegate` an den Product Owner nimmt `design` an; `delegate` an den Designer selbst bleibt ein Gespräch, denn ein Entwurf gehört zu einem Vorhaben.

**Noch nicht:** Der Reviewer prüft nicht ausdrücklich gegen den Entwurf; der Planer nennt die Datei in den Tickets, die Oberfläche bauen. Design-Tickets an den Designer (O3) folgen, wenn der Designer selbst baut.

**Tests:** `tests/design-step.test.ts`, `tests/office-design.test.tsx`.

## 5e. Stand O7a (04.12.2026)

**Was gebaut ist.** Der Import installierter Skills nach [ADR 0068](../architecture/decisions/0068-installed-skills.md), in der API, dazu das Office (O7b): die Seite `/settings/skills` und der Reiter „Skills“ im Inspektor jedes Mitarbeiters. Die Cloud-Laufzeit (O7c) ist seit dem 13.12.2026 gebaut: je Skill eine Zeile, der Text über `skill_read`. Auf den Rechnern (O7d) liest noch kein Agent einen installierten Skill.

- **Eingabe** (`skills/resolve.ts`): eine URL von skills.sh, eine GitHub-URL oder ein kopierter Befehl `npx skills add …`.
- **Einfrieren** (`skills/import.ts`): drei Aufrufe an GitHub, dann die Dateien am Commit. `scripts/`, versteckte Dateien und Binärdateien werden nicht geladen.
- **Prüfen** (`skills/checks.ts`): ohne Modell. Entfernt werden `allowed-tools`, `hooks` und `` !`…` ``. Kritische Befunde sperren die Installation: versteckter Text, Fernausführung, Übernahme-Muster und ein ungültiger Kopf. Alles Übrige bleibt eine Warnung oder ein Hinweis.
- **Ablage**: das bereinigte Bündel inhaltsadressiert in R2 (`skills/bundle.ts`), die Metadaten in D1 (Migration `0076`, `skills/installs.ts`).
- **Routen** (`skills/routes.ts`): `POST /api/skills/preview`, `POST /api/skills/install`, `GET/PATCH/DELETE /api/skills/installs`.

**Entscheidungen.** Ugur hat E1 bis E7 wie empfohlen entschieden; die Tabelle steht in der ADR.

**Grenze.** Ein Skill hat höchstens 40 Textdateien und 512 KB, damit ein Import unter 50 Subrequests bleibt. `pbakaus/impeccable` mit 51 Dateien wird deshalb abgelehnt.

**Tests:** `tests/api-skill-installs.test.ts`, auf SQLite und Postgres.

## 5f. Selbstheilung der Schritte (05.12.2026)

**Anlass.** Ein Nachtrag zu zwei Tickets wurde ein eigenes Vorhaben mit Entwurfsschritt. Der Designer lief auf einem zu schwachen Modell und hielt sechsmal an der Schrittgrenze an; jede Runde landete als „wartet auf dich“ beim Owner, und „Erneut versuchen“ wiederholte denselben Fehler.

**Was gebaut ist.**

- **Letzte Runde ohne Werkzeuge** (`runtime/loop.ts`): Der letzte Schritt eines Laufs ruft das Modell mit `toolChoice: "none"` und dem Hinweis, jetzt das Ergebnis zu liefern. Ein Lauf an der Grenze endet mit dem, was er hat, statt leer.
- **Wiederholte Aufrufe** (`runtime/loop.ts`): Derselbe Aufruf mit denselben Argumenten wird ab dem dritten Mal nicht ausgeführt und mit einem Hinweis beantwortet; ab dem fünften geht der Lauf in seine letzte Runde.
- **Ergebnis je Baustein** (`workflow/recovery.ts`): Ein Schritt ist erst fertig, wenn er liefert, was er herstellt: Text für jedes Artefakt, Wireframes für einen Entwurf, ein Backlog für einen Plan. Ein Ziel behält seinen Weg: Eine lückenhafte PRODUCT.md sieht der Owner mit ihren Mängeln und schickt sie zurück (ADR 0059). Was fehlt, ist ein gescheiterter Durchgang; es wird weder Artefakt noch Übergabe.
- **Automatische Wiederholung** (`workflow/engine.ts`, `recover`): Ein gescheiterter oder unvollständiger Durchgang läuft bis zu zweimal in Folge von selbst erneut, mit dem Grund im Auftrag. Erst danach wartet der Ablauf auf den Owner, und der Hinweis sagt, wie oft schon wiederholt wurde. Die QA geht weiter über ihr Urteil; ein Schritt ohne geeignetes Modell wartet sofort (ADR 0066, Abschnitt 11).

**Offen** blieben drei Ursachen vor der Pipeline; sie sind in 5g gelöst.

**Tests:** `tests/api-agent-loop.test.ts`, `tests/api-model-routing.test.ts`, `tests/delivery-workflow.test.ts`, `tests/design-step.test.ts`.

## 5g. Laufende Arbeit ergänzen statt wiederholen (05.12.2026)

**Anlass.** Ugur beantwortete im Gespräch die offene Messfrage zu UGR-11. Der Assistent legte dafür ein neues Vorhaben an („Nachtrag zu den Tickets …“). Es bekam eine eigene Planung und, weil das Projekt eine Web-App ist, einen Entwurfsschritt für eine Fehlerbehebung. UGR-11 selbst wartete weiter auf ihn: Seine Kriterien verlangten Messungen im Web Inspector an Ugurs iPhone, die weder das Team noch die QA machen konnten.

**Was gebaut ist.**

- **`work_amend`** (`work/amend.ts`, nur im Gespräch wie `delegate`): Ugurs Antwort, Messwert oder Ergänzung kommt dorthin, wo die Arbeit ist.
  - Ein Ticket (Schlüssel wie UGR-11) bekommt den Nachtrag datiert am Ende der Beschreibung, auf Wunsch neue Abnahmekriterien, und sein Issue wird nachgezogen. Wartet sein Ablauf auf Ugur, läuft er damit weiter.
  - Ein Vorhaben in Planung bekommt ihn als Änderungswunsch, den jeder weitere Schritt liest. Ein Plan oder Entwurf, der auf Freigabe wartet, wird damit neu erstellt (`revisePlanning`). Eine Planung, die auf Antworten wartet, hat ihre offenen Fragen damit beantwortet und läuft weiter.
  - Ein erledigtes Ticket oder eine abgeschlossene Planung lehnt es ab und nennt die offenen Tickets.
- **Dublettenprüfung** (`work/similar.ts`): Vor `initiative_start` und `delegate` an den Product Owner wird der Text mit der offenen Arbeit des Projekts verglichen: Tickets, die nicht erledigt sind, und Vorhaben, deren Planung läuft. Ein genannter Schlüssel (UGR-11) zählt allein; sonst gilt der Anteil gemeinsamer Wortstämme am kürzeren Text, mindestens fünf und 30 Prozent, ohne Modell. Ein Treffer lehnt ab und verweist auf `work_amend`; `separate: true` plant trotzdem. Der Nachtrag vom 05.12. trifft UGR-11, die Startseite nicht (`tests/work-amend.test.ts`).
- **Entwurf nach Inhalt** (`workflow/design.ts`, `designDecision`): Der Eingang endet mit „Entwurf: ja“ oder „Entwurf: nein“. Ugurs Wahl beim Vorhaben geht vor, dann diese Zeile, erst ohne beide das Projektprofil. Das Office zeigt dieselbe Entscheidung.
- **Tickets, die das Team allein abschließt** (`workflow/plan-draft.ts`, `ownerOnly`): `plan_submit` lehnt Kriterien ab, die Ugur etwas tun lassen („durch Ugur“, „Ugur misst/bestätigt/liefert …“) oder eine Messung an einem Gerät verlangen. Was nur er prüfen kann, steht als „Bei der Abnahme durch Ugur:“ in der Beschreibung, was er liefern muss, fragt die Planung vorher, und eine Untersuchung belegt die Ursache mit dem, was das Team selbst prüfen kann (Code mit Dateipfad und Zeile, Tests, Logs); ein Gerät oder einen Browser hat es nicht.
- **UGR-11 und UGR-12 umgeschrieben** (auf dev, über die API): UGR-11 belegt die Ursache des Hängers aus der Schließkette im Code, Ugurs Messung am iPhone bestätigt sie bei der Abnahme; UGR-12 prüft am Test und am Diff statt an seinem Protokoll. UGR-11 lief danach mit einer neuen Runde weiter.

**Kalibriert auf dev** (29 Tickets, 122 Kriterien, 05.12.2026): Jedes Vorhaben wurde gegen die übrige offene Arbeit seines Projekts geprüft. Echt doppelt waren der Nachtrag (UGR-9 zu UGR-10 bis UGR-12) und „README und CI“ (MNP-1 zu MNP-9); beide werden gefunden. Die Startseite (MNP-10) traf zuerst das README-Epic, nur über Wörter wie „Projekt“ und „README“, die fast jedes Ticket des Projekts trägt. Seitdem zählen Stämme nicht, die mehr als 60 % der offenen Arbeit eines Projekts teilen (ab vier Einträgen), und ein Dateipfad zählt nur mit seinem Dateinamen. Die Nur-Ugur-Prüfung meldete „Merge durch Ugur“ und „PR durch Ugur“; sie schlägt jetzt nur bei einer Prüfung, Messung oder Lieferung durch Ugur an. Übrig bleibt ein echter Fund: das Ziel des Epics UGR-10 („mit Messwerten belegt … auf dem iPhone“), das als Epic keinen Ablauf hat. Ein Treffer der Dublettenprüfung ist ein Hinweis, kein Urteil: Der Assistent liest die genannten Tickets und ergänzt oder plant mit `separate: true`.

**Grenzen.** Die Dublettenprüfung ist eine Wortprüfung: Umformulierte Wünsche ohne gemeinsame Begriffe erkennt sie nicht. Ein Nachtrag zu einem Schritt, der gerade läuft, wirkt erst im nächsten Schritt. Die Formular-Route im Office prüft nicht auf Dubletten, dort entscheidet Ugur selbst.

**Tests:** `tests/work-amend.test.ts`, `tests/design-step.test.ts`.

## 6. Entscheidungen des Owners

| # | Frage | Vorschlag oder Entscheidung |
| --- | --- | --- |
| OR1 | Assistent statt Chef: Wird die Rolle umbenannt (im Büro, im Chat, in der Organisation)? | **Entschieden 03.12.2026:** „Assistent“; interne ID bleibt `chef`, Figur und Raum bleiben |
| OR2 | Darf der Assistent selbst Dateien ändern? | **Entschieden 03.12.2026:** Nein. Er liest, nutzt Lagebild und Auswahl, delegiert und fragt nach |
| OR6 | Wie erfährt Ugur, was aus delegierter Arbeit wird? | **Entschieden 03.12.2026:** Rückmeldungen ohne Modell im Ursprungsgespräch, zu fünf Momenten, mit Auswahl; dazu die Glocke |
| OR7 | Wie laufen kleine Änderungen? | **Entschieden 03.12.2026:** Schnellauftrag, siehe 4.2 |
| OR8 | Wer darf wohin delegieren? | **Entschieden 03.12.2026:** jede Rolle in Gesprächen, höchstens drei Stufen, ohne Schleifen, sichtbar, ohne Freigabe |
| OR9 | Wie setzt DevOps seine Tickets um? | **Entschieden 03.12.2026:** wie der Entwickler, mit Commit und Pull Request auf `agent/…`; geschützte Dateien nur mit Ugurs Freigabe |
| OR10 | Welches Modell nutzt DevOps? | **Entschieden 03.12.2026:** `coder` wie der Entwickler |
| OR11 | Wer setzt einen Schnellauftrag auf einem DevOps-Ticket um? | **Entschieden 03.12.2026:** die Rolle des Tickets, also DevOps |
| OR3 | Wireframes als HTML mit Projekt-Tokens oder als Bilder? | **Entschieden 03.12.2026:** HTML mit den Tokens des Projekts, im Office in einer Sandbox ohne Skripte |
| OR12 | Wann entwirft der Designer? | **Entschieden 03.12.2026:** nach Projektprofil (an für Web-App, Mobile-App, Spiel, Website); Ugur kann es je Vorhaben umschalten, der Assistent beim Weitergeben |
| OR13 | Wie gibt Ugur den Entwurf frei? | **Entschieden 03.12.2026:** eigene Freigabe vor dem Plan; erst danach plant der Planer gegen ihn |
| OR14 | Wo liegt der freigegebene Entwurf? | **Entschieden 03.12.2026:** Pull Request mit `docs/design/<vorhaben>.md` und den Wireframes, wie die `PRODUCT.md` beim Ziel |
| OR4 | Woher kommen installierbare Skills? | **Entschieden 04.12.2026 (E1 in [ADR 0068](../architecture/decisions/0068-installed-skills.md)):** jede öffentliche GitHub-Quelle, eingefroren auf einen Commit, nur mit Vorschau und Klick; kein Auto-Update (E2), keine Skripte (E3) |
| OR5 | Kurzform ohne Recherche, Entwurf und Architektur: Wer entscheidet? | Der Product Owner beim Wählen des Vorhabens, sichtbar im Plan; Ugur kann es in der Auswahl ändern |

Offen aus dem Flow-Plan: FL1 (Autonomie-Vorgabe) und FL3 (Cloud-Entwickler).

## 7. Bewusst nicht

- **Kein freier Agentenschwarm, in dem jeder jeden ruft:** Delegation geht über `delegate`, mit höchstens drei Stufen und sichtbar.
- **Keine Bausteine pro Projekt als Code:** Ein Projekt wählt Bausteine aus, es schreibt keine eigenen.
- **Kein automatisches Aktualisieren installierter Skills.**
