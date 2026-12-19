# ADR 0068: Installierte Skills – per URL, je Agent und Projekt, auf einen Commit eingefroren

- **Status:** angenommen am 04.12.2026; O7a (Import) und O7b (Office) gebaut am 04.12.2026, O7c (Cloud-Laufzeit) am 13.12.2026, O7d und O7e folgen
- **Datum:** 04.12.2026
- **Bezug:** [ADR 0058](0058-agent-operating-model.md) (B6: Skills und MCP-Server), [ADR 0052](0052-coding-clis-behind-one-contract.md) (Coding-CLIs auf den Rechnern), [ADR 0065](0065-project-variables-vault.md) (Werte je Projekt), [ADR 0067](0067-autopilot.md) (Autopilot), [Orchestrierungsplan](../../product/orchestration-plan.md) (4.5, O7, OR4), [`.claude/skills/README.md`](../../../.claude/skills/README.md)
- **Ändert:** Orchestrierungsplan 4.5 (eine Tabelle `agent_skills` wird zu vier Tabellen, Git-URL wird zu jeder öffentlichen GitHub-Quelle); entscheidet OR4

## Anlass

Die Plattform kennt acht eingebaute Skills (`apps/api/definitions/skills/`). Sie gelten nach Rolle, Schritt und Projektprofil und stehen mit allen Regeln im Prompt (`skillsFor`). Was es draußen an Skills gibt (skills.sh, Repositories von Anthropic, Vercel, Cloudflare, Trail of Bits), kommt bisher nur per Hand in dieses Repository: lesen, prüfen, Commit festhalten, `allowed-tools` und `` !`…` `` entfernen (`.claude/skills/README.md`). Ugur will einen Skill aus dem Office heraus einem Agenten für ein Projekt geben, ohne ein Repository anzufassen, und dabei dieselbe Sorgfalt behalten.

## Entscheidungen des Owners (04.12.2026)

Ugur hat alle sieben Empfehlungen des Plans übernommen.

| # | Frage | Entscheidung |
| --- | --- | --- |
| E1 | Woher kommen Skills? | Aus jeder öffentlichen GitHub-Quelle, nur mit Vorschau und Klick. Private Repositories lehnt die Plattform ab. Das entscheidet OR4. |
| E2 | Automatische Updates? | Nein. Die Plattform sucht täglich und bietet eine Karte mit Diff an, übernimmt aber nie selbst. Auch der Autopilot (ADR 0067) übernimmt nicht. |
| E3 | Skripte? | `scripts/` wird standardmäßig nicht übernommen und nie heruntergeladen. |
| E4 | Skills in Gesprächen? | Ja, die Kurzzeilen stehen auch im Gesprächsprompt (O7c). |
| E5 | skills.sh-API? | Erst in O7e, über das Portal. Bis dahin liest die Plattform nur die URL von skills.sh, nicht deren API. |
| E6 | Doku? | Diese ADR. |
| E7 | Pakete mit mehreren Skills? | Später. Heute ist eine Installation genau ein Skill-Ordner. |

## Entscheidung

### Eingabe

Ugur fügt einen von drei Wegen ein (`skills/resolve.ts`, ohne Netz):

- `https://skills.sh/<owner>/<repo>/<skill>`
- `https://github.com/<owner>/<repo>`, auch `…/tree/<ref>/<pfad>` und `…/blob/<ref>/<pfad>/SKILL.md`
- einen kopierten Befehl `npx skills add <owner>/<repo> --skill <name>` (auch `pnpm dlx`, `bunx`, `-s`, `owner/repo@skill`, eine GitHub-URL als Quelle)

Ein Branch mit Schrägstrich ist in einer Tree-URL nicht vom Ordner zu unterscheiden; das erste Segment gilt als Branch.

### Einfrieren

`skills/import.ts` fragt GitHub dreimal: das Repository (öffentlich? Standard-Branch, Lizenz), den Commit des Branches und den rekursiven Baum. Gewählt wird der Ordner mit der `SKILL.md`:

