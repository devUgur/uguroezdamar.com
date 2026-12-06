# Im Fluss bleiben: Auswahl statt Leerlauf, Rollen, die zusammenarbeiten

- **Stand:** 03.12.2026; K1 bis K4 gebaut (Abschnitt 4a), K5 bis K9 offen; K5 geht im [Orchestrierungsplan](orchestration-plan.md) in O2 auf
- **Zweck:** Warum der Owner heute nicht „im Flow“ arbeiten kann, obwohl Rollen, Plätze, Planung und Rückfragen gebaut sind, und in welcher Reihenfolge das behoben wird
- **Besitzer:** Owner (Ugur)
- **Verhältnis zum Masterplan:** Vorschlag. Er zieht Teile von Z5 ([ADR 0059](../architecture/decisions/0059-product-cycle-from-goal-to-merge.md)) und F2 der [Projektfabrik](projektfabrik-plan.md) vor und ändert eine Vorgabe aus [ADR 0040](../architecture/decisions/0040-platform-core-and-providers.md) (Autonomie). Das sind die Entscheidungen in Abschnitt 5. Bis dahin gilt die Reihenfolge des [Masterplans](office-master-plan.md).

## 1. Der Wunsch des Owners (03.12.2026)

> Ich schreibe „Was sollen wir jetzt machen?“ und bekomme Auswahl A, B, C oder einen eigenen Text. Ich wähle, es wird gearbeitet, nächster Schritt, nächstes Projekt. Die Rollen (Chef, Product Owner, Tech Lead, Entwickler …) arbeiten sichtbar zusammen. Agenten dürfen von Anfang an viel, einschränken kann ich später. Ein neues oder bestehendes Projekt wird zuerst auf seine Struktur geprüft und bei Bedarf nachgezogen. Lokal zuerst, Cloud dazu, weitere Entwickler leicht hinzufügen. Sparsam mit Tokens. Unter jeder Antwort steht, wo sie wirklich lief, also auch Anbieter und Laufzeit (z. B. Cloudflare).

## 2. Was heute passiert und warum

Beleg ist ein Gespräch vom 03.12.2026 mit dem Entwickler auf Firmenebene, ohne Projekt: „Rede mal“ ergab „aktuell liegt nichts auf meinem Tisch … Was soll's sein?“, beantwortet von DeepSeek V4 Pro in der Cloud.

| Eindruck | Ursache im Code | Folge |
| --- | --- | --- |
| Alles wartet auf Freigaben | `DEFAULT_AUTONOMY = "manual"` (`apps/api/src/policy/catalog.ts`): Ohne gewählte Stufe wartet jeder Commit, jede Preview und jeder Pull Request auf den Owner, und die Rechner setzen erst ab „Ausgewogen“ um | Ein neues Projekt steht still, bis der Owner die Stufe von Hand hebt |
| „Nichts auf meinem Tisch“ | Ein Agent sieht im Gespräch nur seine eigenen Tickets (`team_status`). Es gibt kein Lagebild des Projekts oder der Firma: offene Rückfragen, wartende Freigaben, bereite Tickets, roter CI, fehlendes `PRODUCT.md`, nächster Meilenstein | Der Agent fragt zurück, statt den nächsten Schritt vorzuschlagen. Der Vorschlag des nächsten Vorhabens ist Z5 und nicht gebaut |
| Keine Knöpfe im Chat | Auswahl mit Empfehlung gibt es seit F1 nur für `ask_owner` innerhalb eines Vorhabens (`apps/api/src/work/questions.ts`). Eine normale Antwort ist Fließtext | Jede Antwort endet mit einer offenen Frage, und der Owner muss sich selbst etwas ausdenken |
| Rollen kommen nicht zum Einsatz | Das Gespräch geht an genau einen Mitarbeiter. Übergaben (`agent_handoff`) gibt es nur in Abläufen wie Planung und Lieferung, nicht im Chat | Product Owner, Tech Lead und Reviewer arbeiten nur, wenn ein Vorhaben oder Ticket läuft |
| Teures Modell für Smalltalk | Die Rolle „coder“ hat als Standard DeepSeek V4 Pro (*Einstellungen → Modelle*). Jede Runde im Gespräch nutzt dasselbe Modell, ob geplaudert oder gebaut wird | 3.000 Tokens Kontext und das stärkere Modell für eine Begrüßung |
| Herkunft ohne Laufzeit | `Origin` (`apps/api/src/origin.ts`) kennt Platz („Cloud“ oder Rechner), Programm, Anbieter und Modell, aber nicht, wo der Lauf technisch stattfand: Cloudflare Worker mit Rechenzentrum, Node-Host oder welcher Rechner mit welchem System | „Cloud“ sagt nicht, ob es `api-dev` auf Cloudflare oder der lokale Node-Host war |

