# ADR 0042: Hybrid-Ausführung mit lokalen Nodes

- Status: angenommen (Gates 1–3 umgesetzt und im Repository seit 29.11.2026); Ausführung und Scheduling folgen nach dem Plan für den lokalen Entwickler
- Datum: 2026-11-27
- Beteiligte: Projektverantwortlicher
- Ergänzt: [ADR 0036](0036-isolated-workstations-and-previews.md), [ADR 0040](0040-platform-core-and-providers.md)

## Kontext

Die Cloud-Control-Plane und die isolierte Cloudflare-Workstation existieren bereits. Der Architekturvorschlag ergänzt einen zweiten Ausführungsort: vom Owner oder später einem Mandanten betriebene Nodes mit lokaler CPU, GPU, Docker und lokalen Modellservern. Ein Node darf nicht mit dem Portal-Service-Token, einem Cloudflare-Token oder einem allgemein verwendbaren GitHub-Zugang ausgestattet werden. Das API-Backend ist derzeit an das Owner-Portal und dessen Mandantenmodell gebunden; ein beliebiger Remote-Node kann daher noch nicht sicher registriert werden.

## Entscheidungsvorschlag

### Control Plane und Ausführung bleiben getrennt

- `apps/api` bleibt für Identität, Aufgaben, Projektfreigaben, Policies, Scheduling, Kosten und Audit zuständig.
- Ausführung erfolgt hinter einem gemeinsamen `ExecutionPort`. Cloudflare Container bleiben Standard für Cloud-Ausführung. Ein lokaler Node ist ein explizit freigegebener, unabhängiger Adapter und wird nicht in `WorkstationPort` hineingezwängt.
- Modellanbieter und Ausführungsort sind orthogonal: Ein lokaler Node kann ein lokales Ollama-/OpenAI-kompatibles Modell bereitstellen; ein Cloud-Run kann einen freigegebenen Anbieter nutzen.
- Scheduling berücksichtigt Projektfreigabe, benötigte Fähigkeiten, Online-Status, Ressourcen, Datenrichtlinie und Kostengrenze. Bei keinem passenden Node wird der Lauf abgewiesen oder nach sichtbarer Policy auf Cloud-Ausführung zurückgefallen; private Daten fallen nie stillschweigend auf einen anderen Ausführungsort.

### Enrollment und Verbindung

- Enrollment wird ausschließlich von einer authentifizierten Owner-/Tenant-UI initiiert. Es verwendet ein zufälliges, einmaliges, kurzlebiges Pairing-Geheimnis; serverseitig wird nur dessen Hash gespeichert. Der Code wird an einen Tenant und optionale Projekte gebunden, atomar verbraucht und nach einem Fehlversuchlimit gesperrt.
- Danach besitzt der Node eine eigene widerrufbare Ed25519-Identität. Der private Schlüssel wird lokal generiert, mit einer 14+ Zeichen Passphrase über scrypt und AES-256-GCM verschlüsselt und in `~/.ugur/nodes` mit POSIX-Modus `0600` oder einer Windows-ACL auf die aktuelle Benutzer-SID beschränkt gespeichert. Die Passphrase wird bei jedem Start verdeckt abgefragt und nie gespeichert. Portal-/Worker-Service-Secrets werden nie an Nodes ausgegeben.
- Nodes bauen ausgehend eine TLS-gesicherte WebSocket-Verbindung auf. Das API-Ende verwendet ein Durable Object mit Hibernation, Ed25519-Challenge-Auth, begrenzter Nachrichtengröße, pro-Node Verbindungsrate, 15-Sekunden-Authentifizierungsfenster, 90-Sekunden-Heartbeat-Timeout, Backoff und Reconnect. Jede Verbindung bekommt eine neue 256-Bit-Challenge; die Signatur ist domain-separated und nur für die registrierte Node-ID gültig. Lange Poll-Loops oder vom Cloud-Worker initiierte eingehende Verbindungen werden vermieden.
- Jeder Arbeitsauftrag ist kurzlebig, signiert, tenant-/projekt-/run-gebunden, idempotent und mit Capability-, Ressourcen-, Laufzeit- und Datenklassengrenzen versehen. Ergebnisse enthalten Output-Redaktion, Hashes und Laufstatus. Widerruf beendet die Verbindung und verwirft noch nicht gestartete Leases.

### Isolation und minimale Rechte