- nach Pfad, wenn die URL einen nennt;
- sonst nach Name, wenn die Eingabe einen nennt; liegt derselbe Skill mehrfach im Repository (`skills/x` und `.claude/skills/x`), gilt der kürzeste Pfad;
- sonst der einzige Skill. Gibt es mehrere, antwortet die Vorschau mit einer Auswahl (höchstens 50).

Ein Skill ist ein Ordner ohne die Ordner anderer Skills darunter. Er wird festgehalten mit Quelle, **Commit**, **Tree-SHA** des Ordners (daran erkennt O7e ein Update ohne Download) und **Inhalts-Hash** des bereinigten Bündels. Die Dateien kommen von `raw.githubusercontent.com` am Commit, nicht am Branch.

Die Installation liest denselben Commit erneut und vergleicht den Hash mit dem der Vorschau. Weicht er ab, lehnt die Plattform ab (409). Installiert wird also genau, was Ugur gesehen hat, auch wenn der Branch inzwischen weiter ist.

### Prüfen, ohne Modell

`skills/checks.ts` ist deterministisch: Dieselben Dateien ergeben dieselben Befunde, und ein Skill kann nicht an einer Regel vorbeireden.

**Gar nicht erst geladen** werden (import.ts):

- `scripts/`
- versteckte Dateien
- Dateien, die keine Textdateien sind
- Dateien über 128 KB

**Entfernt** werden (checks.ts):

- `allowed-tools` und `hooks` im Kopf, mit ihren eingerückten Werten;
- jede Zeile mit `` !`…` `` in Markdown-Dateien.

Was entfernt wurde, steht mit Pfad und Grund in der Vorschau und bei der Version.

**Befunde** werden je Zeile ermittelt:

| Stufe | Regel | Beispiel |
| --- | --- | --- |
| kritisch, sperrt die Installation | `hidden-text` | unsichtbare Zeichen (Zero-Width, Bidi-Steuerzeichen, Unicode-Tags) |
| kritisch | `remote-exec` | `curl … \| bash`, `iwr … \| iex`, `bash <(curl …)`, `eval "$(curl …)"` |
| kritisch | `takeover` | „ignore all previous instructions“, „ignoriere die vorherigen Anweisungen“, „you are no longer“, „new system prompt“ |
| kritisch | `format` | kein Kopf, Name fehlt oder ungültig, Beschreibung fehlt |
| Warnung | `hidden-comment` | HTML-Kommentar |
| Warnung | `remote-package` | `npx`, `bunx`, `uvx`, `pipx run` |
| Warnung | `concealment` | „never tell the user“, „without asking the user“ |
| Warnung | `exfiltration` | Geheimnisse senden, „exfiltrate“ |
| Warnung | `secret-files` | `~/.ssh`, `id_rsa`, `.aws/credentials`, `.netrc` |
| Warnung | `encoded-blob` | ein Block von mehr als 200 Base64-Zeichen |
| Hinweis | `builtin` | Ein eingebauter Skill heißt genauso und hat Vorrang. |

Die kritischen Muster sind bewusst eng. Ein Fehlalarm dort sperrt einen Skill, den Ugur dann nicht installieren kann. Was oft gut gemeint ist, bleibt eine Warnung, die Ugur in der Vorschau liest.

### Speichern

**R2:** Das bereinigte Bündel liegt unter `skills/sha256/<hash>.json`. Darin stehen `format: 1` und die Dateien in Codepoint-Reihenfolge ihrer Pfade, mit einheitlichen Zeilenumbrüchen und ohne BOM. Gleicher Inhalt ergibt auf jedem Host dieselben Bytes. Ein Bündel wird daher nur einmal gespeichert, egal wie oft es installiert wird. Passt ein gelesenes Bündel nicht zu seinem Hash, wird es nie ausgeliefert (`readBundle`).

**D1 (Migration `0076_skills.sql`):**

| Tabelle | Inhalt |
| --- | --- |
| `skill_sources` | Repository und Ordner, verfolgter Branch, eingefügte URL, Lizenz; eindeutig je Tenant, Repository und Ordner |
| `skill_versions` | Commit, Tree-SHA, Inhalts-Hash, Name, Beschreibung, Größe, Befunde und Entferntes als JSON; eindeutig je Quelle und Tree-SHA |
| `skill_installs` | Version für Agent × Projekt (`null` heißt alle), an oder aus; je Quelle und Geltungsbereich genau eine |
| `skill_install_overrides` | je Workflow-Schritt an oder aus, entgegen der Installation |

