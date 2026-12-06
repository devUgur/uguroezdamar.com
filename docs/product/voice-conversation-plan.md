# Gespräch mit Haru: Plan

- **Stand:** 05.12.2026, Vorschlag. G0 (Hörprobe auf Modal) läuft, Messwerte in Abschnitt 10; an der Plattform ist nichts gebaut.
- **Anlass:** Der Owner will auf dem iPhone mit einem Assistenten sprechen wie in einem Telefonat, mit [Haru](https://github.com/higurashi-ai/Haru) als Sprachmodell. Vorlage war ein Entwurf von außen (eigenes Repository `ugur-voice`, FastAPI, Redis, Postgres, pgvector, Prometheus).
- **Ergebnis der Prüfung in einem Satz:** Haru wird ein Gesprächsmodus des Office auf der vorhandenen Plattform, kein zweites Projekt; und Haru spricht frei, aber es denkt und handelt nicht für die Agenten, weil es sich nach Sitzungsbeginn nicht steuern lässt.
- **Verhältnis zu anderen Dokumenten:** [ADR 0060](../architecture/decisions/0060-agents-speak.md) und [Stimme der Agenten](../architecture/agent-voice.md) beschreiben das Vorlesen (Text → Ton) und stellen „Sprache zu Sprache“ ausdrücklich für eine eigene ADR zurück. Dieser Plan ist die Vorlage dafür. Die ADR entsteht mit den Entscheidungen aus Abschnitt 9, unter der nächsten freien Nummer.

## 1. Was geprüft wurde

Quellen: README, `haru/haru/server.py`, `session.py`, `backends.py`, `haru_vllm/README.md`, `THIRD_PARTY_NOTICES.md`, Modellkarte auf Hugging Face, Blog der Autoren, Preis- und Doku-Seiten von Modal; alles am 05.12.2026 gelesen. „Nicht belegt“ heißt: Die Quellen sagen dazu nichts.

| Punkt | Befund |
| --- | --- |
| Lizenz | Code und Gewichte Apache-2.0. Fremdteile (VibeVoice-Tokenizer, Moshi-Client, Opus) MIT oder BSD. Unter „Limitations“ steht zugleich „for research“; das ist kein Lizenztext, aber eine Aussage zur Reife. |
| Alter | Haru-4B vom 13.11.2026, fünf Commits, keine Releases. Drei Wochen alt. |
| Full-Duplex | Belegt: alle 133 ms (7,5 Hz) ein Rahmen Ton hinein, ein Rahmen Ton und Text heraus. 24 kHz. |
| Deutsch | Als eine von neun Hauptsprachen gelistet. **Keine Probe, keine Messung.** Die einzige Demo ist englisch. |
| Hardware Haru-4B | „etwa 12 GB“ GPU-Speicher. Ob eine L4 oder A10 in Echtzeit reicht: nicht belegt. Belegt sind 15 ms je Schritt auf einer B300 und 65 ms auf einem M1 Max (int8). |
| Haru-122B | 250 GB in BF16, sonst Blackwell-Karten oder GGUF ohne Geschwindigkeitsangabe. Für diesen Plan kein Thema. |
| Steuerung | **Nur am Anfang:** Charakterkarte als Systemtext (im Demo-Server höchstens 4.000 Zeichen) und eine Stimmreferenz (3 s bis 3 min). Danach nimmt die Sitzung nur noch Ton an. Kein Texteingang, kein Werkzeugaufruf, kein `conversation.item.create`. Alle Optionen sind „fixed when the session is created“. |
| Mitschrift | Haru liefert nur den **eigenen** Text. Was der Nutzer sagt, gibt es nicht als Text. |
| Verlässlichkeit | Autoren: „not a reliable source of facts and do not follow instructions the way an assistant does“. |
| Sitzungslänge | Höchstens 60 Minuten (27.000 Rahmen), dann schließt der Server. |
| Echo | Nichts zu Echounterdrückung. Die Autoren empfehlen Kabel-Kopfhörer und Kabel-Mikrofon; Bluetooth kostet 100 ms und mehr. |
| Server | Zwei Wege. Demo-Server (Port 8998): WebSocket `/api/chat`, Ogg/Opus, Karte und Stimme vorher per `POST /api/session`. vLLM-Omni: WebSocket `/v1/realtime?duplex=1` mit OpenAI-Realtime-Ereignissen, Ton hinein als PCM f32le, heraus als PCM16, beides 24 kHz; mehrere Sitzungen je GPU. |
| Modal | L4 0,000206 $/s, A10 0,000275 $/s, L40S 0,000553 $/s. Region `eu` kostet das 1,15-Fache. WebSockets nach RFC 6455 auf `web_server` und `asgi_app`, bis 2 MiB je Nachricht; eine Höchstdauer ist nicht belegt. GPU-Snapshots beschleunigen das Laden von Gewichten nicht. |

## 2. Was der Entwurf von außen richtig sieht und was nicht

Richtig: Web-App statt nativer App, Haru-4B statt 122B, Denken getrennt vom Sprechen, Betrieb im Vordergrund statt bei gesperrtem Bildschirm.

Nicht haltbar:

| Aussage im Entwurf | Warum sie nicht trägt | Stattdessen |
| --- | --- | --- |
| „Die Antwort des Reasoning-Modells wird in eine kompakte Gesprächsrepräsentation überführt, Haru führt das Gespräch weiter.“ | Haru hat nach dem Start keinen Texteingang. Der Kern des Entwurfs ist nicht dokumentiert. | Zwei Spuren (Abschnitt 3). Ob sich Harus Textstrom erzwingen lässt, ist ein Experiment, kein Fundament (G7). |
| „Keine zusätzliche Transkription.“ | Ohne Text der Nutzerseite gibt es kein Gedächtnis, keinen Verlauf und keine Übergabe an einen Agenten. | Mitschrift im Nebenweg: Sie hört mit, liegt aber nicht im Weg des Tons (G4). |
| Eigenes Repository mit FastAPI, Redis, Postgres, pgvector, S3, Prometheus, später Kubernetes | Jede dieser Aufgaben hat hier schon einen Ort: Anmeldung (Portal und Office), Sitzungen (Durable Objects), Gedächtnis und Wissen (D1, Vectorize, ADR 0069), Dateien (R2), Verbrauch und Limits (ADR 0053), GPU (Modal). AGENTS.md verlangt für jede neue Schicht einen belegten Nutzen. | Ein Ordner `apps/api/src/voice/`, eine Modal-Datei, eine Route im Office. |
| `voice.ugurozdamar.com` | Die Domain heißt `uguroezdamar.com`. Eine weitere App bräuchte eigene Anmeldung und eigenes Deployment. | `office-dev.uguroezdamar.com/talk`, später `office.…/talk`. |
| Haru als persönlicher Assistent | Die Autoren schließen genau das aus. | Haru plaudert, der Chef arbeitet. |

## 3. Zielbild: ein Sprachkanal, zwei Spuren

```text
iPhone (Safari, als App auf dem Home-Bildschirm)       apps/office  /talk
  Mikrofon ─> AudioWorklet ─ PCM 24 kHz ─┐        ┌─> AudioWorklet-Ringpuffer ─> Lautsprecher
                                         ▼        │
                      Sprachkanal  wss://api…/api/voice?ticket=…   (ein WebSocket, Binärrahmen)
                                         │        ▲
apps/api  VoiceSession (Durable Object je Verbindung; im Node-Host derselbe Kern)
  ├─ Ticket, Limits, Verbrauch (Minuten und GPU-Sekunden)
  ├─ Spur A „Plaudern“   DuplexPort ──WS──> Haru-4B auf Modal (vLLM-Omni, Region eu)
  ├─ Mitschrift (Nebenweg): Nutzerton ─> Spracherkennung ─> Text;  Harus Text kommt mit dem Ton
  ├─ Spur B „Arbeiten“   Text ─> Thread des Chefs (POST /api/threads/:id/chat) ─> Antwort ─> SpeechPort (ADR 0060)
  └─ Weiche: wer gerade spricht (Haru oder die Stimme des Chefs)
```

| | Spur A: Plaudern | Spur B: Arbeiten |
| --- | --- | --- |
| Wer spricht | Haru | der Agent (Chef), vorgelesen über den `SpeechPort` |
| Gefühl | Telefonat: unterbrechen, gleichzeitig reden, Zwischenlaute | Frage und Antwort mit kurzer Pause |
| Weiß | nur, was in der Karte steht (Abschnitt 5) | alles, was der Agent weiß: Gedächtnis, Wissen, Projekte, Lagebild |
| Kann | reden | Werkzeuge, Tickets, Rückfragen; Freigaben nur per Tipp auf dem Bildschirm, nie per Stimme |
| Verlässlich | nein, und so gekennzeichnet | ja, wie im Chat |
| Kosten | GPU-Sekunden | Modellaufruf plus Zeichen |

Warum zwei Spuren statt einer: Ein Realtime-Modell allein kann nichts, was die Plattform ausmacht (ADR 0060, „Alternativen“). Eine Kaskade allein klingt nicht wie ein Gespräch. Beide teilen sich Kanal, Spieler, Aufnahme, Ticket, Limits und Oberfläche; gebaut wird das einmal.

**Festlegungen:**

1. **Der Ton läuft über die eigene API, nicht direkt zum GPU-Server.** Gründe wie in ADR 0060, Punkt 1, und einer mehr: Nur in der Mitte lässt sich mithören (Mitschrift), umschalten (Weiche) und nach Minuten begrenzen. Der Umweg ist ein Sprung innerhalb Europas und klein gegen 133 ms je Rahmen; G0 und G2 messen ihn.
2. **WebSocket mit rohem PCM, 24 kHz.** Abwärts ist das schon das Format aus ADR 0060, Punkt 6, und genau das, was vLLM-Omni liefert. Aufwärts kommen die Mikrofonrahmen dazu: Das Protokoll `v1` aus dem Entwurf bekommt `listen`-Rahmen und den Modus `duplex`. PCM kostet etwa 48 kB/s je Richtung, also rund 350 MB je Stunde Gespräch; im WLAN egal, im Mobilfunk spürbar. Opus über WebCodecs ist die spätere Abhilfe, das `hello` handelt Formate schon aus.
3. **Ein Port, damit Haru austauschbar bleibt.** `DuplexPort` in `apps/api/src/voice/duplex.ts`: Sitzung öffnen mit Karte und Stimmreferenz, Rahmen hinein, Rahmen und Text heraus, schließen. Erster Adapter `haru-vllm` (OpenAI-Realtime-Ereignisse über einen WebSocket), dazu `fake` für Tests. Das Modell ist drei Wochen alt; das nächste soll eine Datei sein, kein Umbau.
4. **Haru läuft auf Modal im Workspace `ugur44ist`, Region `eu`.** Neue Datei `apps/api/modal/voice.py` neben `llm.py`, gleiche Regeln wie im Skill `modal-llm`: Schlüssel im Modal-Secret, fährt nach Leerlauf herunter, einschalten erst nach bestandenem Test. Die vorhandenen Modelle stehen in `us-east`; für Ton ist das zu weit.
5. **Gesprochen wird nur im Vordergrund.** Safari hält bei gesperrtem Bildschirm weder Mikrofon noch WebSocket verlässlich. Die Seite hält den Bildschirm wach und baut nach einem App-Wechsel neu auf. Ein Gespräch bei gesperrtem Gerät wäre eine native App und steht nicht in diesem Plan.

## 4. Was im Repository entsteht

| Ort | Inhalt |
| --- | --- |
| `apps/api/src/voice/` | Kern ohne Cloudflare: `duplex.ts` (Port), `session.ts` (Ablauf einer Verbindung, Weiche, Limits), `card.ts` (Karte bauen), `protocol.ts` (Rahmen und Nachrichten), `transcript.ts` (Mitschrift), `adapters/haru-vllm.ts`, `adapters/fake.ts`. Der `SpeechPort` aus ADR 0060 kommt in denselben Ordner, sobald Spur B gebaut wird. |
| `apps/api/src/cloudflare/voice-object.ts` | Durable Object `VoiceSession`, eines je Verbindung, ohne Hibernation. Binding und Migrations-Tag `v5`, oben und in `env.dev`. Tickets nach dem Muster von `live/ticket.ts`, Route `/api/voice` vor `authorize()`. |
| `apps/api/src/node/voice.ts`, `apps/node-host/src/server.ts` | Derselbe Kern am WebSocket-Server des Node-Hosts. Er ist eingefroren, bekommt also nur die Parität, die `tests/node-host.test.ts` verlangt. |
| `apps/api/modal/voice.py` | Modal-App `uguroezdamar-voice`: `vllm serve higurashi-ai/Haru-4B --omni` mit festem Commit der Gewichte, `max_sessions` 1, Region `eu`. |
| `apps/api/migrations/00NN_voice.sql` | `voice_sessions` (Mandant, Nutzer, Spur, Beginn, Ende, Sekunden, GPU-Sekunden, Anbieter, Modell, Thread, Grund des Endes) und `voice_personas` (Name, Karte, Stimmreferenz als Blob-Schlüssel, Einwilligung mit Datum, Abtastwerte). Dazu `data/catalog.ts`, `TENANT_SCOPED_TABLES`, `pg:schema`. |
| Verbrauch | GPU-Sekunden je Sitzung in den Ledger. Das schließt zugleich den offenen Punkt aus S4 („GPU-Sekunden von Modal“). Neue Grenzen `voice_daily_minutes` und `voice_session_minutes`. |
| `apps/office/src/features/agents/ui/voice/` | `useVoiceChannel`, `MicCapture` und `SpeechPlayer` (je ein AudioWorklet), `TalkView`. Route `app/(office)/talk/page.tsx`. |
| `apps/office/app/` | `manifest.ts`, `viewport`, Apple-Touch-Icon aus `apps/site/app/icon.svg` abgeleitet (das Logo wird nicht nachgebaut). |
| Secrets | `MODAL_VOICE_API_KEY` in `REPO_SECRETS` (`tooling/cli/src/commands/api.ts`) und in `api-deploy.yml`; Schalter `VOICE_ENABLED` in `wrangler.jsonc`. Deploy der API nur über den Workflow, nie mit dem lokalen Wrangler. |

Was **nicht** entsteht: kein neues Paket, keine neue App, keine zweite Datenbank, kein Redis, kein Agenten-Framework, keine neue Rolle. Haru ist eine Sprechweise des Assistenten und bekommt keinen Platz im Katalog der Rollen (Masterplan, Abschnitt 10).

## 5. Woher Haru etwas weiß

Die Karte ist der einzige Eingang, also wird sie gut gebaut und oft erneuert:

- **Beim Start** baut `card.ts` aus festen Teilen höchstens 4.000 Zeichen: Persönlichkeit (aus `voice_personas`), wer der Owner ist, Arbeitsgedächtnis (`readWorkingMemory`), das Lagebild in fünf Zeilen (K3), die Zusammenfassung des letzten Gesprächs. Ohne Modellaufruf, aus vorhandenen Daten.
- **Nach einer Antwort des Chefs** (Spur B) beginnt eine neue Haru-Sitzung mit einer Karte, die den Wortwechsel enthält. Wie lange ein Neustart dauert, ist nicht belegt und wird in G0 gemessen. Dauert er zu lang, bleibt Haru nach Spur B stumm, bis der Owner weiterspricht.
- **Nach dem Gespräch** wird die Mitschrift zu einem Eintrag im Arbeitsgedächtnis, über denselben Weg wie `memory_update`. Das nächste Gespräch beginnt damit.

## 6. Reihenfolge

Jeder Schritt endet mit etwas, das der Owner auf dem iPhone hört, und hat ab G1 einen Szenario-Test mit `fake`-Adapter in `pnpm check`.

| Schritt | Inhalt | Abnahme |
| --- | --- | --- |
| **G0 Hörprobe** (ohne Code an der Plattform) | Haru-4B mit dem mitgelieferten Demo-Server auf Modal, Region `eu`, nur für die Dauer des Tests und hinter einem Schlüssel. Gemessen wird: Deutsch nach Gehör (drei feste Gespräche), Echtzeit auf L4 und A10, Kaltstart, Dauer eines Sitzungsstarts, iPhone mit Lautsprecher gegen Kopfhörer (hört Haru sich selbst?), 20 Minuten am Stück, ob eine deutsche Karte wirkt. | Eine Seite Messwerte und das Urteil des Owners: weiter, anderes Modell oder nur Spur B. **Hier entscheidet sich, ob G2 gebaut wird.** |
| **G1 Sprachkanal** | `/api/voice` mit Ticket, `VoiceSession` (Cloudflare und Node), Protokoll mit Aufwärtsrahmen, `MicCapture` und `SpeechPlayer`, `fake`-Adapter, der den Ton zurückspielt. Das ist zugleich das Fundament von V1 aus ADR 0060. | Auf `office-dev` am iPhone: hineinsprechen, sich selbst mit fester Verzögerung hören; Messwerte für Latenz und Aussetzer im Protokoll. |
| **G2 Haru am Kanal** | `DuplexPort`, Adapter `haru-vllm`, `voice.py`, Karte aus festen Teilen, `voice_sessions`, Limits, GPU-Sekunden im Verbrauch. | Ein deutsches Gespräch über die eigene API; die Sitzung steht mit Minuten und Kosten unter *Verbrauch & Limits*; die Tagesgrenze beendet ein Gespräch mit Ansage. |
| **G3 Die Seite fürs iPhone** | `/talk`: ein Knopf, Pegel, Zustand (wacht auf, hört zu, spricht, getrennt), Dauer, Text-Rückfall; Manifest und Icon; Bildschirm bleibt an; Neuaufbau nach App-Wechsel; Anmeldung innerhalb der installierten App. | Vom Home-Bildschirm aus: antippen, sprechen, auflegen. Ohne Tastatur, ohne Safari-Leiste. |
| **G4 Mitschrift und Gedächtnis** | Spracherkennung im Nebenweg für die Nutzerseite, Harus Text dazu, beides als Gespräch im Office sichtbar; Zusammenfassung ins Arbeitsgedächtnis; Karte mit Gedächtnis und Lagebild. Ton wird nie gespeichert. | Das Gespräch von gestern steht im Office unter *Chats*, und Haru weiß heute, worum es ging. |
| **G5 Übergabe an den Chef** | Spur B: Knopf „Frag den Chef“ und ein gesprochenes Stichwort; die Frage geht in einen Thread des Chefs, die Antwort kommt über den `SpeechPort` (V1 aus ADR 0060) auf demselben Kanal; Haru schweigt so lange und startet danach mit neuer Karte. | „Chef, was steht heute an?“ wird mit dem echten Lagebild beantwortet; danach geht das Gespräch mit Haru weiter. |
| **G6 Persönlichkeit** | Deutsche Karte, Stimmreferenz, Abtastwerte, Probehören in *Einstellungen → Stimmen*. | Haru klingt bei jedem Start gleich und nach der gewählten Person. |
| **G7 Später** | Opus statt PCM; WebRTC, falls Messungen im Mobilfunk es verlangen; Experiment „Textstrom erzwingen“ in einem Fork; eigener Rechner statt Modal; Haru-122B. | je eigener Entschluss |

Stand 05.12.2026, am Abend: Spur B ist gebaut und auf `dev` ausgeliefert, und sie ist der Standard des Talk-Knopfs. Der Mitarbeiter selbst antwortet, mit Werkzeugen und Gedächtnis, in einer menschlichen Stimme, und der Owner kann ihm ins Wort fallen ([Stimme der Agenten, Abschnitt 5](../architecture/agent-voice.md#gebaut-der-agent-selbst-mit-menschlicher-stimme-05122026)). Anders als in Abschnitt 4 gedacht, braucht es dafür weder Haru noch einen Knopf „Frag den Chef“ (G5): Der Ablauf ist der des Gesprächs mit der Browser-Stimme; Ohr und Mund sind ein eigener Dienst auf Modal (`speech_server.py`: Silero VAD, Whisper large-v3-turbo, Qwen3-TTS 1.7B), mit denselben Tickets, Grenzen und Stimmen wie Spur A. G-E9 ist damit entschieden: kein fremder Anbieter. Haru bleibt als Wahl *Plaudern*. Gemessen: Äußerung erkannt 1,0 s nach dem letzten Wort, erster Ton 0,24 bis 0,58 s nach dem Satz, still 0,9 s nach dem ersten Laut des Owners. Offen: Abnahme nach Gehör und am iPhone, Verbrauch im Office, Freigabe für Produktion.

Stand 05.12.2026, später am Tag: Spur A ist gebaut und auf `dev` ausgeliefert, auf Wunsch des Owners vor S2 (G-E8). Der Talk-Knopf im Office spricht mit Haru: `apps/api/modal/voice.py` und `voice_server.py`, `apps/api/src/voice/`, `apps/office/…/ui/talk/duplex/`, neun Sprachen, erzeugte Stimmen je Rolle ([Stimme der Agenten, Abschnitt 5](../architecture/agent-voice.md#gebaut-gespräch-mit-menschlicher-stimme-05122026)). Das deckt G2 und den Kern von G1 und G3 ab, mit drei Abweichungen von diesem Plan:

- **Kein Umweg über die API** (Festlegung 1): Der Browser spricht direkt mit dem Dienst auf Modal, mit einem signierten Ticket. Ein Durable Object je Gespräch hätte auf dem Free-Plan gegen die Tagesgrenze gezählt. Grenzen und Zählung liegen im Dienst.
- **Eigener Server statt vLLM-Omni**: `voice_server.py` treibt `DuplexSession` direkt und spricht rohes PCM; so braucht der Browser keinen Opus-Codec. Der `DuplexPort` in der API entfällt damit vorerst.
- **Im Eingabefeld statt auf `/talk`** (G-E4): Das Gespräch beginnt dort, wo der Mitarbeiter gewählt ist, und die Welt zeigt es. Manifest und Home-Bildschirm (G3) fehlen noch.

Zwei Befunde aus den Testgesprächen ändern Abschnitt 5: Haru eröffnet nicht brauchbar gegen Stille, also spricht der Anrufer zuerst; und die Karte wirkt nur, wenn sie wie Harus eigene Karten geschrieben ist, als Person und Szene, nicht als Regelwerk. Die offene Frage aus Abschnitt 10, ob sich Haru an eine eigene Karte hält, ist damit beantwortet: an Name, Rolle und Aufgabe ja, in zehn von elf Gesprächen.

Offen bleiben für Spur A: Mitschrift und Gedächtnis (G4), Stimmen nach Gehör und die eigene Stimme (G6), Verbrauch im Office, die Freigabe für Produktion. Die Übergabe an den Agenten (G5) hat Spur B am selben Tag anders gelöst, siehe oben.

Stand 05.12.2026: Spur B hat eine erste Stufe ohne Sprachkanal. Im Office beginnt der Talk-Knopf im Eingabefeld ein Gespräch mit dem gewählten Mitarbeiter, mit Spracherkennung und Stimme des Browsers ([Stimme der Agenten, Abschnitt 5](../architecture/agent-voice.md#5-im-office)). G1 bis G5 ersetzen daran Ohr und Stimme, nicht den Ablauf.

G0 kostet einen Abend und wenige Dollar GPU-Zeit und berührt die Plattform nicht. Es kann neben S2 laufen. G1 bis G3 sind ein eigener Strang und stehen damit in Konkurrenz zu S2 und S3 („ein Schritt zur Zeit“); das ist die Entscheidung G-E8.

## 7. Kosten

Rechnung mit den Listenpreisen von Modal und dem Faktor 1,15 für `eu`; die GPU läuft nach dem Auflegen noch fünf Minuten nach.

| GPU | je Stunde | 30 Minuten Gespräch am Tag | im Monat |
| --- | --- | --- | --- |
| L4 (24 GB) | 0,85 $ | 0,50 $ | etwa 15 $ |
| A10 (24 GB) | 1,14 $ | 0,66 $ | etwa 20 $ |
| L40S (48 GB) | 2,29 $ | 1,34 $ | etwa 40 $ |

Dazu kommt bei Spur B, was Chat und Vorlesen heute schon kosten. Die Durable-Object-Dauer einer Sitzung ist auf dem Free-Plan rechnerisch tragbar, zählt aber gegen dieselbe Tagesgrenze, die den Chat schon zweimal angehalten hat. E1 (Workers Paid) wird damit dringender.

## 8. Risiken

| Risiko | Gegenmittel |
| --- | --- |
| Deutsch klingt schlecht oder driftet ins Englische | G0 vor jedem Bau. Der Port hält den Wechsel offen; Spur B funktioniert auch ohne Haru. |
| Haru erfindet Fakten über Projekte | Kennzeichnung „Haru plaudert, der Chef weiß“; die Karte verweist für Arbeit an den Chef; nichts, was Haru sagt, löst eine Handlung aus. |
| Echo über den iPhone-Lautsprecher | Echounterdrückung des Browsers beim Mikrofon, Kopfhörer als Empfehlung in der Oberfläche; G0 misst beides. |
| Kaltstart von einer halben Minute oder mehr | Zustand „Haru wacht auf“ mit Fortschritt; Gewichte auf einem Modal-Volume; Wecken beim Öffnen der Seite statt beim Antippen. |
| Kosten laufen weg (offene Verbindung, vergessenes Gespräch) | Auflegen nach 60 s Stille, Grenze je Sitzung und Tag, eine Sitzung zur Zeit, GPU fährt herunter. |
| Das Modell ist jung, Schnittstellen ändern sich | Fester Commit von Gewichten und vLLM-Omni; alles Haru-Spezifische in einer Adapterdatei und einer Modal-Datei. |
| iOS: Bildschirmsperre, App-Wechsel, Autoplay, Abtastrate | Nur Vordergrund, Bildschirm wach halten, Freischalten im Tipp, Umrechnen auf 24 kHz im Worklet; alles auf dem Gerät geprüft, nicht angenommen. |
| Stimme einer realen Person | Wie ADR 0060, Punkt 9: nur die eigene Stimme des Owners mit gespeicherter Einwilligung oder eine erzeugte Stimme. |
| Guards und Tests | Cloudflare-Typen nur in `src/cloudflare/`; neue Tabellen in Katalog, Mandantenliste und Postgres-Schema; neue Route auch im Node-Host. |

## 9. Entscheidungen des Owners

| Nr. | Frage | Empfehlung |
| --- | --- | --- |
| G-E1 | G0 jetzt machen? | Ja. Ohne Hörprobe ist alles Weitere eine Wette auf drei Wochen altes Deutsch. |
| G-E2 | Wo läuft Haru? | Modal, Region `eu`, Eingang `eu-west`. Nach der Messung in Abschnitt 10: A10, oder L4 mit Triton-Codec; die L4 mit PyTorch-Codec hat keine verlässliche Reserve. Eigener Rechner später über den Port. |
| G-E3 | Zwei Spuren oder Haru allein? | Zwei Spuren. Haru allein ist ein Gesprächspartner ohne Wissen und ohne Hände. |
| G-E4 | Ort im Produkt | `/talk` im Office als installierbare Web-App. Keine eigene App, keine eigene Subdomain. |
| G-E5 | Grenzen | 30 Minuten je Sitzung, 60 Minuten je Tag, Auflegen nach 60 s Stille. |
| G-E6 | Mitschrift speichern? | Ja, als Gespräch wie jeder Chat; Ton nie. Abschaltbar je Gespräch. |
| G-E7 | Stimme | Eine erzeugte Referenz zum Start; die eigene Stimme erst in G6 mit Einwilligung. |
| G-E8 | Rang gegenüber S2 und S3 | G0 sofort und nebenher; G1 bis G3 erst nach der Abnahme von S2, es sei denn, der Owner zieht das Gespräch vor. |
| G-E9 | Erster Anbieter für Spur B (ist V-E1 aus ADR 0060) | Entschieden am 05.12.2026 durch den Bau: eigene Erkennung und eigene Stimme auf Modal (Whisper large-v3-turbo, Qwen3-TTS), kein fremder Anbieter. |

## 10. G0: Stand und Messwerte (05.12.2026)

Die Probe läuft als Modal-App `uguroezdamar-voice-probe` im Workspace `ugur44ist` (`apps/api/modal/haru_probe.py`, Zugangsschutz in `haru_gate.py`). Code und Gewichte sind auf einen Commit festgelegt. Sie ist kein Teil der Plattform und wird nach der Hörprobe gestoppt.

**Gemessen, ohne Ohr** (30 s, Haru eröffnet auf Deutsch gegen Stille; ein Rahmen ist 133 ms):

| Messung | Wert |
| --- | --- |
| L4, PyTorch-Codec | 77 ms je Rahmen (höchstens 97) auf einem Host, 115 ms (höchstens 123) auf einem anderen. Echtzeit, aber ohne verlässliche Reserve |
| L4, Triton-Codec | 62 ms (höchstens 70) |
| A10, PyTorch-Codec | 66 ms (höchstens 73) |
| A10, Triton-Codec, im laufenden Server | 51 ms laut Aufwärmlauf des Servers |
| GPU-Speicher | 10,8 GB |
| Gewichte laden (aus dem Volume) | 6 bis 10 s |
| Kaltstart bis „bereit“ | 43 s auf der L4; 58 s auf der A10 mit Triton, davon 24 s für das Übersetzen der Kernels |
| Sitzungsstart bei warmem Server | 0,3 s für Karte und 30 s Stimmreferenz; Handshake auf dem WebSocket nach 0,1 s |
| Deutsch als Text | Ja. Die deutsche Karte wirkt, Haru stellt sich vor und fragt zurück. Wie es klingt, entscheidet das Ohr |
| WebSocket über Modal | Funktioniert über den Eingang `eu-west` |

**Was dabei auffiel:**

- **Der Eingang von Modal steht ohne Angabe in `us-east`**, auch wenn der Container in Europa läuft. `routing_region="eu-west"` behebt das und lässt sich nur beim ersten Deploy einer Funktion setzen. Für `voice.py` in G2 gilt das von Anfang an.
- **L4-Hosts sind verschieden schnell.** Zwei Läufe mit demselben Code lagen 50 % auseinander. Für G2 heißt das: A10 oder Triton-Codec, und die Zeit je Rahmen gehört in die Messwerte jeder Sitzung.
- **Haru liefert keine Stimme mit.** Als Standardstimme der Probe dient eine Aufnahme, die Haru ohne Referenz selbst erzeugt hat. Sie gehört niemandem.
- `transformers` meldet beim Start, dass zwei schnelle Bausteine fehlen (`causal_conv1d`, `flash-linear-attention`) und es auf langsamere Wege ausweicht. Mit ihnen wäre mehr Reserve möglich; nicht geprüft.

**Offen, nur mit dem Ohr am iPhone zu klären:**

| Frage | Ergebnis |
| --- | --- |
| Klingt das Deutsch natürlich? Bleibt Haru im Deutschen? | |
| Lässt sich Haru unterbrechen, ohne dass das Gespräch stolpert? | |
| Lautsprecher gegen Kopfhörer: Antwortet Haru auf sich selbst? | |
| Gefühlte Verzögerung im WLAN und im Mobilfunk | |
| 20 Minuten am Stück: Aussetzer, Abdriften, Wiederholungen? | |
| Hält sich Haru an eine eigene Karte (Name, Rolle, Situation)? | |
| Wie falsch sind Antworten auf Fragen nach Fakten? | |
| Urteil: weiter mit G1 und G2, anderes Modell, oder nur Spur B | |