Gebaut und nutzbar sind dagegen: Rollen und Skills als Dateien (`apps/api/definitions`), Rückfragen mit Auswahl (F1), Planung mit Überarbeitung, Sprints, Ziel als `PRODUCT.md` (Z3), Rückblick (Z4), Plätze mit `local-first` (ADR 0055) und mehrere CLIs (ADR 0052). Was fehlt, ist der Faden, der diese Teile für den Owner zu einem Ablauf verbindet.

## 3. Zielbild: der Flow

```
Owner: „Was jetzt?“  (oder: Projekt geöffnet, Office gestartet)
  │
  ▼
Lagebild (Plattform, ohne Modell): je Projekt offene Rückfragen, Freigaben,
bereite und laufende Tickets, roter CI, Strukturlücken, nächster Meilenstein
  │
  ▼
Chef (günstiges Modell) liest das Lagebild und antwortet in 2–3 Sätzen
plus Weiter-Karte:
  A  Sprint 3 von „Login“ starten            ← Empfehlung
  B  Struktur von „shop“ nachziehen (AGENTS.md, CI fehlen)
  C  Zwei offene Rückfragen beantworten
  D  Neues Vorhaben planen …
  E  Eigener Text
  │  ein Klick
  ▼
Chef übergibt sichtbar: „Chef → Tech Lead: prüft die Struktur von shop“
Tech Lead → Entwickler (Rechner zuerst, sonst Cloud) → Reviewer → Merge
  │
  ▼
Ergebnis + neue Weiter-Karte. Der Owner bleibt im Fluss.
```

Grundsätze:

1. **Jede Antwort endet mit einer Wahl, nicht mit einer Frage.** Zwei bis fünf Optionen, eine davon als Empfehlung markiert, und immer ein freies Feld. Gibt es wirklich nichts zu tun, sagt die Karte das und bietet „Neues Vorhaben“ an.
2. **Das Lagebild rechnet die Plattform, nicht das Modell.** Es ist eine Abfrage über vorhandene Tabellen, kostet keine Tokens und ist in einem Test prüfbar. Das Modell formuliert nur und wählt die Empfehlung.
3. **Der Chef ist der Empfang.** Wer „Was jetzt?“ fragt, spricht mit dem Chef. Er verteilt an die Rolle, deren Aufgabe es ist. Direkt mit einem Entwickler zu sprechen bleibt möglich (ADR 0055).
4. **Viel Autonomie als Vorgabe, harte Grenzen bleiben.** CI/CD, Release nach `main` und neue Repositories fragen immer (ADR 0040). Alles darunter läuft, bis der Owner es einschränkt.
5. **Reden ist günstig, Arbeiten ist stark.** Gesprächsrunden ohne schreibende Werkzeuge laufen auf dem günstigen Modell. Das Modell der Rolle kommt erst zum Einsatz, wenn geplant, gelesen oder gebaut wird.
6. **Lokal zuerst** bleibt die Vorgabe je Projekt (`local-first`). Die Weiter-Karte nennt bei jeder Option, wo sie laufen wird („auf PC-Ugur“ oder „Cloud, kein Rechner frei“).

## 4. Schritte

Jeder Schritt ist senkrecht geschnitten (Daten, API, Oberfläche, Test) und endet mit etwas, das der Owner im Office auf dev sieht.

