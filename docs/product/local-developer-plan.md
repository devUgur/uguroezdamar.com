# Plan: Entwickler arbeitet lokal, Team arbeitet ohne Abnahme durch den Owner

> **Fahrplan ersetzt (30.11.2026):** Stand, Zielbild und Reihenfolge stehen jetzt im [Masterplan Office](office-master-plan.md). Dieses Dokument bleibt als Verlauf und Detailquelle erhalten; bei Widerspruch gilt der Masterplan.

**Stand:** 29.11.2026. Grundlage: [Durchstich-Plan](durchstich-plan.md), [ADR 0036](../architecture/decisions/0036-isolated-workstations-and-previews.md) (Workstation), ADR 0042 (lokale Nodes, Entwurf von Codex, noch nicht im Repository), [ADR 0046](../architecture/decisions/0046-one-github-app-from-a-manifest.md) (GitHub App).

## Ziel in einem Satz

Der Owner beschreibt einen Wunsch. Danach plant, baut, prüft und liefert das Team selbst bis zum gemergten PR. Der Owner greift nur ein, wenn eine harte Regel es verlangt (z. B. Release nach `main` dieses Repositories oder neue Abhängigkeiten mit Risiko).

## Was der erste echte Durchlauf gezeigt hat

| Befund | Ursache | Stand |
| --- | --- | --- |
| Commit scheiterte mit 403 | Persönlicher Token statt App | behoben (ADR 0046) |
| Ablauf sprang ohne PR zur QA | Schritt galt als fertig, sobald der Agent antwortete | behoben (`a6a0e71`) |
| Freigabe-Karte nannte falsches Ziel | „→ dev“ fest eingetragen | behoben (`54d4175`) |
| QA kann nicht bestehen | Kein Ort, an dem Code **läuft**: Repo ohne CI, Workstation braucht Workers Paid | **offen, Kern dieses Plans** |
| Owner soll abnehmen | Jeder Ablauf endet in `awaiting_acceptance`, es gibt kein Merge-Werkzeug | **offen** |

Der Entwickler (DeepSeek in der Cloud) arbeitet heute nur über die GitHub-API: Er liest Dateien und schreibt ganze Dateien zurück. Er kann nichts installieren, nichts bauen und keinen Test laufen lassen. Für echte Entwicklung reicht das nicht.

## Was schon da ist

| Baustein | Wo | Zustand |
| --- | --- | --- |
| `code_verify` mit austauschbarem Weg (Workstation oder CI) | `apps/api/src/tools/verify.ts` | im Repository |
| Allowlist der Befehle (`install`, `check`, `test`, `lint`, `typecheck`, `build`), Ausgabe gekürzt und geschwärzt | `apps/api/src/workstation/commands.ts` | im Repository |
| Workstation in Cloudflare Containers, Git nur lesend über Gateway, kein Token im Container | ADR 0036 | Code fertig, braucht Workers Paid |
| Lokale Nodes: Inventar (`pnpm ugur node inspect`), Kopplung mit Einmal-Code, Ed25519-Schlüssel, ausgehender WebSocket mit Challenge | ADR 0042, `tooling/cli/src/commands/node.ts`, `apps/api/src/nodes/`, `NodeSession` | **nur in der Arbeitskopie von Codex**, ohne Tests, nicht deployt |
| Auf diesem Rechner | Docker 28 rootless mit seccomp, Claude Code 2.1, Codex CLI 0.42 | vorhanden |

## Zwei Arten, lokal zu arbeiten

**A. Lokaler Prüf-Node.**
- **Was:** Der Entwickler bleibt in der Cloud. `code_verify` bekommt einen dritten Weg `node`: Der Rechner des Owners klont den Branch in einen frischen, rootlosen Container und führt nur die Befehle der Allowlist aus. Danach kommt das Ergebnis zurück.
- **Löst:** QA bekommt echte Testnachweise, ohne CI im Ziel-Repo und ohne Workers Paid.
- **Löst nicht:** Der Entwickler selbst bleibt schwach.