- Das Node-Agent-Programm führt selbst keine vom Modell gelieferte Shell-Zeile aus. Es validiert einen versionierten Auftragsvertrag und startet eine frische Workstation.
- Container-Execution verlangt standardmäßig Rootless-Engine, nicht privilegierte Container, non-root, read-only Root-Dateisystem, entfernte Linux-Capabilities, seccomp, CPU-/RAM-/Disk-/Zeitlimits und deaktivierten Netzwerkzugang. Der Docker-Socket und Host-Pfade werden nie an den Arbeitscontainer gereicht. Ist ein sicherer Executor nicht verfügbar, kann der Node höchstens lokal inventarisiert werden.
- Repository-Zugang wird über kurzlebige, eng auf Repository und Operation begrenzte Credentials vermittelt und weder gespeichert noch an Modell oder Container-Umgebung weitergegeben. Egress wird standardmäßig verweigert und nur über einen projektgebundenen Gateway geöffnet.
- Modelldienste werden nur als Fähigkeit mit Modell-ID und Ressourcenanforderung angekündigt. Credentials, Prompt-Inhalte und Modellantworten sind keine Capability-Metadaten.

### Mandantenfähigkeit und Self-Hosting

- Der erste produktive Node-Slice ist owner-only und nutzt bestehende Projektfreigaben. Tenant-Rollen, Abrechnung, Datenhaltung, Rate Limits und Node-Admins müssen vor externer Mehrmandantenfreigabe vollständig modelliert werden.
- Self-Hosting folgt erst nach Entkopplung der Control-Plane-Ports von Cloudflare und einer dokumentierten Installations-/Upgrade-/Backup-/Schlüsselrotation. Es wird kein zweiter Broker oder Agentenframework eingeführt, solange Durable Objects den Bedarf erfüllen.

## Implementierungsplan und Gates

1. **Inventar (umgesetzt):** `pnpm ugur node inspect` erkennt lokale CPU, Arbeitsspeicher, Docker-Sicherheitsmodus, NVIDIA-GPUs und Dienste auf den fest codierten Loopback-Adressen von Ollama/LM Studio. Keine Registrierung oder Aufgaben.
2. **Owner-Enrollment (umgesetzt):** API-D1 speichert Enrollment und Node projektgebunden. Der Pairing-Code ist zufällig, gehasht, zehn Minuten gültig, einmalig verbrauchbar und IP-rate-limited; unautorisierte Versuche speichern nur einen mit dem API-Service-Token gepfefferten IP-Fingerprint. Die API nimmt nur Ed25519-SPKI-Schlüssel an. Die Owner-Oberfläche zeigt den Code einmalig; `pnpm ugur node pair --stage dev|prod` fragt Code und Passphrase verdeckt ab und sendet nur den öffentlichen Schlüssel. Widerruf ist tenantgebunden und auditiert.
3. **Presence-Verbindung (umgesetzt):** `pnpm ugur node connect <node-id> --stage dev|prod` entsperrt den privaten Schlüssel lokal und baut ausgehend eine hibernierbare WebSocket-Verbindung auf. `NodeSession` validiert frische Ed25519-Challenges, begrenzt Nachrichten, Connections und Heartbeat-Ausfall; Status, CPU/RAM, Container- und Modellfähigkeiten werden im Portal gezeigt. Reconnect nutzt exponentiellen Backoff. Revocation schließt den Socket.
4. **Executor:** versionierter Task-Lease-Vertrag und isolierter, rootless Container-Adapter; nur lesende Tasks zuerst. Kill, Timeout, Netzwerkregeln, Quoten und Cleanup werden vor Schreibrechten belegt.
5. **Scheduling und Modelle:** capability-basiertes Routing unter Daten- und Kostenpolicy; explizite Fallback-Entscheidung, nachvollziehbare Metriken und Modelldiscovery ohne Secrets.
6. **Mehrmandant und Self-Hosting:** eigene Identitäts-/Rollenmodelle, getrennte Limits, operative Doku und Provider-Adapter vor externer Freigabe. Dazu gehört ein Netz je Container, das nur freigegebene Hosts erreicht: gebaut und auf Windows mit echten Containern belegt (Nachtrag „Netz der Container“).

Jedes Gate erfordert eine Dev-Abnahme. Die Node-Verbindung und Container-Ausführung werden nicht aktiviert oder deployt, bevor Authentifizierung, Isolation, Migration und Widerruf geprüft sind. Produktion bleibt eine separate Owner-Freigabe.

## Folgen

- Die lokale Capability-Inventur, Owner-Enrollment/Revocation und Presence-Verbindung sind implementiert. Nodes erhalten keine Aufgaben und führen nichts aus.
- Capability-Scheduling und lokale Befehlsausführung sind noch nicht implementiert; deren Verträge sind durch diese Entscheidung festgelegt.
- Der verschlüsselte private Schlüssel kann durch den Node-Benutzer plus seine Passphrase entsperrt werden; privilegierte Malware auf dem Host bleibt eine Vertrauensgrenze. Deshalb verarbeitet der Node ausschließlich Presence, bis der Sandbox-Executor separat abgenommen ist.
- Rootless Docker senkt das Schadensausmaß, ersetzt aber keine Kernel-/Container-Isolation oder Egress-Policy.

