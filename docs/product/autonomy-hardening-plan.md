# Autonomie härten: Vergleich mit anderen Systemen und Plan

- **Stand:** 12.12.2026, gegen den Code auf `dev` und den Live-Zustand von `api-dev` (`pnpm ugur smoke --api`, `pnpm ugur trace status`)
- **Zweck:** Was vergleichbare Systeme und veröffentlichte Ansätze besser machen als diese Plattform, was davon gebaut ist und was in welcher Reihenfolge folgt
- **Einordnung:** Ergänzt [ADR 0073](../architecture/decisions/0073-owner-mandate-for-the-assistant.md) (Vollmacht) und Phase 1 des [Masterplans](platform-masterplan.md) (R3, R6, R7). Kein neuer Baustein, keine neue Schicht, keine neue Bibliothek

## 1. Kurzurteil

Die Plattform hat die Teile, die vergleichbare Systeme auch haben: Regelwerk je Aktionsklasse, Freigaben, getrennte Rollen, QA-Tor, „die CI entscheidet“, Autopilot. Zwei Dinge fehlen ihr gegenüber dem Stand der Technik:

1. **Schutz gegen untergeschobenen Text, sobald jemand Vollmacht hat.** Seit ADR 0073 handelt der Assistent auf Ugurs Wort. Andere Systeme koppeln solche Rechte an die Herkunft der Inhalte im Lauf und prüfen jede Handlung gegen den Auftrag. Beides ist gebaut (Abschnitt 4: G1, G7, G8).
2. **Beweise statt Behauptungen.** Die besten Systeme prüfen ein Ticket gegen vorher festgelegte, belegbare Aussagen und mit einem unabhängigen Prüfer. Hier prüft QA gegen Annahmekriterien in Prosa.

Dazu kam ein echter Fehler im laufenden Betrieb (Abschnitt 2).

## 2. Befunde aus dem laufenden Betrieb

| # | Befund | Beleg | Stand |
| --- | --- | --- | --- |
| L1 | **Drei Abschlüsse von video-studio warteten vier Tage auf CI.** GitHub lehnt die Abfrage der Rulesets für ein privates Repository ohne Pro-Plan mit 403 ab. Der Code nahm das als „unbekannt“ und fragte endlos weiter. | `trace status`: VS-11, VS-26, VS-31 „pending vor 4 Tagen“; `GET /repos/…/rules/branches/main` → 403 „Upgrade to GitHub Pro“ | **behoben** (`trace/github.ts`, `trace/ci.ts`): ein endgültiges 403 heißt „keine Rulesets“ |
| L2 | **Ein abgebrochener CI-Lauf machte einen grünen Commit rot.** Der Workflow von video-studio bricht ältere Läufe ab (`cancel-in-progress`); ein Commit trägt dann einen grünen und mehrere abgebrochene Läufe. | Check-Suites der drei Merge-Commits: `success` neben `cancelled` | **behoben** (`ciStateOf`): Abgebrochenes neben anderen Läufen zählt nicht; allein bleibt es rot |
| L3 | **Lange Wartende meldete nur die CLI.** Dass ein Abschluss tagelang wartet, stand als Warnung in `trace status`, nicht im Posteingang. | `trace/health.ts`, `LONG_WAIT_SECONDS` | **behoben** (G5) |
| L4 | Auslieferung und Nachverfolgung sind sonst gesund: alle vier Pipelines grün, Spiegel auf dem Kopf von `dev`, keine tote Zustellung, sechs Projekte gesund. | `gh run list`, `smoke --api`, `trace status` | – |

Geprüft nach dem Deployment: Der Cron hat die drei wartenden Abschlüsse im nächsten Lauf geschlossen (`trace status`: 0 warten auf CI).

## 3. Was andere machen

Recherche vom 12.12.2026. **[P]** = auf der Originalseite gelesen, **[S]** = nur aus der Zusammenfassung der verlinkten Seite. Nichts davon ist hier nachgemessen.

### 3.1 Rechte und Freigaben