**B. Lokaler Coding-Agent als Entwickler.**
- **Was:** Der Schritt „Umsetzung“ geht als Auftrag an den Node. Dort arbeitet ein Coding-CLI (Claude Code oder Codex) im Container an einem frischen Klon:
  - Es liest den Code, ändert ihn, installiert, testet und behebt Fehler, bis die Prüfung grün ist.
  - Zurück an die Plattform geht nur ein **Diff** mit Testprotokoll.
  - Die Plattform committet ihn über die GitHub App auf `agent/…`, unter derselben Policy wie heute, und öffnet den PR.
- **Ergebnis:** Der Node bekommt nie einen GitHub-Zugang. Das Modell läuft über das Abo oder den Schlüssel des Owners und nicht über DeepSeek-Kosten.

**Empfehlung: hybrid, mit B als Hauptweg.**

Die Cloud orchestriert, das Abo arbeitet. Die meisten Token entstehen beim Bauen: Dateien lesen, ändern, Fehler beheben. Genau das übernimmt das Coding-CLI über das Abo. Die Cloud-Modelle schreiben nur noch kurze Texte (Rückfragen, Plan, QA-Urteil) und kosten damit wenig. A ist dabei kein eigener Weg, sondern der kleinste Teil von B: derselbe Container, derselbe Auftragsvertrag, nur ohne CLI. Deshalb wird A zuerst gebaut, ist aber in wenigen Tagen durch.

**Wer was wo macht:**

| Arbeit | Rechner online | Rechner aus |
| --- | --- | --- |
| Rückfragen, Plan, Konzeptprüfung (Chef, Planer) | Cloud, günstiges Modell | Cloud, günstiges Modell |
| Umsetzung (Entwickler) | **lokal: Claude Code oder Codex über das Abo** | Cloud-Entwickler (DeepSeek) über die GitHub-API, wie heute |
| Bauen und Testen (`code_verify`) | **lokal im Container** | CI des Repos; später Cloud-Workstation (Workers Paid) |
| QA-Urteil (Reviewer) | Cloud, liest Diff und Laufnachweis | Cloud |
| Commit, PR, Merge, Issues | Plattform über die GitHub App | Plattform über die GitHub App |

**Regeln dafür:**
- Die Plattform entscheidet je Auftrag. Gibt es einen Node, der online ist und passt, läuft der Auftrag lokal, sonst in der Cloud. Die Wahl steht im Verlauf.
- Ein Auftrag wartet höchstens eine einstellbare Zeit auf einen Node, danach greift die Cloud.
- Private Daten wechseln nie still den Ort: Bei Datenrichtlinie `strict` geht der Auftrag nur an einen Node oder Anbieter, der dafür freigegeben ist.
- Die Kosten erscheinen je Ort unter Verbrauch. Ein Lauf über das Abo zählt Laufzeit statt Token.

## Sicherheitsregeln (aus ADR 0036 und 0042 übernommen, gelten für A und B)

- **Kein Shell-String vom Modell:** Der Node führt keinen Shell-String aus, den ein Modell geliefert hat. Bei A laufen nur die Befehle der Allowlist. Bei B läuft das CLI **im** Container, nie auf dem Host.
- **Container:** rootless, nicht privilegiert, ohne Docker-Socket und Host-Pfade, mit Grenzen für CPU, RAM, Platte und Zeit. Er wird nach dem Lauf immer gelöscht.
- **Git:** Der Klon läuft über die Plattform, nur lesend und nur für das eine Repository. Pushen kann der Node nicht.
- **Netz:**
  - Bei A nur die Paketregistries.
  - Bei B zusätzlich genau der Modellanbieter des CLI.
- **Zugangsdaten:** Die Anmeldung des CLI liegt nur im Container des Laufs, nie in Logs oder Diffs.
- **Auftrag:** Jeder Auftrag ist kurzlebig, an Mandant, Projekt und Lauf gebunden und idempotent. Ein Widerruf beendet die Verbindung.
- **Datenrichtlinie:** Ist ein Projekt auf `strict`, darf ein CLI mit einem auswertenden Anbieter dort nicht arbeiten. Die Plattform prüft das vor dem Auftrag.

## Weg ohne Owner-Abnahme