| Nr. | Schritt | Was gebaut wird | Was der Owner danach sieht | Abhängig von |
| --- | --- | --- | --- | --- |
| **K1** | **Herkunft mit Laufzeit** | `Origin` bekommt `runtime`: Art (`cloudflare-worker`, `node-host`, `machine`), Anbieter, Ort (Cloudflare-Rechenzentrum aus `request.cf.colo`, sonst Rechnername), System des Rechners. Erfasst über einen `RuntimePort`, Cloudflare-Code nur in `src/cloudflare/` (ADR 0040) | Unter der Antwort steht z. B. „Cloud · Cloudflare Worker · FRA · DeepSeek Flash“ oder „PC-Ugur · Windows · Claude Code · Sonnet“ | – |
| **K2** | **Reden günstig** | Neue Klasse `talk` je Rolle (Vorgabe: DeepSeek Flash, sonst Haiku, bei strenger Datenrichtlinie Haiku). Eine Gesprächsrunde beginnt mit `talk`. Ruft das Modell ein Werkzeug auf, das plant, schreibt oder viel liest, läuft die Runde ab dort auf dem Modell der Rolle weiter. „Automatisch“ im Eingabefeld heißt dann: reden günstig, arbeiten stark | Eine Begrüßung kostet ein Zehntel; im Verbrauch stehen Gesprächs- und Arbeitsrunden getrennt | – |
| **K3** | **Lagebild** | `GET /api/situation` (Projekt oder Firma) und das Werkzeug `situation` für alle Rollen: offene Rückfragen, wartende Freigaben, bereite, laufende und blockierte Tickets, laufende und wartende Sprints, roter CI, fehlendes `PRODUCT.md` oder `AGENTS.md`, freie Plätze. Rein lesend, ohne Modell. Ersetzt `team_status` im Gespräch | Im Office auf der Tafel „Jetzt dran“: je Projekt eine Zeile mit dem wichtigsten nächsten Schritt | – |
| **K4** | **Weiter-Karte** | Jede Schlussantwort darf `next` tragen: 2–5 Optionen mit Kurztext, Ziel (Projekt, Ticket, Vorhaben) und Aktion, eine als Empfehlung. Gleiche Form wie F1 (`choice` mit `proposal`), gespeichert am `message`-Ereignis. Ein Klick schickt die Option als Nachricht; Optionen mit klarer Aktion (Sprint starten, Freigabe erteilen, Rückfrage öffnen) führt die Plattform direkt aus. Tasten 1–5 und Enter für die Empfehlung | Auf „Was jetzt?“ kommen A–E mit markierter Empfehlung; ein Klick oder eine Taste, und es geht weiter | K3 |
| **K5** | **Chef als Empfang, sichtbare Übergaben** | Das Gespräch ohne gewählten Mitarbeiter geht an den Chef. Er hat ein neues Werkzeug `delegate(role, auftrag)`: Es startet den passenden Ablauf (Planung → Product Owner, Strukturprüfung → Tech Lead, Ticket → Entwickler, Prüfung → Reviewer) und schreibt `agent_handoff` ins Gespräch. Im Chat steht eine Zeile „Chef → Tech Lead: …“, in der Welt läuft die Figur zum Empfänger | Man sieht, wer was übernimmt, ohne in Abläufe zu wechseln | K4 |
| **K6** | **Autonomie-Vorgabe** | `DEFAULT_AUTONOMY` wird die Stufe aus Entscheidung FL1. Freigaben, die trotzdem anfallen, kommen gebündelt als eine Weiter-Karte („3 Freigaben: alle erteilen / einzeln ansehen“) statt als Einzelkarten | Ein neues Projekt arbeitet ohne einen einzigen Klick bis zum Pull Request | Entscheidung FL1 |
| **K7** | **Projekt-Check beim Einbinden** | Ein Ablauf `onboard`, ausgelöst durch „Projekt hinzugefügt“ (in ADR 0059 genannt, nicht gebaut) oder per Weiter-Karte: Der Tech Lead prüft deterministisch gegen eine Liste (AGENTS.md, `PRODUCT.md`, CI, Tests, Lint, Doku, Secrets ohne Dateien) und schreibt die Lücken als Tickets. Danach erstellt der Product Owner das Ziel (Z3). Die Liste ist eine Datei unter `apps/api/definitions/rules/`, also austauschbar | Repository verbinden → nach wenigen Minuten „Struktur: 4 von 7 vorhanden. A: Lücken als Sprint anlegen“ | K3, K4, K5 |
| **K8** | **Nächstes Vorhaben vorschlagen** | Teil von Z5, vorgezogen: Ist ein Meilenstein oder Sprint fertig, legt der Product Owner das nächste Vorhaben als Vorschlag an, und das Lagebild zeigt es als Option | Nach einem fertigen Sprint steht ohne Zutun „A: Nächstes Vorhaben ‚Bezahlung‘ planen“ da | K3, K4 |
| **K9** | **Mehr Entwickler, auch in der Cloud** | Feste Zahl von Cloud-Plätzen je Firma (heute „bewusst noch nicht“, Masterplan Abschnitt 0). Jeder Cloud-Platz ist ein eigener Entwickler mit eigenem Gespräch. Später: Cloud-Rechner nach [R5](../architecture/r5-cloud-host.md) als Platz | Zwei Tickets laufen in der Cloud nebeneinander, wenn kein Rechner frei ist | Entscheidung FL3 |

