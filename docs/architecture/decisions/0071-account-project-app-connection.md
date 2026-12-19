# ADR 0071: Vier Ebenen, Verbindungen und eine Projektakte

- **Status:** in Teilen angenommen. Der Owner hat SD1 am 06.12.2026 entschieden (ja); Abschnitt 4 (Betriebsart) ist seit demselben Tag gebaut (S1), Abschnitt 5 (Projektakte, Bereich) ebenfalls (S3, vom Owner gestartet; Nachtrag unten). Abschnitt 2 (Plugin, Verbindung, Bindung) ist seit dem 07.12.2026 gebaut (S6, vom Owner gestartet; Nachtrag unten). Die übrigen Abschnitte gelten als vorgeschlagen, bis er SD2 bis SD4 entschieden hat (Abschnitt *Offen*), und ändern bis dahin keinen Code.
- **Datum:** 06.12.2026
- **Bezug:** [ADR 0070](0070-one-platform-three-products.md) (Plattform, Begriffe), [ADR 0063](0063-environments-and-urls-per-project.md) (Projekt, App, Umgebung), [ADR 0064](0064-a-project-owns-repositories.md) (Repositories), [ADR 0065](0065-project-variables-vault.md) (Tresor), [ADR 0067](0067-autopilot.md) (Autopilot), [ADR 0054](0054-permissions-per-employee-and-ready-seats.md) (Rechte je Mitarbeiter), [ADR 0050](0050-office-settings-and-data-view.md) (Einstellungen im Office)
- **Umsetzung:** [Strukturplan](../../product/structure-plan.md), Phase S des [Masterplans](../../product/platform-masterplan.md)

## Anlass

Der Owner will eine weitere App vollständig von der Plattform anlegen und betreiben lassen und stellt fest, dass er dafür nicht weiß, wo er was einstellt: Umgebungsvariablen, Adressen, Team, Skills, Abos und angeschlossene Dienste. Er versteht nach der Wahl eines Projekts nicht, was die Oberfläche zeigt, und findet die Einstellungen zu Rechten und Autopilot zu viel.

Die Bestandsaufnahme (Strukturplan, Abschnitt 2) bestätigt das:

- Projekt, App, Umgebung und Deployment gibt es als Tabellen, aber nur als Spiegel aus GitHub.
- Variablen je Projekt sind entschieden (ADR 0065) und nicht gebaut.
- Was angeschlossen ist, liegt in fünf getrennten Speichern ohne gemeinsamen Begriff.
- Mitarbeiter sind eine globale Liste; ein Projekt hat keine Besetzung.
- Der gewählte Bereich gilt in Büro, Tafel und Chats, aber auf keiner Einstellungsseite außer dem Verbrauch.
- Autonomie ist an vier Stellen änderbar.
- Mit eingeschaltetem Autopiloten endet bei der Stufe „Hoch“ jedes Ticket beim Merge durch den Owner; abhängige Tickets und das Sprint-Ende warten darauf.

ADR 0070 nennt die Begriffe und die Schichten. Diese ADR legt fest, **woran die Dinge hängen** und **wo man sie einstellt**.

## Entscheidung

### 1. Vier Ebenen

Konto → Projekt → App → Umgebung. Jedes Ding gehört genau einer Ebene. Eine tiefere Ebene darf enger sein als die darüber, nie weiter.

| Ebene | Ihr gehört |
| --- | --- |
| Konto (heute Mandant, `tenant_id`) | Verbindungen, Rechner und ihre Abos, Mitarbeiter, Skill-Bibliothek, Grenzen |
| Projekt | Ziel, Repositories, Apps, Besetzung, Betriebsart, Variablen, Bindungen, Wissen, Arbeit |
| App (`project_apps`) | Pfad, Art, Ziel des Deployments |
| Umgebung (`environments`) | Adresse, Werte der Variablen für diese Stufe, Deployments |

Es entsteht keine neue Tabelle für Projekt, App oder Umgebung. Neu sind Besetzung, Variablen (ADR 0065) und Bindungen.

### 2. Plugin, Verbindung, Bindung