Heute braucht ein Ticket drei Owner-Klicks: Plan freigeben, PR freigeben, abnehmen. Vorschlag für Projekte auf Autonomiestufe „max“:

1. **Plan:** wird nach der Konzeptprüfung des Planers automatisch freigegeben. Rückfragen gehen weiter an den Owner, aber nur, wenn der Chef sie wirklich braucht.
2. **PR:** wird ohne Freigabe geöffnet (heute schon ab „hoch“).
3. **Abnahme:** QA mit **Laufnachweis** (`code_verify` passed, über A, B oder CI) ersetzt die Abnahme. Ohne Laufnachweis wartet es weiter auf den Owner. Das ist die Sicherung gegen „grün geredet“.
4. **Merge:** ein neues Werkzeug `repo_merge_pull_request`, nur nach bestandener QA mit Laufnachweis und grüner CI. Es gilt nur im Zielbranch des Projekts und nie im Repository dieser Plattform (AGENTS.md: `main` nur per PR mit dem Owner).
5. **Harte Regeln bleiben:** CI/Deploy-Konfiguration, Freigaberegeln, neue Repositories, Release nach `main` in Projekten mit `dev`.

## Schritte

| Nr. | Schritt | Ergebnis |
| --- | --- | --- |
| L0 ✓ | **Node-Arbeit von Codex übernehmen** (erledigt 29.11.2026, `5958f5e`): prüfen, Tests für Kopplung, Challenge, Widerruf und Rate-Limit, Migration neu nummerieren, isoliert prüfen, auf `dev` | Rechner im Portal gekoppelt und „online“ |
| L1 ✓ | **Auftragsvertrag und Prüf-Executor (A)** (erledigt 30.11.2026, ADR 0042 Nachtrag): `code_verify` Weg `node`, rootloser Container, Allowlist, Klon über Plattform-Gateway, Ergebnis mit Hash; Scheduling: Projekt hat online Node → `node`, sonst Workstation, sonst CI | QA prüft PR #7 mit echtem markdownlint-Lauf |
| L2 ✓ | **Abnahme durch QA bei Stufe „max“, Merge durch die Plattform** (erledigt 30.11.2026, `workflow/complete.ts`): kein Werkzeug für Modelle, sondern ein fester Schritt nach bestandener QA. Gemergt wird nur ein offener PR von `agent/…` in den Zielbranch, dessen Head-Commit genau den grünen Lauf hat, per Squash; danach Issue schließen, Ticket erledigt, Sprint weiter. Unter „max“, im Repository der Plattform oder bei abweichendem Commit wartet das Ticket mit Grund auf Ugur. `POST /api/tasks/:id/delivery/complete` holt das für ein wartendes Ticket nach | Ticket 1 von „README und CI“ wird ohne Owner gemergt |
| L3 ✓ | **Coding-Agent (B)** (Claude Code erledigt 30.11.2026, ADR 0042 Nachtrag; Codex folgt): Auftrag „Umsetzung“ an den Node, CLI im Container, Diff zurück, Commit über App; Fallback Cloud-Entwickler, wenn kein Node online ist | Ticket 2 und folgende baut der lokale Entwickler |
| L4 | **Sprint ohne Eingriff:** Rest der Initiative läuft durch, danach zweites Projekt (D5) | Vorhaben „erledigt“, Kosten unter Verbrauch |

**Später:**
- Mehrere Nodes je Mandant.
- Fremde Mandanten (ADR 0042 Gate 6).
- Workers Paid für Cloud-Workstations, wenn der Rechner aus ist.

## Entscheidungen des Owners (29.11.2026)

1. **Weg:** hybrid wie oben. Das Abo leistet die Arbeit, die Cloud orchestriert. Reihenfolge L0 → L1 → L2 → L3.
2. **CLI:** Claude Code und Codex, je Projekt wählbar, hinter demselben Auftragsvertrag.
3. **Autonomie:** `mein-neues-projekt` läuft bis zum Merge ohne den Owner, aber nur mit Laufnachweis.
4. **Node-Arbeit von Codex:** wird übernommen, geprüft, mit Tests ergänzt und auf `dev` committet (L0).