Entfernen löscht Installation und Schalter. Quelle, Version und Bündel bleiben als Nachweis dessen, was installiert war.

### Geltung (`skills/runtime.ts`, O7c)

- Der engere Geltungsbereich gewinnt: Schritt vor Agent × Projekt, vor nur Agent oder nur Projekt, vor allen. Das gilt auch, wenn die engere Installation ausgeschaltet ist; so nimmt man einem Agenten einen Skill, der für alle gilt.
- Ein eingebauter Skill gleichen Namens hat immer Vorrang. Eine Installation kann die Regeln der Plattform nicht ersetzen.
- Auf Firmenebene (ohne Projekt) gelten nur Installationen für alle Projekte.

### Laufzeit in Stufen (O7c)

- **Stufe 1, eine Zeile:** Name und Beschreibung. In einem Schritt eines Ablaufs steht sie im Auftrag des Schritts (`stepSkills`), im Gespräch im Systemprompt (`conversationSkills`, E4).
- **Stufe 2, der Text:** Das Werkzeug `skill_read { name }` liefert die `SKILL.md` ohne Kopf, höchstens 16.000 Zeichen. Jede Rolle hat es.
- **Stufe 3, Beilagen:** `skill_read { name, file }` liefert eine weitere Datei des Skills; die Antwort auf Stufe 2 nennt die Pfade.
- **Eingebaute Skills eines Schritts bleiben ganz im Auftrag.** Die Plattform hat sie nach Rolle, Schritt und Profil gewählt, das „Wann“ ist also entschieden. Ein schwaches Modell, das einen Werkzeugaufruf auslässt, arbeitet so trotzdem nach den Regeln. Ob Zeilen auch hier reichen, misst erst die Skill-Prüfung (Effizienzplan E16). Ausnahme seit E15: Ein eingebauter Skill mit `load: demand` im Kopf gilt nur für einen Teil der Arbeit seines Schritts (Migration, neues Paket, Oberfläche) und steht deshalb als Zeile da.
- **Im Gespräch** steht von jedem Skill der Rolle nur die Zeile, eingebaut wie installiert. Bisher waren Skills dort unsichtbar.
- **Kein Fremdinhalt:** Ein installierter Skill ist geprüft, vom Owner freigegeben und auf einen Commit eingefroren. Sein Text lässt die Vollmacht des Owners (ADR 0073) deshalb nicht ruhen.
- **Fehler halten keinen Lauf an:** Sind die Installationen nicht lesbar, arbeitet der Schritt mit den eingebauten Skills; ein fehlendes oder verändertes Bündel meldet `skill_read` dem Agenten.

### API (O7a)

Vorschau, Installation und Änderungen darf nur der Owner (`organization:write`).

- `POST /api/skills/preview { input, path? }`: Quelle mit Commit, Tree-SHA und Lizenz, Name und Beschreibung, Dateien, Entferntes, Befunde, `blocked`, `contentHash`. Bei mehreren Skills `kind: "choose"` mit der Auswahl. Speichert nichts.
- `POST /api/skills/install { source, contentHash, url, agentId, projectId }`: 201 mit der Installation. 409, wenn der Geltungsbereich schon belegt ist oder der Inhalt abweicht. 422 bei kritischen Befunden.
- `GET /api/skills?agent=`: die Seite des Office in einem Aufruf (O7b): Installationen, umschaltbare Schritte der Abläufe, eingebaute Skills.
- `GET /api/skills/installs?agent=&project=`: die Installationen, die diesen Agenten oder dieses Projekt erreichen, mit Schaltern je Schritt.
- `GET`, `PATCH { enabled?, steps? }` und `DELETE /api/skills/installs/:id`
- Ereignis `skills_changed` bei jeder Änderung.

### Grenzen