**Reihenfolge:** K1 und K2 sind klein und sofort spürbar. K3 und K4 sind der Kern: Danach fühlt sich jedes Gespräch wie ein Flow an. K5 und K6 machen die Rollen sichtbar und nehmen die Bremse heraus. K7 und K8 sorgen dafür, dass es nach dem ersten Durchlauf von selbst weitergeht. K9 kommt, wenn ein Engpass an Plätzen wirklich auftritt.

## 4a. Stand K1 bis K4 (03.12.2026)

| Schritt | Gebaut | Beweis | Offen |
| --- | --- | --- | --- |
| K1 Herkunft mit Laufzeit | `Origin.runtime` mit Art, Anbieter, Umgebung der API, Datenregion, beim Rechner Name und System aus dem Heartbeat (`capabilities.host`). Jede Plattform setzt `Env.HOST` (`cloudflare/platform.ts`, `node/platform.ts`). Office: „Cloud (Cloudflare) · DeepSeek · …“ in der Zeile, „Laufzeit“ und „Datenregion“ in den Details | `tests/api-origin.test.ts` | Das Cloudflare-Rechenzentrum (Colo) steht nicht darin: Ein Durable Object kennt es nicht ohne zusätzlichen Aufruf. Antworten von vor dem 03.12.2026 haben keine Laufzeit |
| K2 Reden günstig | Alias `talk` (DeepSeek Flash, Claude Haiku, Gemini Flash Lite, Llama 3.3 70B), unter *Einstellungen → Modelle* als „Gespräche, erste Antwort (günstig)“ wählbar. Die erste Runde eines Gesprächs läuft darauf, solange im Gespräch kein Modell gewählt ist. Will das kleine Modell ein Werkzeug, verwirft die Laufzeit seine Antwort, und das Modell der Rolle macht den Schritt von vorn. Ein gewähltes Modell des Mitarbeiters gilt erst ab dort | `tests/flow-talk-model.test.ts` | Abnahme auf dev: Kosten einer Begrüßung vorher und nachher im Verbrauch |
| K3 Lagebild | `GET /api/situation[?project=]` und Werkzeug `situation` in jedem Gespräch (`apps/api/src/work/situation.ts`): Rückfragen, Abnahmen, Freigaben, blockierte und bereite Tickets, Sprints, Ziel, Autonomie; `next` in fester Rangfolge, je Projekt einer vorn. Die Gesprächsregel verbietet „nichts zu tun“, ohne das Lagebild gelesen zu haben | `tests/flow-situation.test.ts` | „Jetzt dran“ auf der Tafel; roter CI und fehlende `AGENTS.md` (brauchen GitHub-Aufrufe, folgen mit K7) |
| K4 Weiter-Karte | Werkzeug `offer_choices` (2–5 Optionen, eine empfohlen) im selben Zug wie die Antwort; die Laufzeit nimmt diesen Zug als Schlussantwort ohne weitere Modellrunde. Ohne Angebot, aber mit gelesenem Lagebild stehen dessen Schritte darunter. Gespeichert als `next` am `message`-Ereignis. Agenten hängen je Option einen Satz warum und eine `action` an; die Plattform prüft sie gegen die Daten und setzt, worauf sie zeigt (Vorhaben, Ticket, Ziel, Sprint). Office: Karte mit Überschrift, nummerierten Schritten, „Empfohlen“ und der Wirkung je Schritt (startet sofort: Ziel, Ticket als Team-Lieferung, Sprint; öffnet die Stelle: Rückfragen, Abnahme, Ticket, Freigaben, Autonomie, Neues Vorhaben; sonst als Antwort an den Agenten), Tasten 1–n, Enter für die Empfehlung | `tests/flow-choices.test.ts`, `tests/flow-situation.test.ts`, `tests/office-next-choices.test.tsx` | Antworten auf dem Rechner (Coding-CLI, ADR 0055) tragen noch keine Auswahl. Wer eine Option ohne Aktion wählt, bekommt sie vom angesprochenen Agenten erledigt, auch wenn eine andere Rolle zuständig wäre: Delegation folgt mit O2 |