- Ein **Plugin** ist die Art eines Anschlusses, als Code in `apps/api`: Kennung, gebotene Fähigkeiten, Schema der Angaben, Prüfung des Zustands, Meldung der Kosten.
- Eine **Verbindung** ist ein eingerichtetes Plugin am Konto.
- Eine **Bindung** sagt, welche Verbindung ein Projekt für eine Fähigkeit benutzt.

Die bestehenden Speicher (Modell-Schlüssel, MCP-Server, GitHub-App, Abos der Coding-CLIs auf den Rechnern, Cloudflare-Plan) bleiben, wo sie sind. Je ein Plugin liest sie und zeigt ihre Zeilen als Verbindungen. Verschoben wird erst, wenn sonst zwei Stellen gepflegt würden.

Ein Agent fordert eine Fähigkeit an und erhält nie den Wert eines Zugangs.

### 3. Ein Mitarbeiter, viele Besetzungen

Ein Mitarbeiter bleibt eine Identität am Konto. Die Besetzung je Projekt nennt Rolle, zusätzliche Skills und optional einen festen Plan oder ein festes Modell. Skills werden in drei Stufen zugeordnet, die spätere gewinnt: Rolle, Projekt, Besetzung.

### 4. Betriebsart statt zweier Schalter

Die Oberfläche zeigt je Projekt eine Wahl. Die Policy mit vier Stufen und neun Aktionsklassen bleibt darunter unverändert.

| Betriebsart | Autopilot | Stufe |
| --- | --- | --- |
| Aus | aus | unverändert |
| Begleitet | an | Hoch: bis zum Pull Request, der Owner mergt |
| Selbstständig | an | Maximal: dazu der Merge nach `dev` nach bestandener Prüfung |

Die harten Grenzen gelten in jeder Betriebsart und sind nicht einstellbar: Release nach `main`, Produktion, CI/CD, Secrets, neue Repositories, Veröffentlichen nach außen, Geld; kein Merge durch Agenten im Repository der Plattform und bei geschützten Dateien.

Damit ändert sich gegenüber ADR 0067 eines: Das Einschalten hebt nicht mehr immer auf „Hoch“, sondern auf die Stufe der gewählten Betriebsart.

### 5. Eine Projektakte, ein Bereich

- Der gewählte Bereich gilt auf jeder Seite des Office; jede Seite sagt im Kopf, ob sie die Firma oder ein Projekt zeigt.
- Je Projekt gibt es eine Seite mit festen Reitern: Übersicht, Apps und Umgebungen, Variablen, Team, Verbindungen, Arbeit, Wissen, Verlauf.
- Jede Einstellung hat genau einen Ort zum Ändern. Andere Stellen zeigen sie und verlinken dorthin.
- Das Portal behält Anmeldung, Admin-Konten und Anfragen der Website.

### 6. Apps arbeiten über Ergebnisse und Fähigkeiten zusammen

Eine App ruft keine andere direkt. Sie erzeugt ein Ergebnis, und ein Projekt bindet eine Fähigkeit an eine Verbindung, die ein anderes Produkt anbietet. Ein Produkt des Owners kann zugleich Projekt der Plattform und Plugin sein (ViralSync: sein Code als Projekt, seine API als `publish.schedule`).

## Verworfen

| Vorschlag | Grund |
| --- | --- |
| Eigene Agenten-Oberfläche je App | Zwei Verwaltungen für dieselben Mitarbeiter (ADR 0070, Leitsatz) |
| Ein Speicher für alle Zugänge, sofort | Fünf Umzüge verschlüsselter Werte ohne Nutzen für den Owner; die Seite entsteht auch ohne Umzug |
| Autopilot hebt immer auf „Maximal“ | Nimmt dem Owner die Wahl, jeden Merge zu sehen |
| Autopilot hebt nie die Stufe (externer Text) | Bei „Manuell“ wartet jeder Commit; der Schalter täte nichts (ADR 0067) |
| Allgemeiner Abgleich von Soll und Ist für jede Ressource | Die Projektfabrik braucht Anlegen, Inventar und Abbau; mehr hat heute keinen Nutzer |
| Dev-Adressen unter der Produktionsdomain | ADR 0063, UV1: keine geteilten Cookies, kein Kauf |