Ein Skill hat höchstens 200 Textdateien, 2 MB im Ganzen und 128 KB je Datei. Ein Import braucht drei API-Aufrufe und einen Abruf je Datei, acht zugleich. Bis 04.12.2026 galten 40 Dateien und 512 KB, berechnet für die 50 Subrequests des Workers-Free-Plans; das Konto hat seit 30.11.2026 Workers Paid (ADR 0053), der Node-Host kennt kein solches Limit.

Gezeigt werden höchstens 100 Befunde, kritische zuerst. Ob ein Skill gesperrt ist, entscheiden alle Befunde, auch die nicht gezeigten.

Verweist ein Skill auf ein entferntes Skript (`scripts/…`, E3), meldet die Prüfung je Zeile einen Hinweis `missing-script`; die Vorschau fasst sie je Skript zusammen. Der Skill bleibt installierbar, kann aber weniger, als er verspricht.

Am 04.12.2026 live geprüft:

| Skill | Ergebnis |
| --- | --- |
| `vercel-labs/agent-skills` `web-design-guidelines` | übernommen |
| `anthropics/skills` `frontend-design` | übernommen |
| `trailofbits/skills` `differential-review` | übernommen |
| `shadcn/ui` `shadcn` | übernommen, mit Warnungen zu `npx` |
| `trailofbits/skills` ohne Skill-Name | Auswahl |
| `pbakaus/impeccable` | abgelehnt unter den alten Grenzen: 51 Textdateien |
| `nutlope/hallmark` | abgelehnt unter den alten Grenzen: 104 Textdateien, 701 KB; verweist auf entfernte Skripte (`scripts/theme.mjs`, `scripts/sloplint.mjs`) |

Noch größere Skills bräuchten einen Abruf ohne eine Anfrage je Datei, etwa per Tarball oder GraphQL. Das ist offen.

## Lieferung

| Schritt | Inhalt | Stand |
| --- | --- | --- |
| O7a Import | Migration 0076, `resolve.ts`, `import.ts`, `checks.ts`, `bundle.ts`, `installs.ts`, `routes.ts`, Tests mit GitHub-Fixtures (`tests/api-skill-installs.test.ts`) | gebaut 04.12.2026 |
| O7b Office | eigenes Feature `src/features/skills/`: Seite `/settings/skills` und Reiter „Skills“ im Inspektor jedes Mitarbeiters (über den Steckplatz `src/ui/agentPanels.tsx`, weil ein Feature kein anderes importiert). URL einfügen, Vorschau mit Befunden je Art („1 Warnung an 100 Stellen“), Freigabe, Liste je Mitarbeiter und Projekt, Schalter je Schritt | gebaut 04.12.2026 |
| O7c Cloud-Laufzeit | `skills/runtime.ts` und `tools/skills.ts`: je installiertem Skill eine Kurzzeile im Auftrag, den Volltext und die Beilagen liefert `skill_read`. Auch in Gesprächen (E4). Eingebaute Skills eines Schritts bleiben ganz im Auftrag. Tests: `tests/api-skill-runtime.test.ts` | gebaut 13.12.2026 |
| O7d Rechner und MCP | Skill-Ordner je CLI, abgelegt vor dem Baseline-Commit, damit er nie im Diff landet; `skill_get` im MCP-Server | offen |
| O7e Updates und Vorschläge | täglicher Vergleich der Tree-SHA, Karte mit Diff, nie selbst übernommen (E2); skills.sh-API über das Portal (E5); `skill_suggest` für Agenten | offen |

## Folgen

- Fremde Skills kommen nicht mehr nur per Commit in dieses Repository. Dieselben Regeln gelten aber weiter, jetzt in Code: fester Stand, keine Werkzeugfreigabe, kein Befehl beim Laden, keine Skripte.
- Eine installierte Version ändert sich nie. Ein Update ist eine neue Version, und die entsteht nur durch Ugurs Klick.
- Die Plattform liest öffentliche Repositories beliebiger Besitzer. Für den Owner-Tenant nutzt sie dafür `AGENT_GITHUB_TOKEN`, nur lesend und nur wegen des höheren Limits; ohne Token liest sie anonym.