Nicht geändert: die Autonomie-Vorgabe. Sie bleibt „Manuell“, bis FL1 entschieden ist (K6). Das Lagebild nennt „Autonomie heben“ deshalb als Schritt.

**Beweis je Schritt:** Szenario-Test wie in S1 (simulierter Rechner, simuliertes GitHub), z. B. `tests/scenario-flow-what-next.test.ts`: Projekt mit einem bereiten Sprint und einer offenen Rückfrage, Owner fragt „Was jetzt?“, Antwort trägt eine Weiter-Karte mit „Sprint starten“ als Empfehlung, Klick startet den Sprint.

## 5. Entscheidungen des Owners

| Nr. | Frage | Empfehlung |
| --- | --- | --- |
| FL1 | Welche Autonomie gilt für neue Projekte, solange keine Stufe gewählt ist? | **„Hoch“**: Commits auf Arbeitszweigen, Previews, Pull Requests und Umsetzung auf den Rechnern laufen ohne Freigabe; Commit direkt auf `dev`, Abhängigkeiten und Merge fragen weiter. „Maximal“ (auch Merge nach grüner Prüfung) pro Projekt, sobald es eine Woche sauber lief. Für das Plattform-Repository bleibt es bei den Regeln aus AGENTS.md |
| FL2 | Welches Modell ist `talk`? | DeepSeek Flash für Projekte mit offener Datenrichtlinie, Claude Haiku für private Inhalte |
| FL3 | Wie viele Cloud-Entwickler parallel? | Zuerst zwei, mit gemeinsamem Tagesbudget aus ADR 0053 |
| FL4 | Darf der Chef bei „Was jetzt?“ die Empfehlung nach 60 Sekunden ohne Antwort selbst ausführen? | Nein, vorerst nicht. Der Owner wählt immer selbst; erst nach K8 neu bewerten |

**Nachtrag 04.12.2026 ([ADR 0067](../architecture/decisions/0067-autopilot.md)):**
- **FL1:** Für Projekte mit eingeschaltetem Autopiloten gilt mindestens „Hoch“; das Einschalten hebt die Stufe. Die Vorgabe für neue Projekte ohne Autopilot bleibt „Manuell“.
- **FL4 ist ersetzt:** Nicht der Chef führt eine Empfehlung aus, sondern die Plattform geht den nächsten Schritt des Lagebilds selbst. Rückfragen beantwortet sie erst nach einer Frist (Vorgabe 30 Minuten) mit dem Vorschlag.
- **K8:** Das Vorhaben „Nächster Meilenstein“ startet von selbst, wenn nichts mehr läuft. Den Meilenstein wählt der Planer aus `PRODUCT.md`.

## 6. Bewusst nicht

- Kein zweites Fragesystem: Die Weiter-Karte ist die Form von F1 an der Schlussantwort, kein neues Datenmodell daneben.
- Kein Modell zum Rechnen des Lagebilds: Das sind Abfragen.
- Keine neue Rolle: Die sieben Rollen in `apps/api/definitions/agents` reichen; es fehlt nur der Weg zu ihnen.
- Keine Änderung der harten Grenzen aus ADR 0040.