## Folgen

- Der Masterplan bekommt Phase S zwischen Phase 1 und Phase 2. Sie zieht O7, P6 und Teile von P1 bis P3 vor.
- ADR 0067 hat mit S1 einen Nachtrag bekommen (06.12.2026: Die Stufe folgt der Betriebsart).
- ADR 0054 bleibt gültig; Rechte je Mitarbeiter stehen in der Oberfläche unter „Erweitert“.
- ADR 0050: Die doppelten Portal-Seiten entfallen mit SD2.
- Neue Migrationen: Besetzung, Variablen (ADR 0065), Bindungen. Jede zieht das Postgres-Schema nach (ADR 0045).

## Offen

| # | Frage | Empfehlung |
| --- | --- | --- |
| SD1 | „Selbstständig“ mergt nach bestandener Prüfung von selbst nach `dev` | ja; **entschieden am 06.12.2026: ja** |
| SD2 | doppelte Portal-Seiten entfallen nach der Abnahme der Projektakte | ja |
| SD3 | Betriebsart neuer Projekte | aus der Projektfabrik „Selbstständig“, verbundenes Repository „Aus“ |
| SD4 | Namen „Verbindungen“ und „Betriebsart“ in der Oberfläche | ja |

SD5 und SD6 betreffen einzelne Schritte und stehen im Strukturplan.

## Nachtrag S3 (06.12.2026): Bereich und Projektakte

Punkt 5 ist im Office gebaut. Festgelegt wurde dabei:

- Der Bereich bleibt Sache des Büros. Eine Seite der Einstellungen liest ihn aus ihrer Adresse (`?project=<id>`), die Projektakte aus ihrem Pfad. Eine Adresse mit Projekt setzt den Bereich; wer ihn wechselt, während die Einstellungen offen sind, bekommt dieselbe Seite für den neuen Bereich. So ist jede Ansicht eines Projekts ein Link, der sich teilen lässt.
- Ob eine Seite ein Projekt zeigt oder immer die Firma, steht einmal am Menü der Einstellungen. Eine Seite, deren Daten sich nicht nach Projekt trennen lassen, sagt im Kopf, dass sie für die ganze Firma gilt; sie tut nicht so, als filtere sie.
- Die Akte hat zunächst fünf Reiter: Übersicht, Apps und Umgebungen, Arbeit, Wissen, Einstellungen. Variablen, Team und Verbindungen kommen mit ihren Schritten (S5, S4, S6); der Verlauf bleibt eine eigene Seite hinter dem Knopf der Akte.
- „Ein Ort je Einstellung“ lässt zwei benannte Ausnahmen zu: die Betriebsart als Kurzwahl am Menü der Projektkarte (S1) und dieselbe Skill-Karte am Mitarbeiter und in der Bibliothek (bis S8). Die Liste aller Einstellungen mit ihrem Ort steht in der README des Office.

## Nachtrag S6 (07.12.2026): Plugin, Verbindung, Bindung

Punkt 2 ist gebaut (`apps/api/src/plugins/`, Migration `0081`, Seite *Verbindungen* und Teil *Verbindungen* der Projektakte). Festgelegt wurde dabei:

- **Der Vertrag** (`plugins/contract.ts`, Fassung 1): Kennung, Name, gebotene Fähigkeiten, die Angaben zum Einrichten (und welche davon ein Zugang ist), deklarierte Rechte als Aktionsklassen, wohin die Kosten gehen (Verbrauchsbuch, Plan des Anbieters, nichts), der Ort der Verwaltung im Office, das Lesen der Verbindungen mit Zustand, wahlweise eine Prüfung beim Anbieter und wahlweise die Regel, welche Verbindungen ein Projekt aus seinen eigenen Einstellungen benutzt. Eine Verbindung trägt nie den Wert eines Zugangs und auch keinen Hinweis darauf.
- **Fünf Plugins über den fünf Speichern:** `model` (Schlüssel der Modellanbieter und was die Plattform stellt), `coder` (Coding-CLIs je Rechner und der Cloud-Arbeitsplatz), `github` (Installationen der App und der Zugang der Plattform), `mcp` (MCP-Server), `host` (wohin Apps ausgeliefert werden, und das Cloudflare-Konto der Plattform). Keine Tabelle wurde verschoben. Angelegt und geändert wird jede Verbindung weiter auf ihrer bisherigen Seite; die Seite *Verbindungen* zeigt Zustand und Nutzung und verlinkt dorthin.
- **Vier Zustände:** bereit, ungeprüft (gilt als nutzbar), gerade nicht nutzbar (nichts ist kaputt: Rechner aus, Server abgeschaltet, CLI ruht) und gestört, mit dem Grund in den Worten des Anbieters.
- **Drei Wege zu einer Bindung** (`plugins/capabilities.ts`). *Jede:* Das Projekt nutzt jede nutzbare Verbindung des Kontos (Sprachmodell, MCP). *Abgeleitet:* Die Verbindung folgt aus einer Einstellung des Projekts und wird dort geändert (Repository aus dem Besitzer des Repositories, Code umsetzen aus Ort der Umsetzung und Coding-CLI). *Gewählt:* Der Owner bindet eine Verbindung (`project_bindings`); bis dahin gilt, was das Plugin am Projekt beobachtet (App ausliefern; später Stimme, Bild, Rendern, Veröffentlichen). Gespeichert wird also nur die Wahl, alles andere wird berechnet. So bleibt es bei einem Ort je Einstellung.
- **Was ein Projekt braucht:** ein Sprachmodell immer; das Repository, wenn es eines hat; Code umsetzen, wenn es nur auf den Rechnern des Owners arbeitet; dazu jede Fähigkeit, die der Owner gebunden hat. Fehlt Sprachmodell oder Repository, unternimmt der Autopilot in diesem Projekt keinen Schritt und nennt den Grund. Fehlt etwas anderes, warten nur die Schritte, die es brauchen.
- **Zwei Wartegründe:** „Keine Verbindung für eine Fähigkeit“ (`no_binding`: nichts bietet sie, oder die gebundene Verbindung gibt es nicht mehr) und „Verbindung nicht erreichbar“ (`connection`: was sie bietet, ist gerade nicht nutzbar). Ein geparkter Schritt trägt seine Ursache (`workflow_waits.cause`): Kontingent oder Verbindung.
- **Vier Aktionsklassen** `publish`, `secrets`, `spend` und `infra`: fest, mit Freigabe auf jeder Stufe.

Enger als geplant, und deshalb offen:

- Das Werkzeug, mit dem ein Agent eine Fähigkeit anfordert (Masterplan P1), ist nicht gebaut. Es kommt mit dem ersten Plugin, das selbst handelt (S9, Video-Plan).
- Der Vertrag sagt, wohin die Kosten eines Plugins gehen. Ans Verbrauchsbuch melden weiter nur die Stellen, die es schon taten (Modellaufrufe); ein Plugin schreibt dort noch nichts selbst.
- Die Angaben zum Einrichten stehen im Vertrag, eingegeben werden sie auf den bisherigen Seiten. Hosting-Verbindungen sind beobachtet (aus dem Manifest und den Deployments), nicht eingerichtet: Die Plattform hat dort keinen Zugang; den bekommt sie mit der Projektfabrik (S7).
- Der Rahmen, der eine einzelne Freigabe ersetzen kann (Redaktionsplan, Geldrahmen, Freigabe am Anfang der Projektfabrik), ist als Satz an der Klasse hinterlegt und nicht gebaut. Noch kein Werkzeug fällt in eine der vier Klassen.
- Die Bindung für „App ausliefern“ nennt eine Verbindung je Projekt, auch wenn dessen Apps auf zwei Zielen laufen. Je App wird mit S7 gebunden.
- SD4 bleibt offen: Modelle, Werkzeuge und Rechner behalten ihre Namen und Seiten. *Verbindungen* ist dazugekommen und ersetzt keine davon.

## Verifikation

S1, S2, S3, S5 und S6 sind gebaut; ihre Abnahmen und Belege stehen im Strukturplan, Abschnitt 4. Die übrigen Punkte dieser ADR sind Vorschlag, bis ihr Schritt gebaut ist.