## Quellen

- [Cloudflare Durable Objects: WebSockets und Hibernation](https://developers.cloudflare.com/durable-objects/best-practices/websockets/)
- [Docker Engine: Rootless Mode](https://docs.docker.com/engine/security/rootless/)

## Nachtrag 29.11.2026: übernommen für den hybriden Entwickler

Die Gates 1 bis 3 (von Codex gebaut) sind geprüft und mit Tests (`tests/execution-nodes.test.ts`) ins Repository übernommen. Sie sind der Schritt L0 im [Plan für den lokalen Entwickler](../../product/local-developer-plan.md). Gegenüber dem Entwurf gilt:

- **Projektbindung:** Ein Node gilt ohne Projekt für alle aktiven Projekte des Mandanten. Das ist der Normalfall für den hybriden Betrieb. Eine Bindung an genau ein Projekt bleibt möglich.
- **Mandant:** Die Node-Sitzung liest ihn aus der Zeile des Nodes und nicht mehr fest als Owner.
- **Heartbeat:** alle 4 Minuten, Ende der Sitzung nach 12 Minuten ohne Heartbeat. Ein Durable Object wacht damit seltener auf, und D1 bekommt weniger Schreibzugriffe. Läuft die Frist ab, wird der Node auch dann als offline markiert, wenn die Verbindung von Serverseite geschlossen wird.
- **Migration:** neu nummeriert als `0034_execution_nodes.sql`.

Gate 4 (Executor) folgt als L1: zuerst `code_verify` auf dem Node, danach das Coding-CLI im Container (L3).

## Nachtrag 30.11.2026: Gate 4, Prüf-Executor (L1)

- **Weg:** `code_verify` nutzt zuerst einen Node, der online ist, dann die Workstation, dann die CI (seit 07.12.2026 geht die eigene CI vor, siehe Nachtrag unten). Ein Node passt, wenn er online ist, in den letzten 12 Minuten gemeldet hat, für alle Projekte oder genau dieses gilt und Container meldet.
- **Auftragsvertrag (Version 1, `apps/api/src/nodes/port.ts`):**
  - Er enthält Commit-SHA, Schritte, Zeitgrenze, Ausgabegrenze und eine Quelle.
  - **Schritte:** Die Plattform leitet sie aus Lockfile und `package.json` ab: `install`, dann das Skript des Befehls aus der Allowlist. Jeder Schritt beginnt mit `pnpm`, `npm` oder `yarn`, Argumente nur aus einem engen Zeichensatz. Ein Shell-String ist nicht möglich. Fehlt `package.json` oder das Skript, gibt es keinen Lauf, sondern den Hinweis `no_check`.
  - **Quelle:** ein Pfad auf der API, mit der der Node verbunden ist, plus ein Einmal-Token. Der Token liegt nur als Hash und nur für die Dauer des Auftrags im KV. Die API holt das Archiv des Commits mit dem Zugang der GitHub App und gibt es weiter. Der Node bekommt nie einen GitHub-Zugang.
- **Ausführung (`tooling/cli/src/commands/node-job.ts`):**
  - **Container:** frischer Container je Schritt mit `node:24-bookworm-slim`, Root-Dateisystem schreibgeschützt, alle Capabilities entzogen, `no-new-privileges`.
  - **Grenzen:** 2 CPUs, 4 GB RAM, 1024 Prozesse.
  - **Mounts:** `/tmp` und das Home liegen im Speicher. Der Auftragsordner ist der einzige Mount vom Rechner (seit 07.12.2026 dazu ein leeres Volume je Auftrag für `node_modules`, siehe Nachtrag unten).
  - **Netz:** nur `install`, alle anderen Schritte laufen mit `--network none`.
  - **Grenzen und Aufräumen:** Zeitgrenzen je Schritt und für den ganzen Auftrag, danach `docker kill`. Der Ordner wird immer gelöscht.
  - **Ausgabe:** gekürzt und auf Token-Muster geprüft, auf dem Node und noch einmal auf der Plattform. Es läuft ein Auftrag zur Zeit.
- **Wiederverwendung:** Das Ergebnis gilt eine Stunde je Commit und Befehl. Die QA nutzt den Lauf des Entwicklers, statt ihn zu wiederholen. Jeder Lauf schreibt `sandbox_run` mit `way: node`.
- **Windows:** Docker Desktop meldet sich nicht als rootless, weil es in einer eigenen VM läuft. Diese VM gilt hier als Isolationsgrenze. Unter Linux wird rootless Docker empfohlen; der Container läuft mit der Benutzer-ID des Nodes.
- **Bekannte Grenze:** `install` hat offenes Netz und führt Lifecycle-Skripte aus. Für die eigenen Repositories des Owners ist das vertretbar. Für fremde Repositories braucht es vorher einen Registry-Proxy (Gate 6). Überholt: Nachtrag „Netz der Container“.

## Nachtrag 30.11.2026: der Entwickler auf dem Node (L3)

- **Wann:** Ein Node, der Claude Code meldet, übernimmt den Schritt „Umsetzung“. Bedingungen: online, Container vorhanden, Token hinterlegt, und das Projekt steht auf Autonomie „hoch“ oder „max“, Commits und PRs brauchen also keine Freigabe. Sonst arbeitet wie bisher der Entwickler in der Cloud.
- **Auftrag (`kind: implement`):**
  - Er enthält den Commit, auf dem gearbeitet wird: den Ticket-Branch, falls es ihn schon gibt, sonst den Zielbranch.
  - Dazu kommen der vollständige Prompt des Schritts (Ticket, Kriterien, Übergaben, Hinweis, Regeln), eine Zeitgrenze von 25 Minuten und die Quelle mit Einmal-Token.
  - Die Plattform sendet ihn, ohne zu warten. Die Antwort kommt über denselben WebSocket.
- **Auf dem Node (`tooling/cli/src/commands/node-implement.ts`):**
  - **Image:** eigenes Image `ugur-coder` mit fester Claude-Code-Version.
  - **Vorbereitung:** frischer Checkout, Ausgangsstand als lokaler Commit.
  - **Lauf:** `claude -p` im Container mit denselben Grenzen wie eine Prüfung. Netz ist nötig für die Modell-API und die Paketquellen. Der Token kommt nur als Umgebungsvariable in diesen Container.
  - **Rückgabe:** Danach sammelt der Node die geänderten Dateien ein: höchstens 40, zusammen 600 KB, kein Binär, kein `node_modules`. Dann prüft er sie selbst mit `install` und `check`. Die CLI committet und pusht nie.
- **Anmeldung:** Der langlebige Abo-Token aus `claude setup-token` liegt verschlüsselt mit der Passphrase des Nodes in `~/.ugur/nodes/<id>.claude.json`. Er wird mit `pnpm ugur node coder-token <id>` verdeckt eingegeben und nie an die Plattform gesendet. Die Desktop-Anmeldung bleibt unberührt.
- **Auf der Plattform (`apps/api/src/nodes/implement.ts`):**
  - Sie committet die Dateien über die GitHub App auf `agent/…` und öffnet den PR, falls es keinen gibt.
  - Sie schreibt `code_verified` für genau diesen Commit, weil der Node genau diesen Baum geprüft hat.
  - Dann endet der Schritt wie jeder andere. Wächter, QA und Merge entscheiden unverändert.
  - Eine Antwort gilt nur für den Auftrag, der für diesen Node und Mandanten offen ist, und nur einmal.
- **Codex:** folgt als zweiter Adapter. Dessen Abo-Anmeldung erneuert sich selbst. Würde der Container sie erneuern, könnte die Anmeldung des Owners auf seinem Rechner ungültig werden. Das muss vorher gelöst sein.
- **Bekannte Grenze:** Der Container hat offenes Netz. Für die eigenen Repositories des Owners ist das vertretbar. Vor fremden Repositories braucht es einen Egress-Proxy, der nur Modell-API und Paketquellen durchlässt (Gate 6). Überholt: Nachtrag „Netz der Container“.

## Nachtrag 30.11.2026: eine Verbindung je Node, Ergebnisse überleben einen Abbruch

Anlass war der Beweislauf: Zwei `node connect`-Prozesse desselben Nodes verdrängten sich gegenseitig, und das Ergebnis einer fertigen Umsetzung ging verloren.

- **Ergebnisse:** Die CLI legt jedes Ergebnis einer Umsetzung in einen Ausgang und sendet es über die Verbindung, die gerade steht. Fehlt sie, geht es mit der nächsten hinaus. Die Plattform nimmt ein Ergebnis über die Auftrags-ID an, nicht über die Verbindung, und nur einmal.
- **Ein Prozess je Rechner:** `node connect` schreibt `~/.ugur/nodes/<id>.lock` mit seiner Prozess-ID und startet nicht, solange der dort genannte Prozess lebt.
- **Verdrängung:** Übernimmt eine neue Verbindung, schließt die Plattform die alte mit dem Code 4001. Die CLI beendet sich dann, statt sich neu zu verbinden. Das gilt auch für zwei Rechner mit demselben Schlüssel.
- **Grenze:** Ein Ergebnis im Ausgang liegt nur im Arbeitsspeicher. Endet der Prozess vor der nächsten Verbindung, ist es weg, und das Zeitlimit des Schritts greift ([Masterplan Office](../../product/office-master-plan.md), Phase 1).

## Nachtrag 30.11.2026: Lauf ohne Änderungen

Ändert Claude Code nichts, war die Arbeit oft schon in einer früheren Runde committet. Steht der Ticket-Branch noch genau auf dem Commit, auf dem der Node gearbeitet hat, und enthält er eigene Commits gegenüber dem Zielbranch, dann öffnet die Plattform den fehlenden PR und hält den Lauf des Nodes als Nachweis für diesen Commit fest. Fehlt der Branch, wurde er bewegt oder enthält er nichts Eigenes, entsteht kein Nachweis, und der Wächter schickt das Ticket in die nächste Runde.

## Nachtrag 30.11.2026: der Node umgeht keine Freigabe

Befund: Commits und Pull Requests aus L3 liefen am Policy-Aufruf vorbei; bei „max“ hätte ein CI-Workflow ohne Freigabe entstehen und gemergt werden können.

- **Commit und Pull Request** gehen durch `decide()` mit der Stufe zum Zeitpunkt der Antwort, jede Entscheidung steht in `policy_decisions`. Braucht sie Ugur, entsteht eine normale Freigabe mit den genauen Argumenten, der Schritt wartet, und GitHub bleibt unberührt. Nach der Entscheidung führt der Entwickler in der Cloud das Gespräch des Schritts weiter.
- **Pfade** bestehen nur aus einfachen Namen; `./x` oder `a//b` können die Pfadregeln nicht umgehen.
- **Merge** (`workflow/complete.ts`): Enthält der Pull Request geschützte Dateien (`PROTECTED_PATHS`, auch als Quelle einer Umbenennung) oder lässt sich die Dateiliste nicht vollständig lesen, bleibt die Abnahme bei Ugur, auch bei „max“.

## Nachtrag 30.11.2026: der Node meldet Phasen und seinen Auftrag

Anlass: Im Beweislauf blieb ein Ticket 40 Minuten liegen, weil die Plattform einen verlorenen Auftrag nur über das Zeitlimit bemerkte, und im Office war während eines Auftrags nichts zu sehen.

- **Phasen:** Die CLI sendet `job_progress` mit `source`, `coding` oder `verify`. Die Plattform schreibt daraus das Ereignis `local_implementation` mit `phase: progress` in das Gespräch des Schritts. Angenommen wird nur der Auftrag, der für genau diesen Node offen ist.
- **Auftrag im Heartbeat:** Jeder Heartbeat nennt den Auftrag, an dem der Prozess arbeitet, oder `null`. Die Plattform merkt sich je Node den offenen Auftrag (`node-impl-open:<nodeId>` im KV). Stimmen beide nicht überein, ist der Auftrag verloren, etwa nach einem Neustart des Prozesses: Der Schritt endet sofort und läuft neu. Ein fertiges Ergebnis geht vor dem ersten Heartbeat hinaus und zählt deshalb nicht als verloren. Eine ältere CLI nennt keinen Auftrag; für sie wird nicht abgeglichen.
- **Node bleibt weg:** Schließt die Verbindung, wartet `NodeSession` zwei Minuten (ein Deploy trennt jede Verbindung kurz). Ist der Node dann nicht zurück, gibt der Alarm den Auftrag zurück. Der Alarm schließt eine Verbindung nur noch, wenn ihr letzter Heartbeat wirklich überfällig ist.
- **Neuer Durchgang:** Für beide Fälle gilt dieselbe Regel wie beim Zeitlimit (`closeAndRetry` in `workflow/engine.ts`): einmal neu, auf einem anderen Node oder beim Cloud-Entwickler; beim zweiten Mal entscheidet der Owner.
- **Nicht live belegt:** Der Abgleich und der Alarm sind durch Tests des Kerns belegt (`tests/scenario-ticket-on-a-machine.test.ts`). `NodeSession` selbst hat keinen eigenen Test; ihr Verhalten zeigt erst der Lauf auf dev.

## Nachtrag 30.11.2026: ein Befehl zum Koppeln, Anleitung im Portal

- **`node join <code>`:** koppelt und verbindet in einem Prozess. Der Kopplungscode darf dabei auf der Befehlszeile stehen: Er gilt einmal und zehn Minuten, und das Portal zeigt den fertigen Befehl zum Kopieren. Die Passphrase wird weiter verdeckt abgefragt und nie als Argument angenommen. `node pair` mit verdeckter Code-Eingabe bleibt.
- **`node start`:** verbindet den einen Node dieser Maschine für die Umgebung, ohne dass jemand die Geräte-ID kennen muss.
- **Portal:** Koppeln, Prüfen und Entfernen liegen unter `/settings/machines` (Feature `machines`). Die Seite liest `GET /api/seats` und zeigt je Maschine, was ihr noch fehlt, mit dem Befehl dazu.
- **Unverändert:** Einmal-Code, Ed25519-Schlüssel, Passphrase bei jedem Start, Widerruf.

## Nachtrag 30.11.2026: Koppeln per Freigabe im Browser

Der Owner soll beim Verbinden einer Maschine nichts abtippen oder kopieren müssen außer einem Befehl. Vorbild ist die Gerätefreigabe von OAuth (RFC 8628), wie sie `gh auth login` nutzt.

**Ablauf (`apps/api/src/nodes/link.ts`, Migration `0037`):**

1. `pnpm ugur node join` fragt die Passphrase ab, erzeugt Schlüssel und Geräte-ID und meldet sich öffentlich bei `POST /api/nodes/link` mit öffentlichem Schlüssel, Geräte-ID und Rechnername.
2. Die Plattform antwortet mit einem geheimen `deviceCode` (nur die Maschine kennt ihn, gespeichert als Hash) und einem kurzen `userCode` (acht Zeichen ohne Vokale und ohne verwechselbare Zeichen). Beide gelten zehn Minuten.
3. Die CLI öffnet das Portal unter `/settings/machines/link?code=<userCode>` und zeigt denselben Code im Terminal.
4. Der angemeldete Owner sieht Code und Rechnername, vergibt bei Bedarf Namen und Projekt und bestätigt. Erst dann entsteht die Zeile in `execution_nodes`, mit dem Schlüssel aus Schritt 1.
5. Die CLI fragt alle drei Sekunden mit ihrem `deviceCode` bei `POST /api/nodes/link/poll` nach, bekommt die Freigabe genau einmal und verbindet sich.

**Regeln:**

- **Die Freigabe gilt für den Schlüssel der Anfrage.** Niemand kann danach eine andere Maschine unterschieben.
- **Der Code im Browser berechtigt zu nichts.** Er findet nur die Anfrage; entscheiden darf allein der Owner (`organization:write`). Der geheime Teil geht nie durch den Browser.
- **Der Owner vergleicht den Code.** Die Seite sagt, dass er mit dem Terminal übereinstimmen muss und sonst abzulehnen ist. Das ist der Schutz dagegen, eine fremde Anfrage untergeschoben zu bekommen; technisch erzwingen lässt er sich nicht.
- **Öffentliche Anfragen** sind auf zehn je Minute und Adresse begrenzt, wie das Koppeln mit Einmal-Code. Die Adresse wird nicht gespeichert.
- **Der Rechnername ist eine Behauptung der Maschine.** Er wird auf Buchstaben, Ziffern und wenige Zeichen gekürzt und im Portal als „nennt sich“ gezeigt.
- **`--portal`** nennt ein anderes Portal, nur über https oder auf dieser Maschine. Die Seite `Settings · Machines` zeigt den Befehl mit ihrer eigenen Adresse, damit der Browser dort aufgeht, wo der Owner angemeldet ist.
- **Der Einmal-Code bleibt** als `node join <code>` und `node pair` für Fälle, in denen die Freigabe im Browser nicht geht. Im Portal wird er nicht mehr angeboten.

**Unverändert:** Die Passphrase wird im Terminal gewählt und bei jedem Start gefragt. Das Repository muss auf der Maschine liegen. Beides sind die nächsten Schritte aus Entscheidung E11 im Masterplan.

**Belegt durch:** `tests/node-link.test.ts` (Anfrage, Freigabe, einmaliges Abholen, Ablehnen, Ablauf, Ratenbegrenzung) und `tests/machines-setup.test.ts`. Der Ablauf mit echtem Terminal und echtem Browser ist noch nicht durchgespielt.

## Nachtrag 01.12.2026: mehrere CLIs

Codex und GitHub Copilot sind neben Claude Code angebunden, die Anmeldung von Codex ist gelöst: [ADR 0052](0052-coding-clis-behind-one-contract.md). `node coder-token` heißt jetzt `node coder login claude`; der alte Name gilt weiter.

## Nachtrag 01.12.2026: zweiter Auftrag `ask`, Rechner nennen ihre Aufträge

Neben `implement` gibt es den nur lesenden Auftrag `ask` für Gespräche: derselbe Checkout im selben Container, als Ergebnis Text statt Dateien. Ein Rechner meldet mit jedem Lebenszeichen, welche Aufträge sein Agent kennt (`capabilities.jobs`); die Plattform schickt eine Art nur dorthin, wo sie genannt ist. Entscheidung, Vertrag und Vorrang je Projekt: [ADR 0055](0055-conversations-on-machines-and-placement.md).

## Nachtrag 01.12.2026: Netz der Container (Teil von Gate 6)

- **Netz:** Jeder Lauf mit Netz bekommt ein eigenes internes Docker-Netz (`--internal`, ohne IPv6, `gateway_mode_ipv4=isolated`). Ohne `isolated` wäre der Rechner über die Gateway-Adresse des Netzes erreichbar. Nötig ist Docker Engine 28 oder neuer. Lässt sich das Netz nicht anlegen, startet der Lauf nicht; es gibt keinen Rückfall auf das offene Netz.
- **Proxy:** Ein Container aus `node:24-bookworm-slim` steht in diesem und im offenen Netz (`tooling/cli/src/egress/`). Sein Skript kommt auf der Befehlszeile, er hat keinen Mount, kein Geheimnis und keine neue Bibliothek. Er nimmt nur CONNECT auf Port 443 zu exakt gelisteten Namen an, löst sie selbst auf und wählt keine private Adresse.
- **TLS bleibt zu.** Der Proxy liest nur den Servernamen, den der Client unverschlüsselt sendet, und verlangt, dass er dem angefragten Host gleicht. Sonst ließe sich über ein CDN mit einem gelisteten Namen eine fremde Seite erreichen. Ein verschlüsselter Servername (ECH) wird abgelehnt.
- **Hosts:** Das CLI und `node coder test` erreichen das Feld `hosts` ihres Adapters und die Paketregistries (npm, yarn). `install` erreicht nur die Registries, der Login per Gerätecode nur die Hosts des CLI. Alle anderen Schritte haben weiter `--network none`.
- **Eine Ausnahme für Modelle auf dem Rechner** ([ADR 0052](0052-coding-clis-behind-one-contract.md), Nachtrag 3): Für einen Lauf mit lokalem Modell reicht der Proxy `POST /v1/messages` und `/v1/messages/count_tokens` an den Port des Modellservers auf dem Rechner weiter (Ollama 11434, LM Studio 1234). Nur dieser Proxy bekommt dafür einen Namen des Rechners; der Container selbst erreicht ihn weiter nicht, und jeder andere Pfad des Servers wird abgelehnt. Belegt in denselben beiden Testdateien.
- **Nicht erlaubt** sind Downloads von GitHub-Releases, `nodejs.org` und Browser-CDNs. Ein Paket, das beim Installieren dort ein Programm lädt, scheitert. Bei einem gescheiterten Schritt steht der abgelehnte Host am Ende seiner Ausgabe.
- **Aufräumen:** Netz, Proxy und alles im Netz verschwinden nach dem Lauf, beim Ende des Prozesses und bei Ctrl+C. Wird der Prozess hart beendet, endet der Proxy mit seinem stdin und der verbliebene Container hat keinen Weg nach außen; der nächste Lauf oder Start entfernt ihn. Netze lebender Prozesse und anderer Rechner bleiben unberührt.
- **Was bleibt:** Ein erlaubter Host ist selbst ein Weg. Schadcode kann mit einem fremden Konto bei npm veröffentlichen oder beim Modellanbieter Daten ablegen, bei Copilot auch über `api.github.com`. Das Netz begrenzt die Wege, es schließt sie nicht.
- **Belegt durch:** `tests/node-egress.test.ts` (Regeln des Proxys mit echtem TLS-Handshake, Argumente der Container) und am 01.12.2026 auf Windows mit Docker Engine 28.3.2 durch `tests/node-egress.docker.test.ts`, 14 von 14: erlaubter Host, fremder Host, direkte Adresse und DNS, der Rechner selbst, fremde Seite hinter erlaubtem Namen, Installation mit npm, pnpm und yarn, Aufräumen nach Lauf, Prozessende und Abbruch. Claude Code, Codex und Copilot beachten den Proxy: Mit einer ungültigen Anmeldung erreicht jedes seinen Anbieter (Antwort 401), und keines wollte zu einem Host außerhalb seiner Liste. Der Lauf ist nicht Teil der CI: `UGUR_DOCKER_TESTS=1 pnpm vitest run tests/node-egress.docker.test.ts`.
- **Offen:** ein Auftrag mit gültiger Anmeldung je CLI (erst danach zeigt sich, ob die Hosts auch für die Modellantwort reichen) und der Login per Gerätecode; Linux und macOS.

## Nachtrag 11.12.2026: Toolchains – Python und Go im Container

- **Anlass:** Auf dev drehten Tickets in `video-studio` (Python-Backend) und `Repoan-CLI` (Go) ihre Runden, ohne je prüfbar fertig zu werden. Das Image der Rechner kannte nur Node: Das Coding-CLI konnte die Tests der Sprache nicht ausführen, die Prüfung des Rechners endete mit „Exit 127“ oder einem Ersatzskript, das nur Dateien zählte, und der Autopilot legte die Tickets nach drei Runden zurück.
- **Image:** Prüfschritte und Coder-Images bauen auf `ugur-tools:1` (`TOOLS_DOCKERFILE` in `tooling/cli/src/commands/node-job.ts`): `node:24-bookworm-slim` mit Git, Python 3 (pip, venv) und Go aus dem offiziellen Image `golang:1.25-bookworm`. Der Rechner baut es einmal; der Name eines Coder-Images trägt die Nummer, eine neue Nummer baut also alles neu. Der Proxy bleibt auf dem schlanken Image.
- **Netz:** Die Liste der Paketquellen wächst um `pypi.org`, `files.pythonhosted.org`, `proxy.golang.org` und `sum.golang.org`. Weiter nur Paketmanager, keine Release-Downloads, keine Git-Hosts; Go holt eine neuere Toolchain als Modul über seinen Proxy.
- **Vertrag unverändert:** Schritte beginnen weiter mit `pnpm`, `npm` oder `yarn`. Die Tests der Sprache stehen hinter dem Skript `check` in `package.json`; was sie brauchen, installiert ein `postinstall` im Schritt `install` (mit Netz), `check` läuft ohne Netz.
- **Cache:** `GOPATH` und `PYTHONUSERBASE` zeigen auf `/work/.toolcache`. In der Prüfung liegt dort ein zweites Volume des Auftrags (wie `node_modules`, aus demselben Grund), es überlebt den Wechsel von `install` zu `check` und verschwindet mit dem Auftrag. Was das CLI beim Arbeiten dorthin lädt, gehört nie zu den geänderten Dateien.
- **Beleg:** `tests/node-executor.test.ts`; von Hand am 11.12.2026: Image gebaut (873 MB), `pip install` im gehärteten Container, Import im zweiten Container ohne Netz.
- **Wirkt,** sobald der Agent auf dem Rechner neu gestartet ist (`pnpm ugur node up`); der erste Auftrag danach baut die Images.

## Nachtrag 07.12.2026: die eigene CI geht vor, der Rechner urteilt nur über Code

- **Reihenfolge:** Hat GitHub Actions auf dem Commit gelaufen, entscheidet die CI des Repositories, mit Commit-SHA; erst ohne einen solchen Lauf prüfen Node, Workstation und zuletzt wieder die CI (wartet kurz auf neue Läufe). Grund: Der Pull Request muss die CI ohnehin bestehen, sie kostet nichts, und der Rechner bleibt für Repositories ohne CI frei. Je Check zählt der neueste Lauf; Review-Bots und Vorschau-Deploys allein sind keine CI.
- **Belegter Rechner:** Er führt nichts aus und gibt den Lauf an den nächsten Weg ab. Neue Nodes antworten mit `failedAt: "busy"`, ältere mit einem gescheiterten Schritt `source`; die Plattform erkennt beides.
- **Kein Urteil über den Code:** Was der Rechner nicht zu Ende brachte (`source`, `timeout`), heißt `unavailable` statt `failed` und wird nicht für eine Stunde gespeichert. Der Agent bekommt den Hinweis, dass es nicht am Code liegt.
- **`node_modules` auf einem Volume je Auftrag:** Unter Windows ist der Auftragsordner ein Mount vom Rechner, und Tausende kleiner Dateien dorthin zu schreiben dauerte länger als ein ganzer Auftrag darf (`pnpm install` von video-studio: über 10 Minuten, nach dem Volume 21–34 s). Jetzt bekommt jeder Auftrag ein leeres Docker-Volume unter `/work/node_modules`. Ein kurzer Container ohne Netz übergibt es dem Benutzer des Auftrags (nur `CHOWN`). Alle Schritte des Auftrags teilen es, niemand sonst, und es wird mit dem Auftrag gelöscht. Volumes eines abgestürzten Prozesses räumt der nächste Auftrag ab (Label `ugur.modules`). Es gibt keinen Cache über Aufträge hinweg, also auch keinen gemeinsamen Zustand. Lehnt Docker das Volume ab, läuft der Auftrag wie vorher. Gilt auch für die Prüfung des Entwicklers auf dem Node (`node-implement.ts`).