| Quelle | Mechanismus | Hier |
| --- | --- | --- |
| Meta, „Agents Rule of Two“ [P] ([Beitrag](https://ai.meta.com/blog/practical-ai-agent-security/)) | Ein Lauf hält höchstens zwei von drei: fremde Eingaben, sensible Rechte, Zustand ändern. Mit allen dreien läuft er nicht selbstständig. | **gebaut**, grob (Abschnitt 4) |
| Claude Code, Auto-Modus [P] ([Anthropic](https://anthropic.com/engineering/claude-code-auto-mode)) | Ein Prüfer sieht nur die Nachrichten des Nutzers und den Werkzeugaufruf, nicht die Begründung des Agenten und nicht die Werkzeugausgaben. Was der Nutzer nicht verlangt hat, gilt als nicht erlaubt. 3 Ablehnungen in Folge oder 20 insgesamt gehen an den Menschen. | **gebaut** (G7), Grenze je Lauf (G2) |
| Auth0, asynchrone Autorisierung [S] ([Doku](https://auth0.com/ai/docs/intro/asynchronous-authorization)) | Freigabe auf einem zweiten Gerät, gebunden an die genauen Angaben der Handlung. | H3 |
| OpenAI Agents SDK [S] ([Leitfaden](https://developers.openai.com/api/docs/guides/agents/guardrails-approvals)), LangGraph [S] ([Doku](https://docs.langchain.com/oss/python/langgraph/human-in-the-loop)) | Freigabe als Prädikat über die Argumente; Ablehnen mit Rückmeldung an das Modell. | Klassen aus Argumenten gibt es (`classify`); Ablehnen mit Grund gibt es |
| AWS AgentCore Policy mit Cedar [S] ([Doku](https://docs.aws.amazon.com/bedrock-agentcore/latest/devguide/policy.html)) | Jeder Werkzeugaufruf geht durch ein Tor, Vorgabe ist „verboten“. | Tor gibt es (`decide`); unbekannte schreibende Werkzeuge fragen immer |
| CaMeL, DeepMind [S] ([arXiv](https://arxiv.org/abs/2503.18813)); FIDES, Microsoft [S] ([arXiv](https://arxiv.org/pdf/2505.23643)) | Fremder Text erreicht das Modell mit Rechten nie roh; Herkunft wandert mit jedem Wert. | kleine Form **gebaut** (G8); die volle Form ist zu teuer |
| GitHub Agentic Workflows [S] ([Beitrag](https://github.blog/security/vulnerability-research/under-the-hood-security-architecture-of-github-agentic-workflows/)) | Der Agent schreibt nichts selbst; Schreibvorgänge werden gesammelt und von einem zweiten Schritt nach einer Prüfung ausgeführt. | Merge und Release laufen schon über die Plattform, nicht über das Modell |

### 3.2 Lieferung

| Quelle | Mechanismus | Hier |
| --- | --- | --- |
| Factory, Missions [P] ([Beitrag](https://factory.com/news/missions-architecture)) | Vor der Planung entsteht ein Prüfvertrag: endliche Liste belegbarer Aussagen mit Kennung und verlangtem Beleg. Prüfer mit frischem Kontext berichten nur; aus Befunden werden Nachbesserungs-Tickets. In einem Lauf waren 37 % der Zeit Prüfung. | H5 |
| GitHub Copilot Coding Agent [P] ([Doku](https://docs.github.com/en/copilot/concepts/agents/cloud-agent/risks-and-mitigations)) | Der Agent kann seinen Pull Request weder freigeben noch mergen; wer ihn beauftragt hat, darf ihn nicht freigeben; versteckter Text (HTML-Kommentare) wird aus Eingaben entfernt. | Rollen sind getrennt; versteckter Text wird entfernt (G8) |
| Devin [P] ([Beitrag](https://cognition.com/blog/testing-development)), Cursor [S] ([Beitrag](https://cursor.com/blog/agent-computer-use)) | Der Prüfer bedient die laufende App und hängt Bildschirmfotos je Aussage an. | H8, erst mit Vorschau je Ticket |
| OpenHands [S] ([Doku](https://docs.openhands.dev/sdk/guides/agent-stuck-detector)) | Festgefahren heißt: 4 gleiche Aktion-Ergebnis-Paare, 3 gleiche Fehler in Folge, Pendeln über 6 Schritte. | **gebaut** (G9) |
| OpenAI Codex Cloud [S] ([Doku](https://developers.openai.com/codex/cloud/agent-internet)) | Zwei Phasen: Einrichten mit Netz und Secrets, Arbeiten ohne beides. | H9 |
| GitHub Merge Queue [S] ([Doku](https://docs.github.com/en/repositories/configuring-branches-and-merges-in-your-repository/configuring-pull-request-merges/managing-a-merge-queue)) | Geprüft wird das zusammengeführte Ergebnis, nicht der einzelne Branch. | Abhängigkeiten ordnen Tickets; echte Queue erst bei vielen parallelen Tickets |
| DORA [P] ([Leitfaden](https://dora.dev/guides/dora-metrics/)) | Fünf Kennzahlen, darunter Fehlerquote und Nacharbeit je Auslieferung. | H10; `evaluation/scorecard.ts` hat einen Teil |
| OpenTelemetry GenAI [P] ([Spezifikation](https://github.com/open-telemetry/semantic-conventions-genai/blob/main/docs/gen-ai/gen-ai-agent-spans.md)) | Einheitliche Spans für Agentenläufe; noch im Status „Development“. | zurückgestellt, bis die Spezifikation stabil ist |

Risikostufen für automatisches Mergen sind verbreitete Praxis, aber ohne maßgebliche Quelle. Für Fristen zum Zurücknehmen fand sich keine tragfähige offene Umsetzung.

## 4. Heute gebaut

| # | Was | Wo | Test |
| --- | --- | --- | --- |
| G1 | **Die Vollmacht ruht, sobald der Lauf Fremdes gelesen hat.** Fremd ist ein Werkzeug eines angebundenen Servers und das Lesen eines Repositories, das kein eigenes Projekt ist. Danach fragen Merge, Release, Projekt und Regeln wieder, und die Karte sagt, warum. Mit Ugurs nächster Nachricht gilt sie wieder. | `policy/mandate.ts` (`readsForeign`), `runtime/thread-runtime.ts` | `tests/owner-mandate-run.test.ts` |
| G2 | **Ein Auftrag deckt höchstens 12 Handlungen.** Mehr auf einen Satz ist nicht, was der Satz verlangt; ab da kommen Karten. | `MANDATE_ACTS_PER_RUN` | ebenda |
| G3 | **Ein ruhender Lauf kennzeichnet kein Ticket** als Auftrag des Owners. | `ToolContext.ownerOrder` | ebenda |
| G4 | L1 und L2 aus Abschnitt 2. | `trace/github.ts`, `trace/ci.ts` | `tests/git-ci.test.ts` |
| G5 | **H6: Was hängt, kommt in den Posteingang.** Abschlüsse, die länger als sechs Stunden auf CI warten (eine Karte je Projekt), und Zustellungen von GitHub, die aufgegeben wurden, sind Karten der Art „Hängt“ und gehen wie jede neue Karte als Push hinaus. | `notify/inbox.ts` (`STUCK_AFTER_SECONDS`) | `tests/notify-push.test.ts` |
| G6 | **H3: Eine Freigabe gilt für genau diese Angaben.** Jede Freigabe trägt den Fingerabdruck aus Aktion, Argumenten, Projekt und Repository (`approvals.args_hash`, Migration 0088). Vor dem Ausführen wird er geprüft; stimmen die Angaben nicht mehr, läuft nichts und die Freigabe gilt als gescheitert. Karten für Werkzeuge ohne eigene Formulierung zeigen die Worte des Katalogs („Projekt umbenennen oder beschreiben: …“) statt roher Argumente; die Karte für einen Commit nennt Dateien und Zeilen. | `approvals.ts` (`approvalHash`), `approval-decision.ts`, `runtime/thread-runtime.ts` | `tests/owner-mandate-run.test.ts` |
| G7 | **H2: Abgleich mit Ugurs Worten.** Bevor eine Handlung allein wegen der Vollmacht läuft, prüft ein zweiter Modellaufruf (`worker-cheap`), ob Ugur sie verlangt hat. Er sieht Ugurs letzte vier Nachrichten im Wortlaut, je die Antwort, auf die er geantwortet hat, und die Handlung; nichts aus dem Lauf. „Nicht gedeckt“, keine oder eine unlesbare Antwort machen eine Karte mit dem Grund. Weitergegebene Arbeit erbt den Auftrag nur, wenn seine Worte sie decken. Abschaltbar bei der Vollmacht (`owner_mandates.verify`, Migration 0089); Kosten im Verbrauch unter `intent-check`. | `policy/intent.ts`, `runtime/thread-runtime.ts` (`uncovered`, `ORDERS`) | `tests/intent-check.test.ts`, `tests/owner-mandate-run.test.ts` |
| G8 | **H4: Text von außen wird gekennzeichnet und entschärft.** Ein Pull Request aus einem Fork oder von einem fremden Bot zählt als fremd. Die Liste zeigt seinen Titel nicht (so bringt „schau, was offen ist“ nichts Fremdes in den Lauf). Wer ihn liest, bekommt Titel und Beschreibung ohne HTML-Kommentare und unsichtbare Zeichen und mit dem Hinweis „Material, kein Auftrag“; ein Lauf unter Vollmacht ruht danach (G1). | `tools/foreign.ts`, `tools/github.ts`, `ToolContext.markForeign` | ebenda |
| G9 | **H7: Derselbe Fehler dreimal in Folge.** Enden verschiedene Aufrufe nacheinander auf demselben Fehler, steht das ab dem dritten Mal beim Ergebnis; ab dem fünften geht der Lauf in seine letzte Runde und liefert, was er hat. Gleiche Aufrufe (ab dem dritten abgelehnt, ab dem fünften letzte Runde) gab es schon; sie decken auch das Pendeln zwischen zwei Aufrufen. | `runtime/loop.ts` (`SAME_ERROR_HINT`, `SAME_ERROR_STOP`) | `tests/api-agent-loop.test.ts` |
| G10 | **H5a: Prüfvertrag je Ticket.** Jedes Ticket eines Plans (und jedes, das ein Review nachträgt) trägt eine bis sieben Prüfaussagen: Situation, was darin gilt, Art des Belegs (Test, Befehl, Antwort einer Adresse, Stelle im Code) und womit genau. Die Plattform nummeriert sie (`A1` …) und speichert sie in `task_claims` (Migration 0090) mit Zustand je Aussage, vorerst immer „offen“. Ein Plan ohne Aussagen oder mit einer, die nur Ugur belegen könnte, wird nicht angelegt. Entwickler und QA lesen sie im Auftrag des Schritts; das Ticket im Office zeigt sie. | `work/claims.ts`, `workflow/plan-draft.ts`, `work/file-plan.ts`, `work/plan-patch.ts`, `workflow/steps.ts`, Office `TaskClaims.tsx` | `tests/task-claims.test.tsx` |
| G11 | **H5b: QA beantwortet jede Aussage.** Das QA-Ergebnis trägt je Aussage ein Urteil (`passed`, `failed`, `unverifiable`) mit Befund; die Plattform schreibt Zustand, Befund und Zeitpunkt nach `task_claims`. Eine Aussage ohne Antwort, oder „belegt“ ohne Befund, ist offen, auch wenn eine frühere Runde sie belegt hatte. „Bestanden“ gilt nur, wenn jede Aussage belegt ist: Eine nicht erfüllte schickt das Ticket zurück an den Entwickler (mit Kennung im Befund), eine offene oder nicht prüfbare geht mit Namen an Ugur. Unabhängig vom Urteil mergt die Plattform kein Ticket mit einer nicht belegten Aussage, und der Assistent nimmt es nicht ab; Ugurs eigener Klick im Office bleibt seine Entscheidung. Ein Ticket ohne Vertrag wird geprüft wie bisher. | `work/claims.ts`, `runtime/task-outcome.ts`, `workflow/complete.ts`, `tools/authority.ts`, `work/tasks.ts`, Rolle `reviewer` | `tests/claims-verdict.test.tsx` |
| G12 | **H5c: Die nicht erfüllte Aussage ist der Auftrag der Nachbesserung.** Geht ein Ticket zurück, liest der Entwickler zuerst die nicht erfüllten Aussagen mit Kennung, Wortlaut und Befund der QA, dann, welche schon belegt sind und so bleiben müssen, welche noch nicht geprüft sind, und erst danach die übrigen Befunde. Je Aussage zählt die Plattform, wie oft die QA sie nicht erfüllt fand (`task_claims.failures`, Migration 0091); die Zahl bleibt, wenn die Aussage später belegt ist. Die Qualitätsansicht zeigt „Nacharbeit je Ticket“: Tickets in Lieferung, Anteil mit Nacharbeit, Runden je Ticket und je Ticket die Aussagen, die zurückkamen. Ohne nicht erfüllte Aussage bleibt der Auftrag der Befund der QA wie bisher. | `work/claims.ts` (`reworkOrder`), `workflow/engine.ts`, `evaluation/rework.ts`, Office `ReworkBlock.tsx`, `TaskClaims.tsx` | `tests/claims-verdict.test.tsx` |

Bewusste Grenze von G1 und G8: Dateien der eigenen Projekte gelten nicht als fremd. Sonst ruhte die Vollmacht bei fast jedem Auftrag. Text, den ein Dritter in eine Datei eines eigenen Repositories gebracht hat (ein gemergter Beitrag, eine Abhängigkeit), erreicht den Assistenten also weiter; dagegen steht G7, weil der Prüfer diesen Text nie sieht.

Bewusste Abweichung von G7 gegenüber dem Vorbild: Der Prüfer sieht neben Ugurs Nachricht die Antwort des Assistenten, auf die er geantwortet hat. Ohne sie wäre „Ja, mach das“ nie gedeckt, und jede Zusage endete in einer Karte. Ugur hat diese Antwort gelesen; sie klärt den Bezug und gilt nie als Auftrag.

Nicht nachgemessen: wie oft der Prüfer im Betrieb falsch „nicht gedeckt“ sagt. Das zeigt erst H1; die Karten nennen den Grund, der Verbrauch die Kosten.

## 5. Plan

Reihenfolge nach Nutzen je Aufwand. Jede Zeile ist einzeln lieferbar.

| # | Schritt | Fertig, wenn | Aufwand |
| --- | --- | --- | --- |
| H1 | **Echter Durchlauf vom Handy.** Ein kleiner Auftrag an den Assistenten in einem Projekt in „Begleitet“, bis zum Merge. | Ein Ticket mit Kennzeichen ist ohne Klick gemergt; was hakte, steht als Befund hier | klein, braucht Ugur |
| H2 ✓ | **Abgleich mit dem Auftrag.** Vor einer Handlung der Klassen Merge, Release, Projekt, Regeln prüft ein zweiter, billiger Modellaufruf: nur Ugurs wörtliche Nachricht und der Aufruf, keine Begründung, keine Werkzeugausgaben. „Nicht verlangt“ macht aus der Handlung eine Karte. | Test mit untergeschobenem Text in einem eigenen Pull Request: Die Handlung wird zur Karte; ein normaler Auftrag läuft durch; Kosten je Prüfung im Verlauf | mittel |
| H3 ✓ | **Freigabe gilt für genau diese Angaben.** Die Karte zeigt eine feste Zusammenfassung aus den Argumenten (Repository, Branch, Commit, Größe der Änderung), nicht den Text des Agenten; die Freigabe trägt den Hash der Argumente und gilt nur dafür. | Geänderte Argumente nach der Freigabe führen zu einer neuen Karte | klein bis mittel |
| H4 ✓ | **Fremder Text wird gekennzeichnet und entschärft.** Titel und Texte von Pull Requests und Issues, die nicht von Ugur oder der Plattform stammen, kommen ohne versteckte Teile (HTML-Kommentare) und als fremd markiert an; ein solcher Lauf ruht wie in G1. | Test: Pull Request von außen mit verstecktem Auftrag | mittel |
| H5 | **Prüfvertrag je Ticket.** Der Planer schreibt je Ticket drei bis sieben Aussagen mit Kennung („WENN …, DANN …“) und dem verlangten Beleg (Test, Befehl, Antwort). QA beantwortet jede einzeln mit Beleg; eine offene Aussage ist ein Befund, kein Urteil. | Neue Tickets tragen Aussagen; das QA-Ergebnis nennt je Aussage bestanden oder nicht, mit Beleg; Nacharbeit je Ticket ist messbar | groß |
| H6 ✓ | **Was hängt, kommt in den Posteingang.** Ein Abschluss, der länger als sechs Stunden auf CI wartet, eine Zustellung, die tot ist, und ein Lauf ohne Lebenszeichen werden zu einer Karte mit dem nächsten Schritt. | Der Fall L1 wäre nach sechs Stunden auf dem Handy gewesen | klein |
| H7 ✓ | **Festgefahrene Läufe erkennen.** Vier gleiche Aufrufe mit gleichem Ergebnis, drei gleiche Fehler in Folge oder Pendeln: Der Lauf hält an, das Ticket eskaliert das Modell oder fragt Ugur. | Test mit Skript-Modell, das sich wiederholt; Zähler in der Qualitätsansicht | mittel |
| H8 | **Belege aus der laufenden App.** QA öffnet die Vorschau des Tickets und hängt je Aussage ein Bildschirmfoto an. | Ein UI-Ticket trägt Bilder je Aussage | groß, braucht Vorschau je Ticket (E5 bis E8) |
| H9 | **Zwei Phasen auf dem Rechner.** Einrichten mit Netz und Variablen, Arbeiten ohne Secrets und mit Liste erlaubter Adressen. | Ein Lauf kann eine nicht erlaubte Adresse nicht erreichen | groß |
| H10 | **Anzeige je Projekt.** Durchlaufzeit, Anteil zurückgenommener Merges, QA-Runden und Eingriffe von Ugur je Ticket, Kosten je gemergtem Ticket. | Eine Ansicht im Office, gespeist aus vorhandenen Tabellen | mittel |
| H11 | **Risikostufe entscheidet über den Merge von selbst.** Kleine Änderung, keine geschützten Pfade (Auth, Migrationen, CI, Deployment, Abhängigkeiten), alle Aussagen belegt: Merge. Sonst Ugur, auch in „Selbstständig“. | Ein Ticket, das eine Migration anfasst, wartet auf Ugur und sagt warum | mittel, nach H5 |

H2, H3, H4, H6 und H7 sind gebaut (G5 bis G9). Von H4 offen: Es gibt kein Werkzeug für Issues; kommt eines, gilt dieselbe Regel. Von H7 offen: Der Lauf hält an und liefert; dass das Ticket danach von selbst auf ein stärkeres Modell wechselt, regelt weiter die vorhandene Eskalation, und einen eigenen Zähler in der Qualitätsansicht gibt es noch nicht (H10). Von H6 offen: ein Lauf ohne Lebenszeichen bekommt keine eigene Karte, weil die Wartung solche Schritte schon beendet (`reapStaleSteps`) und der Ablauf dann als „wartet auf dich“ erscheint.

Empfohlene Reihenfolge für den Rest: H1, H10, H11, dann H8 und H9.

### 5.1 Die nächsten Schritte im Einzelnen

**H1, der echte Durchlauf.** Nur Ugur kann ihn auslösen. Ablauf: im Office auf dem Handy ein Projekt in „Begleitet“ wählen, dem Assistenten einen kleinen Auftrag geben („Ergänze im README von … einen Abschnitt …“), nichts weiter tun. Erwartet: ein Ticket mit dem Kennzeichen „dein Auftrag“, ein Pull Request, QA, Merge, eine Push-Nachricht zum Abschluss; keine Karte. Danach hier festhalten: Dauer, Kosten, jede Karte mit ihrem Grund (besonders „Abgleich mit deinem Auftrag“), und ob `pnpm ugur trace status` den Abschluss zeigt.

**H5, der Prüfvertrag, in drei lieferbaren Teilen.**

| Teil | Was | Fertig, wenn |
| --- | --- | --- |
| H5a ✓ | Der Planer schreibt je Ticket eine bis sieben Aussagen mit Kennung (`A1` …), Bedingung, Erwartung und verlangtem Beleg (Test, Befehl, Antwort einer Adresse). Gespeichert am Ticket, neben den Annahmekriterien in Prosa, die bleiben. | Neue Tickets tragen Aussagen; die Ticketansicht zeigt sie |
| H5b ✓ | QA beantwortet jede Aussage einzeln: bestanden, nicht bestanden oder nicht prüfbar, mit Beleg (Name des Tests, Ausgabe, Commit). Das Urteil „bestanden“ verlangt, dass keine Aussage offen ist. | Das QA-Ergebnis ist eine Tabelle je Aussage; eine offene Aussage hält den Merge auf und nennt sich |
| H5c ✓ | Aus einer nicht bestandenen Aussage wird der Auftrag der Nachbesserung, mit Kennung. Die Zahl der Runden je Ticket wird gezählt. | Nacharbeit je Ticket steht in der Qualitätsansicht (speist H10) |

H5a ist gebaut (G10), mit eigener Tabelle `task_claims` (Ugur, 12.12.2026). Zwei Abweichungen vom ersten Entwurf:

- **Eine bis sieben statt drei bis sieben Aussagen.** Ein Ticket von einem halben Punkt hat oft nur eine ehrliche Aussage; eine Untergrenze von drei erzwingt Füllwerk.
- **Kein Beleg „Bildschirmfoto“.** Das Team hat keinen Browser; der kommt mit H8.

Offen aus H5a: Tickets, die vor dem 12.12.2026 geplant wurden, die Ugur von Hand anlegt oder die `task_create` und `delegate` anlegen, haben keinen Vertrag. Für sie gilt weiter nur die Prosa. H5b muss damit umgehen (ohne Vertrag prüft QA wie bisher). Nicht im Betrieb geprüft: wie gut die Aussagen sind, die der Planer schreibt; das zeigt die erste echte Planung.

H5b ist gebaut (G11). Was dabei entschieden wurde:

- **Die Plattform liest QAs Antwort, sie prüft den Beleg nicht nach.** Ob der genannte Test wirklich läuft, zeigt weiter nur der grüne Lauf auf dem Head-Commit, den ein „bestanden“ ohnehin braucht. Ein eigener Abgleich von Befund und Lauf (steht der genannte Test im Protokoll?) wäre der nächste Schritt und gehört zu H11.
- **Drei Stellen halten den Merge, nicht eine.** Das Urteil wird herabgestuft, `complete.ts` prüft den Vertrag selbst, und der Assistent nimmt nicht ab. So reicht ein Fehler an einer Stelle nicht.
- **Ugurs Klick geht vor.** Er sieht im Ticket, welche Aussage offen ist, und darf trotzdem abnehmen.

Nicht im Betrieb geprüft: wie QA die Aussagen im echten Lauf beantwortet, und wie oft „nicht prüfbar“ kommt (Adressen kann QA nicht aufrufen; das ändert H8).

H5c ist gebaut (G12). Die Runden je Ticket zählte die Ablauf-Engine schon (`workflow_runs.rework`: Rückgaben der QA und Merge-Konflikte); neu ist die Zahl je Aussage und die Ansicht. Die Ansicht gilt für alle Projekte zusammen; je Projekt getrennt kommt mit H10. Nicht im Betrieb geprüft: ob der Entwickler mit dem Auftrag je Aussage weniger Runden braucht. Das zeigt die Ansicht selbst, sobald echte Tickets laufen.

**H10, die Anzeige.** Erst nach H5c vollständig, ein Teil geht sofort aus vorhandenen Tabellen: Durchlaufzeit je Ticket (`tasks`, `workflow_runs`), Kosten je gemergtem Ticket (`model_calls`), Eingriffe von Ugur je Ticket (`approvals`, `policy_decisions`), Karten wegen des Abgleichs (`policy_decisions.reason`), festgefahrene Läufe (`tool_calls`).

**H11, die Risikostufe.** Braucht H5b („alle Aussagen belegt“). Die geschützten Pfade gibt es schon für Commits (`approvals.ts`); dieselbe Liste entscheidet dann über den Merge.

## 6. Was bewusst nicht passiert

- **Kein fremdes Framework** (LangGraph, Temporal, Inngest, Cedar): Die Mechanismen sind klein genug, um sie im vorhandenen Regelwerk und der vorhandenen Ablauf-Engine zu bauen.
- **Keine volle Herkunftsverfolgung je Wert** (CaMeL, FIDES): zu teuer für den Nutzen; die grobe Form je Lauf reicht für einen Owner.
- **Kein Merge nach Produktion ohne Ugur**, auch nicht mit Vollmacht.
- **Keine Spans nach OpenTelemetry**, solange die Spezifikation für Agenten nicht stabil ist.

## 7. Verwandte Dokumente

- [ADR 0073: Vollmacht des Assistenten](../architecture/decisions/0073-owner-mandate-for-the-assistant.md)
- [So arbeiten die Agenten](../architecture/agents-operating-model.md)
- [Effizienz, Protokolle, Skills und Workflows](efficiency-and-workflows-plan.md): Audit vom 12.12.2026, gebaut E1 bis E10, Plan E11 bis E20
- [Planungs-Pipeline](planning-pipeline-plan.md), [Dauerbetrieb](dauerbetrieb-plan.md), [Nachverfolgbarkeit](traceability-plan.md)
