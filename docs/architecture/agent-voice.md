# Stimme der Agenten: Entwurf

- **Stand:** 02.12.2026, Vorschlag zu [ADR 0060](decisions/0060-agents-speak.md)
- **Ziel:** Jeder Mitarbeiter im Office hat eine eigene Stimme. Ist sie eingeschaltet, hört der Owner die Antwort, während sie geschrieben wird: ohne Lücken und ohne vorgelesenen Code. Er kann jederzeit unterbrechen. Der Anbieter lässt sich tauschen, ohne dass Office oder Runtime es merken.
- **Messlatte:** Vom ersten Wort im Chat bis zum ersten Ton höchstens 700 ms (Median, mit Zuhörer). Keine hörbaren Lücken zwischen Sätzen. Stopp in unter 100 ms.

## 1. Überblick

```text
Agent (Cloud oder Rechner)
  └─ onDelta ─> DeltaBuffer ──(200 ms, wenn jemand zuhört)──> LiveHub ──WS──> Office (Browser)
                                                                              │
                         ┌──────────────── VoiceController ◄──────────────────┘
                         │  wählt, was gesprochen wird (Chat offen? Person gewählt? Zwischentext?)
                         ▼
          Sprachkanal /api/voice (WS, Ticket) ─────────────────────────────────┐
                                                                               ▼
apps/api/src/voice  ─ VoiceSession (ein Zuhörer)                                │
   ├─ UtteranceSource      Text einer Äußerung (vom Browser, später aus der Runtime)
   ├─ SpeakableFilter      Markdown → sprechbarer Text (streamend)
   ├─ Lexicon              Aussprache je Mandant (Alias-Regeln)
   ├─ SentenceChunker      Sätze und Teilsätze, deutschtauglich
   ├─ VoiceResolver        Mitarbeiter → Stimme → Anbieterkette (Datenrichtlinie!)
   ├─ Metered(Fallback(Cached(Segmented?(SpeechPort))))
   └─ AudioFramer          PCM in Binärrahmen + Zeitmarken
                                                                               │
          ◄──────────── Binärrahmen (PCM 24 kHz) + JSON (Zeitmarken, Ende) ─────┘
Office: SpeechPlayer (AudioWorklet-Ringpuffer) ─> Lautsprecher
        ├─ Pegel/Viseme ─> Figur im Büro bewegt den Mund
        └─ gespielte Frames ─> Wort-Hervorhebung in Sprechblase und Chat
```

Begriffe:
- **Äußerung (utterance):** Der zusammenhängende Text eines Mitarbeiters in einem Schritt eines Gesprächs: ein Zwischentext oder die Antwort. Sie hat eine eigene ID, und abbrechen lässt sie sich nur als Ganzes.
- **Segment:** Das Stück Text, das auf einmal an den Anbieter geht. Meist ist das ein Satz, beim ersten Stück ein Teilsatz.
- **Stimme (voice profile):** Anbieter, Modell, Stimmen-ID, Sprache, Tempo und Stiltext, dazu eine Kette von Ersatzstimmen.

## 2. Der Port

`apps/api/src/voice/port.ts`, plattformfrei:

```ts
export type AudioFormat =
  | { encoding: "pcm_s16le"; sampleRate: 16000 | 22050 | 24000 | 44100 | 48000 }
  | { encoding: "mp3" | "opus"; sampleRate: number };

export interface SpeechCapabilities {
  /** Takes text while it streams over one connection (provider WebSocket). Otherwise SegmentedSpeech feeds sentences. */
  incrementalInput: boolean;
  /** Keeps prosody across segments of one utterance (contexts, continue, previous_text). */
  continuity: boolean;
  /** Timing of spoken text, for highlighting and lip movement. */
  alignment: "none" | "word" | "char";
  visemes: boolean;
  /** Free-text delivery instructions ("ruhig, leicht amüsiert"). */
  instructions: boolean;
  formats: AudioFormat[];
  /** ISO 639-1 codes, or every language the model handles. */
  languages: string[] | "multilingual";
  /** Longest text one request or message may carry. */
  maxChars: number;
}

export interface VoiceRef {
  provider: string;
  model: string;
  voiceId: string;
  language: string;
  speed?: number;
  instructions?: string;
}

export interface SpeechOptions {
  voice: VoiceRef;
  format: AudioFormat;
  signal: AbortSignal;
}

export type SpeechPart =
  | { type: "audio"; segment: number; data: Uint8Array; format: AudioFormat }
  | { type: "alignment"; segment: number; unit: "word" | "char"; items: { text: string; startMs: number; endMs: number }[] }
  | { type: "visemes"; segment: number; items: { id: string; startMs: number }[] }
  | { type: "segment_end"; segment: number; characters: number }
  | { type: "finish"; characters: number; providerMs: { firstAudio: number | null; total: number } };

/** Text in while it streams; audio out. The adapter owns the connection until finish, error or abort. */
export interface SpeechStream {
  /** Appends text; a segment ends at flush(). */
  push(text: string): void;
  /** Speak what has been pushed so far as one segment. */
  flush(): void;
  /** No more text; parts end with finish. */
  end(): void;
  readonly parts: AsyncIterable<SpeechPart>;
}

export interface SpeechPort {
  readonly provider: string;
  readonly capabilities: SpeechCapabilities;
  /** False without credentials; the resolver then skips it. */
  available(): boolean;
  /** One finished text. Context helps prosody where the provider supports it. */
  synthesize(text: string, options: SpeechOptions & { previousText?: string; nextText?: string }): AsyncIterable<SpeechPart>;
  /** Only when capabilities.incrementalInput. */
  open?(options: SpeechOptions): SpeechStream;
}

export class SpeechError extends Error {
  constructor(message: string, readonly provider: string, readonly status?: number) { super(message); }
  /** Rate limits, outages and a missing first byte are worth the next provider; bad text or voice is not. */
  get retryable(): boolean { return this.status === undefined || this.status === 408 || this.status === 429 || this.status >= 500; }
}
```

Warum diese Form:
- **Vercel AI SDK 7:** `StreamingSpeechModelV4` nimmt Text als Strom an und liefert `audio`, `finish` und Nutzung. `push`/`flush`/`end` und die Teile entsprechen dem. Ein späterer Adapter `AiSdkSpeech` bleibt damit eine Datei.
- **LiveKit Agents:** Die Fähigkeiten (`streaming`, `aligned_transcript`), `StreamAdapter` mit Satzschneider und `FallbackAdapter` liefern die Vorbilder für `capabilities`, `SegmentedSpeech` und `FallbackSpeech`.
- **Pipecat:** Textfilter, Kontext-IDs je Äußerung und der Abbruch, der nur gesprochene Wörter behält, liefern das Vorbild für Textstrecke und Stopp.

### Hüllen (`apps/api/src/voice/wrappers/`)

| Hülle | Aufgabe |
| --- | --- |
| `SegmentedSpeech` | Macht aus `synthesize` ein `open()`. Jedes Segment ist eine Anfrage mit `previousText`. Höchstens zwei Segmente laufen voraus, die Ausgabe bleibt in Reihenfolge. |
| `FallbackSpeech` | Kette aus Stimmen. Ein Fehler oder ein fehlender erster Ton nach 1,5 s wechselt an der nächsten Segmentgrenze und wiederholt dieses eine Segment. Beim Wechsel mitten in der Antwort ändert sich die Stimme hörbar; das meldet `error {fallback}` dem Office. |
| `CachedSpeech` | Speichert die ganze Äußerung über `BlobPort` (R2 bzw. Dateisystem) unter `sha256(provider, model, voice, settings, format, lexikonVersion, sprache, text)`. Es greift beim Nachhören, beim Probehören und bei festen Sätzen. Einzelne Sätze werden nicht gespeichert, weil ihr Klang vom Zusammenhang abhängt. |
| `MeteredSpeech` | Zählt die Zeichen, die wirklich zum Anbieter gingen, und bucht sie mit Preis in den Ledger. Es prüft vor jedem Segment Tages- und Antwortgrenze. |

## 3. Textstrecke (`apps/api/src/voice/text/`)

Alles streamend: Jede Stufe nimmt Textstücke an und gibt sprechbare Stücke weiter, ohne auf das Ende zu warten.

**SpeakableFilter** (Zustandsautomat für Markdown):

| Eingabe | Gesprochen |
| --- | --- |
| Codeblock ```` ``` ```` | einmal je Block: „Den Code findest du im Chat.“; mehrere hintereinander zählen als einer |
| `inline code` | bis 24 Zeichen und ohne Sonderzeichen: der Inhalt; sonst nichts |
| `[Text](https://…)` | Text |
| nackte URL | die Domain („github.com“), lange Pfade fallen weg |
| Tabelle | „Die Tabelle steht im Chat.“ |
| Überschrift, Listenpunkt, Leerzeile | Satzende |
| `**fett**`, `_kursiv_`, `>` | Zeichen fallen weg |
| Emojis (`\p{Extended_Pictographic}`) | fallen weg |
| `#123`, `PR #45` | „Nummer 123“, „Pull Request 45“ (Lexikon) |
| Pfade `apps/api/src/x.ts` | „x.ts in apps/api“ |
| Versionen `v1.2.3`, Hashes | Version bleibt, Hashes ab 7 Hexzeichen fallen weg |

**Lexicon:** Alias-Regeln je Mandant, also Text vor Text. Das funktioniert bei jedem Anbieter, anders als Phonem-Tags. Voreingestellt sind Projektnamen, `CI`, `PR`, `QA`, `ADR` und Mitarbeiternamen. Bearbeitet werden sie in *Einstellungen → Stimmen*. Eine Versionsnummer geht in den Cache-Schlüssel ein.

**SentenceChunker:**
- Ein Punkt wird erst entschieden, wenn das nächste sichtbare Zeichen da ist.
- Keine Trennung:
  - vor Kleinbuchstaben oder Ziffern;
  - nach Abkürzungen aus der Liste (z. B., d. h., u. a., bzw., ca., usw., Dr., Prof., Nr., Str., ggf., evtl., inkl., vgl., S., Abs., Mr., e.g., i.e.);
  - nach Ordnungszahlen vor einem Monat („3. Oktober“);
  - in Datum, Uhrzeit, Dezimalzahl und Version.
- Erstes Stück: an `, ; : –` ab 25 Zeichen. Kommt nach 400 ms keine Grenze, wird an einer Wortgrenze geschnitten.
- Weitere Stücke: ganze Sätze, höchstens 280 Zeichen. Ist ein Satz länger, wird am Teilsatz geschnitten, sonst an einer Wortgrenze.
- Anbieter mit eigenem Puffer (ElevenLabs `chunk_length_schedule`, Cartesia `max_buffer_delay_ms`, Inworld `autoMode`): Der Schneider sendet Token für Token und löst mit `flush` an seinen Grenzen aus. So bleibt die Entscheidung bei uns und gleich für jeden Anbieter.
- Tests: eine Tabelle mit deutschen und englischen Grenzfällen in `tests/voice-chunker.test.ts`. `Intl.Segmenter` wird nur dort genutzt, wo die Regeln nichts sagen. JavaScriptCore und SpiderMonkey trennen anders als V8.

**Überschneidung mit den Sprechblasen:** Die Sprechblasen schneiden Live-Text seit dem 02.12.2026 ebenfalls in Sätze (`apps/office/.../ui/bubbles/voice.ts`; „Voice“ meint dort die Blase, nicht Ton). `apps/api` darf keine Workspace-Pakete importieren, deshalb gibt es keinen gemeinsamen Code. Beide Schneider prüfen gegen dieselbe Tabelle von Grenzfällen. Sobald Ton läuft, können die Blasen die Segmentgrenzen und Zeitmarken des Sprachkanals übernehmen; dann klingen und erscheinen Sätze im selben Takt.

Zahlen, Daten und Einheiten normalisiert der Anbieter, wenn er es kann (ElevenLabs `apply_text_normalization: auto` mit `language_code: de`). Eigene Regeln gibt es nur für das, was dort nachweislich falsch klingt; sie wachsen mit Beispielen im Test.

## 4. Sprachkanal (Protokoll `v1`)

`POST /api/voice-ticket` gibt ein Einmal-Ticket aus, wie beim Live-Hub, über eine Server Action des Office mit `API_SERVICE_TOKEN`. `GET /api/voice?ticket=` öffnet den WebSocket.

- Cloudflare: ein Durable Object `VoiceSession` je Verbindung (`src/cloudflare/voice-object.ts`). Jede eingehende Nachricht bekommt dort ihr eigenes CPU-Budget, und der Anbieter-WebSocket bleibt offen.
- Node-Host: derselbe Kern am WebSocket-Server (`src/node/voice.ts`).

Browser → Server (JSON):

| Nachricht | Bedeutung |
| --- | --- |
| `hello {v:1, formats:["pcm_s16le@24000","mp3"]}` | Was der Spieler kann |
| `say {utterance, threadId, agentId, kind:"answer"\|"aside", text}` | Text anhängen. Die erste Nachricht einer Äußerung prüft den Zugriff auf den Thread und wählt die Stimme. |
| `final {utterance, eventId}` | Die Äußerung ist zu Ende. Der Server liest die gespeicherte `message`, spricht einen fehlenden Rest und protokolliert eine Abweichung. |
| `replay {eventId}` | Eine gespeicherte Nachricht vorlesen (mit Cache) |
| `preview {agentId \| voice}` | Probehören mit festem Satz (mit Cache) |
| `cancel {utterance?}` | Eine oder alle Äußerungen abbrechen, beim Anbieter `close_context` |
| `played {utterance, startedMs, underruns}` | Messwerte des Spielers |

Server → Browser:

| Nachricht | Bedeutung |
| --- | --- |
| `start {utterance, seq, voice, format, provider}` (JSON) | Ordnet einer Äußerung eine kurze Nummer `seq` zu |
| Binärrahmen | 8 Byte Kopf: `u32 seq`, `u16 segment`, `u16 flags` (Bit 0 = letzter Rahmen des Segments). Danach PCM oder ein ganzes kodiertes Segment |
| `alignment {seq, segment, unit, items}` | Zeitmarken relativ zum Segment, bezogen auf den Originaltext |
| `visemes {seq, segment, items}` | wo der Anbieter sie liefert (Inworld) |
| `done {seq, characters, costUsd}` | Äußerung fertig |
| `error {seq?, code, message, fallback?}` | `fallback: true` heißt: Es geht mit der nächsten Stimme weiter |
| `limit {reason, resetsAt}` | Tages- oder Antwortgrenze erreicht. Das Office zeigt es und liest nicht weiter vor |

Audio vom Anbieter kommt oft als Base64 in JSON. Der Server wandelt es in Bytes um, damit der Browser nur Binärrahmen sieht und ein Drittel weniger lädt.

**Woher kommt der Text?** Vom Browser, der ihn als `delta` ohnehin bekommt. Gründe:
- keine Kopplung an die Runtime;
- jede Textquelle zählt gleich: Cloud, Rechner, Nachhören;
- Kosten entstehen nur mit Zuhörer.

Das Missbrauchsrisiko (eigener Text über unsere Rechnung) begrenzen das Ticket, die Prüfung des Threads, die Zeichengrenzen und der Abgleich mit `final`. Für Sprechen ohne Browser bekommt `UtteranceSource` einen zweiten Eingang direkt aus `DeltaBuffer`, ohne Änderung am Rest.

**Schnellerer Live-Text:** `liveViewers` meldet zusätzlich, ob für einen Thread eine Sprachverbindung zuhört. Wenn ja, flusht `DeltaBuffer` alle 200 ms (`VOICE_DELTA_FLUSH_MS`), sonst wie bisher jede Sekunde.

## 5. Im Office

Ort: `apps/office/src/features/agents/ui/voice/`. Die Stimme gehört zu den Agenten, ein eigenes Feature dürfte deren Live-Strom nicht importieren.

| Teil | Aufgabe |
| --- | --- |
| `useVoiceChannel` | Ticket, WebSocket, Neuverbindung, `hello` |
| `VoiceController` | Entscheidet, was gesprochen wird: Es liest die `delta`, `model_result`, `tool_call` und `message` des Live-Stroms mit. Es führt eine Warteschlange mit einer Stimme zur Zeit. Vorrang hat der offene Chat, dann die gewählte Person, dann alle anderen. Was fremd ist und länger als 10 s wartet, verfällt und bleibt Text. |
| `SpeechPlayer` | Ein `AudioContext`, freigeschaltet beim Einschalten der Stimme oder beim Senden (Autoplay-Regel, iOS: nur in `click`/`touchend`). AudioWorklet-Ringpuffer mit 150 ms Vorlauf. Kodierte Segmente gehen per `decodeAudioData` in denselben Zeitplan. Ausblenden in 15 ms beim Stopp. Rahmen einer abgebrochenen `seq` werden verworfen. `navigator.audioSession.type = "playback"`, wo vorhanden. |
| `BrowserSpeech` | Rückfall ohne Server: `speechSynthesis`, ein Satz je Äußerung (Chrome bricht nach etwa 15 s ab). Er gilt für private Projekte ohne passenden Anbieter, beim Erreichen des Limits (auf Wunsch) und ohne Netz. |
| Hervorhebung | Zeitmarken plus gespielte Frames aus dem Worklet. So sind Sprechblase und Chat Wort für Wort synchron. |
| Figur | Pegel (AnalyserNode) oder Viseme bewegen den Mund. Der Sprecher bekommt einen Ring. |

Bedienung:
- **Composer:** Lautsprecher-Schalter neben dem Mikrofon. Beides an heißt Gesprächsmodus (V5).
- **Nachricht:** „Vorlesen“ an jeder Antwort.
- **Stopp:** Esc, Klick auf den Ring, neue Nachricht oder Beginn des Diktats.
- **Einstellungen → Darstellung:** Vorlesen an oder aus; Umfang (Chat, gewählte Person, ganzes Büro); Lautstärke; Tempo; Zwischentexte; stumme Personen (wie `bubbleMuted`). Diese Werte stehen in `StagePrefs`, also localStorage.
- **Einstellungen → Stimmen:** Stimme je Mitarbeiter mit Probehören, Lexikon, Tagesgrenze. Die Schlüssel der Sprachanbieter stehen in *Modelle und Schlüssel*, im selben Katalog wie die Modellanbieter.

### Gebaut: Gespräch mit der Stimme des Browsers (05.12.2026)

Der Gesprächsmodus (V5) ist mit der Stimme ohne Anbieter vorgezogen, ohne Änderung am Server: `apps/office/src/features/agents/ui/talk/`. Er spricht mit dem Agenten selbst, mit dessen Werkzeugen, Freigaben und Gedächtnis; die Wörter des Gesprächs stehen im selben Thread wie getippte.

| Teil | Aufgabe |
| --- | --- |
| `TalkButton`, `TalkStrip` | Knopf neben dem Mikrofon im Eingabefeld des Office (`CommandBar`), aktiv bei genau einem anwesenden Empfänger. Während des Gesprächs steht an der Stelle des Textfelds, wer dran ist, was verstanden wurde und was gesagt wird. |
| `Conversation` | Wer dran ist: zuhören, senden (wie eine getippte Nachricht, `sendToAgents`), Antwort aus dem Live-Strom des Office mitlesen, vorlesen, wieder zuhören. Ohne React und ohne Browser testbar. |
| `Listener` | Spracherkennung des Browsers. Ein Zug endet nach 1,4 s Stille; endet die Erkennung von selbst, beginnt sie neu und behält das Gesagte. Während der Agent dran ist, hört sie weiter mit, ohne dass daraus ein Zug wird. |
| `echo` | Hineinsprechen: Das Mikrofon hört auch den Lautsprecher. Was die Erkennung mithört, wird mit dem verglichen, was der Agent gerade sagt. Wörter, die in seiner Reihenfolge zurückkommen, sind Echo (auch mit einem Buchstaben Abweichung oder als halbes Kompositum). Zwei eigene Wörter des Owners oder ein „Stopp“ lassen den Agenten sofort verstummen; der Zug des Owners beginnt mit dem, was er hineingesagt hat. |
| `speechText`, `answer` | Die Textstrecke aus Abschnitt 3 im Kleinen: Satz für Satz, ohne Markdown, Code und Tabellen („Den Code findest du im Chat.“), höchstens 1500 Zeichen je Antwort, danach „Den Rest findest du im Chat.“ |
| `Speaker`, `voices` | `BrowserSpeech`: `speechSynthesis`, ein Satz je Äußerung, je Person immer dieselbe Stimme des Geräts. |
| `presence` | Die Figur des Gesprächspartners nimmt in der Welt die Haltung „spricht“ oder „hört zu“ ein (`OfficeSimulation.converse`), trägt die Marke am Namen, und das Office wählt sie aus. |

Abweichungen vom Ziel in V5, bis der Sprachkanal aus V1 steht:

- **Hineinsprechen über den Textvergleich, nicht über den Ton.** Der Owner kann dem Agenten ins Wort fallen (`echo`); der Knopf „Unterbrechen“ bleibt. Getrennt wird am erkannten Text, weil der Browser weder den Ton seiner Stimme noch eine Echounterdrückung für seine Erkennung herausgibt. Die ersten ein bis zwei Wörter des Owners können dabei verloren gehen oder Wörter des Agenten enthalten. Erst der Sprachkanal aus V1 mit eigenem Mikrofonstrom, Echounterdrückung und Spracherkennung auf dem Server macht daraus Vollduplex wie bei einem Realtime-Modell.
- **Am Telefon zunächst aus.** *Einstellungen → Darstellung → Im Gespräch hineinsprechen* (`StagePrefs.talkOver`): Automatisch heißt am Computer an, auf Geräten mit Fingerbedienung aus. Dort verstummen manche Browser, sobald das Mikrofon offen ist; auf dem iPhone ist das nicht geprüft. Mit „An“ lässt es sich dort ausprobieren. Ohne Hineinsprechen hört niemand zu, während der Agent spricht.
- **Stimmen des Geräts.** Qualität und Auswahl hängen vom Browser ab; in Chrome geht der Ton der Erkennung an Google. Eine Stimme vom Server tritt hinter denselben vier Aufrufen an die Stelle von `Speaker`.
- **Kein Ton im Hintergrund.** Esc, ein anderer Empfänger und das Weglegen der Seite beenden das Gespräch; es bleibt kein Mikrofon offen.
- **Kein Verbrauch für Sprache.** Es entstehen nur die Kosten des Agentenlaufs.

### Gebaut: Gespräch mit menschlicher Stimme (05.12.2026)

Der Owner hat die Stimme des Browsers gehört und abgelehnt. Die erste menschliche Stimme des Talk-Knopfs war Haru-4B (Apache-2.0, [Plan](../product/voice-conversation-plan.md)) auf einer eigenen GPU. Beide Seiten sprechen gleichzeitig; das Modell hört den Owner, während es redet, und verstummt von selbst. Seit dem [nächsten Abschnitt](#gebaut-der-agent-selbst-mit-menschlicher-stimme-05122026) heißt diese Wahl *Plaudern*; Standard ist der Agent selbst mit menschlicher Stimme.

```text
Office (Browser)                                   apps/api (Worker oder Node-Host)
  Talk-Knopf ── Server Action openVoice ─────────> POST /api/voice/session {agentId, language}
                                                     Rollenkarte aus Rolle, Owner, letzten Gesprächstiteln
                <──────── {url, ticket} ───────────  Ticket: HMAC-SHA256 mit VOICE_TICKET_SECRET, 3 Minuten gültig
  Mikrofon ─ AudioWorklet ─ PCM 24 kHz ─┐
                                        ▼
        wss://…modal.run/talk   ein WebSocket, direkt zum Sprachdienst      apps/api/modal/voice_server.py
                                        ▲                                     prüft das Ticket, lädt Haru, zählt Sekunden
  Lautsprecher ─ AudioWorklet ─ PCM ────┘
```

| Teil | Aufgabe |
| --- | --- |
| `apps/api/modal/voice.py` | Modal-App `uguroezdamar-voice` im Workspace `ugur44ist`: A10, Region `eu`, Eingang `eu-west`, höchstens ein Container, drei Minuten Nachlauf. Dazu `download` (Gewichte, fester Commit) und `make_voices` (Stimmen). |
| `apps/api/modal/voice_server.py` | Der Dienst: nimmt sofort Verbindungen an und lädt das Modell dahinter (ein Browser gibt einen Socket auf, der eine Minute nicht aufgeht). Prüft das Ticket, öffnet je Ticket genau ein Gespräch, eines zur Zeit, beantwortet jeden Mikrofonrahmen (3200 Abtastwerte, 133 ms) mit einem Rahmen der Stimme und dem gesprochenen Text. Hält die Grenzen und zählt die Sekunden je Mandant und Tag in einem `modal.Dict`. Mit `--fake` läuft er ohne GPU als Echo, für Tests der Oberfläche. |
| `apps/api/src/voice/` | `ticket.ts` signiert, `card.ts` schreibt die Rollenkarte in neun Sprachen, `routes.ts` gibt Adresse und Ticket aus (`/api/voice`, `/api/voice/session`). Kein Cloudflare-Code; der Node-Host kann dasselbe. |
| `apps/office/public/voice/worklets.js` | Der Audio-Thread: Mikrofon in Rahmen schneiden, Stimme über einen kleinen Puffer abspielen (Start bei zwei Rahmen, Verwerfen ab fünf), Pegel melden. |
| `ui/talk/duplex/` | `BrowserAudio` (ein `AudioContext` mit 24 kHz für Aufnahme und Wiedergabe, Echounterdrückung des Browsers), `VoiceCall` (Ablauf eines Gesprächs, ohne Browser testbar), `protocol`. |
| `ui/talk/useTalk` | Wählt nach `StagePrefs.talkVoice` zwischen `useAgentTalk` (der Agent selbst, nächster Abschnitt), `useVoiceTalk` (Plaudern mit Haru) und `useBrowserTalk`; hält den Bildschirm wach, beendet mit Esc und beim Weglegen der Seite. |
| *Einstellungen → Darstellung* | *Stimme im Gespräch* (Mitarbeiter, Plaudern, Browser) und *Sprache im Gespräch* (Deutsch, English, Español, Français, Português, Русский, 日本語, 한국어, 中文). |

Protokoll des Sockets (Version im Ticket, `v1`): Die erste Nachricht des Browsers ist `{"type":"start","ticket":…}`; das Ticket steht nie in einer Adresse. Der Dienst antwortet mit `status` (`loading` beim Kaltstart, `preparing`), dann `ready`. Danach in beide Richtungen Binärnachrichten: PCM, 16 Bit, mono, 24 kHz. Dazu vom Dienst `text` (was die Stimme gerade sagt) und am Schluss `end` mit Grund und Dauer; vom Browser `stop`. Ohne Kompression: Hinter Modals Eingang gingen komprimierte Nachrichten verloren.

Grenzen, alle im Dienst durchgesetzt und nicht im Browser: 30 Minuten je Gespräch und 60 Minuten je Tag (beides steht im Ticket, G-E5), Auflegen nach 90 s ohne ein Wort von beiden, nach 15 s ohne Mikrofon, ein Gespräch zur Zeit. Kosten: A10 in `eu` etwa 1,14 $ je Stunde, also rund 2 Cent je Gesprächsminute, plus drei Minuten Nachlauf je Gespräch. Der erste Anruf nach einer Pause wartet 45 bis 60 s auf den Kaltstart; das Office zeigt so lange „wacht auf“.

Gemessen am 05.12.2026 gegen den ausgelieferten Dienst, mit Ton hinein und Ton heraus (17 Testgespräche, davon 11 in der endgültigen Einstellung; die Frage des Owners spricht eine Stimme von Windows: „Hallo, hier ist Ugur. Na, wie läuft es bei dir gerade? Erzähl mal, woran arbeitest du im Moment?“):

| Größe | Ergebnis |
| --- | --- |
| Kaltstart bis `ready` | 46 bis 67 s; bei warmem Dienst 0,7 bis 1,5 s |
| Antwort je Rahmen | im Mittel 116 bis 140 ms nach dem Senden, 95 %: 134 bis 184 ms; kein verlorener Rahmen |
| Wartet, bis man es anspricht | in 9 von 11 Gesprächen kein Laut, solange der Owner nichts gesagt hat; einmal ein „Na, ja“, einmal ein Geräusch ohne Worte |
| Antwortet passend zur Karte | in 10 von 11: grüßt mit Namen, fragt zurück, nennt Rolle und Arbeit („Hallo Ugur, wie geht's dir“, „ich bin gerade im Büro von Ugur und ich arbeite als Entwickler“, „ich ändere Code und ich öffne Pull Requests“); einmal blieb es bei „wie geht's? Ja“ |
| Hineinsprechen | Der Owner spricht nach sechs Sekunden in die Antwort hinein (3 Gespräche): Haru verstummt nach spätestens fünf Sekunden; in einem der drei redete es gegen Ende wieder mit |
| Alle vier deutschen Stimmen | je ein Gespräch, alle mit der verlangten Stimme bestätigt (`ready` nennt sie) |

Zwei Einstellungen folgen aus diesen Messungen und stehen im Code:

- **Der Anrufer spricht zuerst** (`speakFirst: false` in `routes.ts`). Soll Haru gegen Stille eröffnen, beginnt es mitten in einem Gespräch, das es nie gab („was gibt es zu essen“, „ich glaube das war's“): 6 von 6 Eröffnungen waren so. Angesprochen grüßt es. Das Office sagt deshalb „Sag einfach hallo“.
- **Die Karte ist geschrieben wie Harus eigene** (`card.ts`, Vorbild `haru/assets/cards/<sprache>.json`): erst wer die Person ist, dann wie sie redet, dann die Situation als kleine Szene. Eine Karte aus Regeln („keine Werkzeuge, nimmt keine Aufträge an“) brachte Haru dazu, über die Regeln zu reden.

Was diese Stufe nicht ist, und im Office auch so steht:

- **Die Stimme ist nicht der Agent.** Haru lässt sich nach Gesprächsbeginn nicht steuern, hat keine Werkzeuge und kein Gedächtnis. Es weiß nur, was die Karte sagt: Rolle, Owner, Titel der letzten Gespräche. Es plaudert, auf Deutsch umgangssprachlich, versteht Namen manchmal falsch („Hallo Hugo“) und kann Unsinn erzählen. Aufträge gehen über den Chat oder über die Wahl *Mitarbeiter*: Dort spricht der Agent selbst mit menschlicher Stimme (Spur B des Plans, nächster Abschnitt).
- **Der Ton geht direkt zum Dienst, nicht über die API.** Das weicht von Punkt 1 der Entscheidung und von Festlegung 1 des Plans ab. Grund: Ein Durable Object je Gespräch zählt auf dem Free-Plan gegen die Tagesgrenze, die den Chat schon zweimal angehalten hat, und jeder Rahmen ginge zweimal durch den Worker. Was die Mitte leisten sollte, leistet jetzt das Ticket (wer, wie lange) und der Dienst (Grenzen, Zählung). Es fehlt dadurch die Mitschrift der Nutzerseite; die Wörter der Stimme zeigt das Office, speichert sie aber nicht.
- **Stimmen sind erzeugt, nicht geliehen.** `make_voices` lässt Haru ohne Vorlage sprechen und behält je Sprache vier Stimmen, nach Tonhöhe geordnet (`<sprache>-1`, die tiefste, bis `-4`); alle neun Sprachen haben vier (Deutsch: 107, 166, 183 und 209 Hz). Reichen acht Versuche nicht, wie zuerst im Deutschen, holt `make_voices --languages de --candidates 24` nach, ohne die anderen Sprachen anzufassen. Jede Rolle hat je Sprache immer dieselbe. Die Stimme eines echten Menschen kommt so nie in den Dienst; eine eigene Stimme mit Einwilligung bleibt G6. Ausgewählt wurde nach Messwerten (Sprechanteil, Tonhöhe), nicht nach Gehör.
- **Verbrauch steht noch nicht im Office.** Der Dienst zählt die Sekunden und hält die Tagesgrenze; unter *Verbrauch & Limits* erscheint das Gespräch noch nicht.
- **Nur Entwicklung.** `VOICE_URL` steht in `wrangler.jsonc` nur unter `env.dev`. Produktion bekommt die Adresse, wenn der Owner die Stimme gehört und freigegeben hat.
- **Nicht am echten Gerät gehört.** Geprüft sind der Dienst mit Ton über das Netz und das Office im Browser gegen den Echo-Dienst mit einem künstlichen Mikrofon. Ob die Echounterdrückung am iPhone über den Lautsprecher reicht, zeigt erst das Gerät; mit Kopfhörern ist es sicher.

### Gebaut: Der Agent selbst mit menschlicher Stimme (05.12.2026)

Haru klingt menschlich, ist aber nicht der Agent. Der Owner will beides: mit dem Mitarbeiter selbst reden, der seine Werkzeuge und sein Gedächtnis hat, in einer menschlichen Stimme, und ihm ins Wort fallen können. Das ist Spur B des [Plans](../product/voice-conversation-plan.md) und seit diesem Tag der Standard des Talk-Knopfs (*Stimme im Gespräch: Mitarbeiter*).

Der Ablauf des Gesprächs bleibt der von oben (`Conversation`): Eine Pause schickt das Gesagte als Nachricht, wie getippt; die Antwort kommt über die eine Live-Verbindung des Office und wird Satz für Satz gesprochen. Ausgetauscht sind nur Ohr und Mund. Statt des Browsers hören und sprechen zwei Modelle auf der eigenen GPU:

```text
Office (Browser)                                       apps/api
  Talk-Knopf ── openVoice(…, "agent") ───────────────> POST /api/voice/session {agentId, language, lane: "agent"}
                <──────── {url, ticket} ─────────────   Ticket mit lane "agent" und Namen für die Erkennung
  Mikrofon ─ PCM 24 kHz, ohne Pause ─┐
  Sätze der Antwort als Text ────────┤
                                     ▼
       wss://…-speak…modal.run/talk     ein WebSocket             apps/api/modal/speech_server.py
                                     ▲                               Silero VAD ─ Whisper large-v3-turbo   (Ohr)
  verstandener Text, Stimme als PCM ─┘                               Qwen3-TTS 1.7B, Stimme aus Vorlage    (Mund)

  verstandener Satz ── sendToAgents ──> der Agent, wie im Chat ──> Live-Text ──> Sätze (answer.ts, speechText.ts)
```

| Teil | Aufgabe |
| --- | --- |
| `apps/api/modal/speech_server.py` | Der Dienst der Spur B. Erbt Ticketprüfung, Grenzen, Zählung und den Ablauf einer Verbindung von `voice_server.py`. Ohr: Silero VAD schneidet Äußerungen (Beginn nach 160 ms Sprache, Ende nach 1,0 s Pause, 0,4 s Vorlauf), Whisper large-v3-turbo schreibt sie mit, schon während gesprochen wird (erstes Zwischenergebnis nach 0,25 s, dann alle 0,5 s). Namen aus dem Ticket gehen als Hinweis an die Erkennung. Mund: Qwen3-TTS 1.7B (`faster-qwen3-tts`, Streaming), Stimme aus derselben Vorlage wie bei Haru; der Ton wird in Echtzeit mit 0,45 s Vorsprung gesendet, damit nach einem Abbruch nichts mehr unterwegs ist. Ohr und Mund haben je einen Thread: Der Owner wird gehört, während gesprochen wird. `--fake` läuft ohne GPU. |
| `apps/api/modal/voice.py` | Zweite Funktion `speak` derselben Modal-App (A10, Region `eu`, ein Container, drei Minuten Nachlauf) und `download_speech` für die Gewichte (Qwen3-TTS und Whisper, feste Commits). Feste Versionen: `faster-qwen3-tts==0.5.4`, `transformers==5.15.1` (5.24.1 lädt Qwen3-TTS nicht), `silero-vad==6.3`. |
| `apps/api/src/voice/routes.ts` | `lane: "agent"` gibt die Adresse aus `VOICE_SPEECH_URL` und ein Ticket ohne Rollenkarte, dafür mit `hints` (Owner, Name des Mitarbeiters, Wörter des Hauses). `GET /api/voice` meldet beide Spuren (`enabled`, `agent`). Jede Spur ist an, sobald ihre Adresse gesetzt ist. |
| `ui/talk/duplex/line.ts` | `SpeechLine`: Ohr und Mund der `Conversation` über einen Socket. Hält auseinander, was der Owner in seinem Zug sagt und was während der Antwort gehört wird, und macht aus einer Äußerung, die mitten in der Antwort begann, seinen Zug ab seinem ersten Wort (`since`). |
| `ui/talk/useAgentTalk.ts` | Der Haken dazu: `Conversation` mit `wake` (Leitung öffnen, im Tipp auf den Knopf) und `rest` (auflegen). |
| `public/voice/worklets.js` | Kürzere Mikrofonrahmen für diese Spur (1600 Abtastwerte, 67 ms) und eine Lautstärke mit Rampe (40 ms). |

Protokoll, zusätzlich zu `start`, `status`, `ready`, `end` und `stop` von oben. Vom Browser: Binärnachrichten mit dem Mikrofon (PCM, 16 Bit, 24 kHz, beliebige Länge), `{"type":"say","id":n,"text":…}` je Satz, `{"type":"cancel"}`. Vom Dienst: `speech` (jemand beginnt oder hört auf zu sprechen), `heard` (Zwischenstand einer Äußerung), `turn` (die Äußerung nach der Pause), `saying` und `said` je Satz, dazwischen die Stimme als Binärnachrichten, `cancelled` als Antwort auf `cancel`.

Dazwischenreden, in drei Stufen, jede schneller als die nächste und unschärfer:

1. **`speech on`** (rund 0,4 s nach dem ersten Laut): Die Stimme wird leiser (ein Viertel), mehr nicht. Es kann auch ihr eigener Ton aus dem Lautsprecher sein.
2. **Erstes `heard`** (rund 0,9 s): `overheard()` vergleicht das Verstandene mit dem, was der Agent gerade sagt. Sind es eigene Wörter des Owners oder ein Stoppwort, schweigt die Stimme sofort: Der Browser leert den Lautsprecher und schickt `cancel`; was noch ankommt, wird bis `cancelled` verworfen. Der Agent schreibt weiter, gesagt wird davon nichts mehr.
3. **`turn`**: Was der Owner hineingesprochen hat, geht als seine nächste Nachricht an den Agenten, ohne das Echo davor. War es nur „Stopp“, geht nichts ab und er hat das Wort.

Der Knopf *Unterbrechen* bleibt, für laute Räume. *Hineinsprechen: Aus* schaltet die Stufen 2 und 3 ab.

Gemessen am 05.12.2026 auf einer A10, gegen den ausgelieferten Dienst, mit Ton hinein und Ton heraus (die Frage des Owners spricht dieselbe Windows-Stimme wie oben):

| Größe | Ergebnis |
| --- | --- |
| Kaltstart bis `ready` | 22 s mit Gewichten im Zwischenspeicher des Volumes (Laden Qwen3-TTS 11,5 s, Whisper 11,3 s, Aufwärmen 2,5 s); warm unter 1 s |
| Erkennung | alle vier deutschen Testsätze wortgenau, 0,08 bis 0,18 s je Äußerung; der Owner-Satz kam als „Hallo, hier ist Ugur. Na, wie läuft es bei dir gerade? Erzahel mal, woran arbeitest du im Moment?“ (die Windows-Stimme verschluckt das „ä“; mit dem Namenshinweis stimmt „Ugur“) |
| Ende der Äußerung | `turn` 0,5 s nach Ende der Aufnahme, also 1,0 s nach dem letzten Wort |
| Erster Ton nach `say` | 576 ms beim ersten Satz eines Gesprächs, 237 ms danach; die Synthese läuft 2,0- bis 2,2-mal schneller als gesprochen wird |
| Dazwischenreden | `speech on` nach 416 bis 444 ms, erstes `heard` und Abbruch 874 ms nach dem ersten Laut, `cancelled` 55 ms später; danach kamen noch 0,10 s Ton an, die der Browser verwirft |
| GPU-Speicher | 6,3 GB für beide Modelle |
| Im Browser (Office-Labor, Testdienst ohne GPU, künstliches Mikrofon) | aufwachen, zuhören, verstandener Text in der Leiste, Nachricht geht ab, zwei Sätze werden gesprochen und der Zug geht zurück; Hineinsprechen: still nach 0,47 s, kein Ton danach, das Hineingesprochene geht als Nachricht ab |

Der Agent selbst antwortet nicht schneller als im Chat: Zwischen `turn` und dem ersten Satz liegt die Zeit, die das Modell des Mitarbeiters bis zum ersten Satz braucht. Damit dieser Satz nicht noch eine Sekunde im Puffer wartet, schickt `DeltaBuffer` den ersten Satz jedes Schritts sofort (eine Nachricht mehr je Schritt); der Rest geht weiter im Sekundentakt. Die 200 ms aus ADR 0060 für Zuhörer sind damit nicht gebaut: Sie hätten die Zahl der Hub-Aufrufe verfünffacht, und die zählen auf dem Free-Plan.

Was diese Stufe nicht ist:

- **Nicht nach Gehör abgenommen.** Erkennung, Zeiten und Abbruch sind gemessen; wie die Stimme klingt, hat noch niemand beurteilt. Die Vorlagen sind dieselben erzeugten Stimmen wie bei Haru, die Synthese übernimmt von ihnen nur die Klangfarbe (`x_vector_only`).
- **Nicht am echten Gerät geprüft.** Kein echtes Mikrofon, kein iPhone. Über Lautsprecher hört das Mikrofon die Stimme mit; dagegen stehen die Echounterdrückung des Browsers und der Wortvergleich. Mit Kopfhörern ist es sicher.
- **Eine GPU für beide Spuren je Gespräch, nicht zusammen.** `talk` (Haru) und `speak` sind zwei Funktionen mit je einer A10; läuft nur eine Spur, kostet nur sie: rund 2 Cent je Gesprächsminute plus drei Minuten Nachlauf. Grenzen wie oben: 30 Minuten je Gespräch, 60 Minuten je Tag über beide Spuren, ein Gespräch zur Zeit je Dienst.
- **Antworten waren für das Lesen geschrieben.** Der Agent wusste nicht, dass er spricht; seit [Stufe 1](#gebaut-menschlicher-sprechen-stufe-1-05122026) sagt es ihm das Office. `speechText.ts` lässt weiter Code, Tabellen und Adressen weg, und `answer.ts` bricht nach 1500 Zeichen mit einem Hinweis auf den Chat ab.
- **Sprache.** Erkennung und Synthese folgen *Sprache im Gespräch*; der Agent antwortet in der Sprache, in der man ihn anspricht. Geprüft ist Deutsch.
- **Mitschrift** steht im Chat, weil jede Äußerung eine Nachricht ist. Der Ton wird nirgends gespeichert. Verbrauch steht noch nicht im Office.
- **Nur Entwicklung.** `VOICE_SPEECH_URL` steht nur unter `env.dev`.

### Gebaut: Menschlicher sprechen, Stufe 1 (05.12.2026)

Nach dem ersten Gespräch des Owners: Die Stimme war in Ordnung, das Verhalten nicht. Während der Agent Werkzeuge ausführte, war es still; fiel der Owner ihm ins Wort, kam keine Reaktion, und die Antwort ging weiter, als wäre nichts gewesen. Fünf Ursachen, alle im Verhalten, keine im Sprachmodell. Diese Stufe ändert deshalb nur Verhalten, kein Modell.

| Was fehlte | Ursache | Jetzt |
| --- | --- | --- |
| „Ich schau mal nach“ vor einem Werkzeug | Der Agent wusste nicht, dass er gehört wird, und rief Werkzeuge ohne ein Wort auf. | Das Office schickt gesprochene Nachrichten mit `spoken: true`. Der Thread merkt sich das (`VOICE`), und der Systemprompt bekommt die Sprechregel (`voiceRule` in `apps/api/src/tools/team.ts`): zwei, drei kurze Sätze, mündlich, keine Listen, kein Code, vor jedem Werkzeug ein kurzer Satz, was er tut. Eine getippte Nachricht beendet das Sprechen; der Thread eines Tickets spricht nie. |
| Stille, wenn er es trotzdem nicht sagt | Nichts füllte die Lücke. | Beginnt ein Werkzeug, bevor ein Wort gesagt ist, sagt das Office selbst einen kurzen Satz in der Stimme des Mitarbeiters, passend zur Art des Werkzeugs („Moment, ich seh mir den Code an.“). Kommt 3,5 s nichts, „Einen Moment.“; danach alle 11 s „Ich bin noch dran.“, höchstens dreimal je Antwort. Die Sätze wechseln (`ui/talk/fillers.ts`), werden nicht gespeichert und nicht gesendet. |
| Erster Satz spät | Der erste Schritt läuft auf dem günstigen Gesprächsmodell, dessen Text zurückgehalten wurde, bis feststand, dass es kein Werkzeug will. | Im gesprochenen Gespräch geht dieser Text sofort hinaus. Wollte das kleine Modell danach ein Werkzeug, war das Gesagte die Ansage; das Modell der Rolle macht den Schritt, ohne seine eigene Ansage mitzuschreiben. Getippt bleibt es wie zuvor. |
| Unterbrechung ohne Wirkung | Eine Nachricht in einen laufenden Lauf wartete im Eingang bis zum Ende des Laufs; der Agent schrieb die alte Antwort zu Ende und wusste nicht, dass er unterbrochen wurde. | Eine gesprochene Nachricht erreicht den laufenden Lauf vor seinem nächsten Modellaufruf (`interjection` in `runtime/loop.ts`): Sie kommt in den Verlauf, und für diesen einen Aufruf steht dahinter ein Hinweis der Plattform, dass der Owner ins Wort gefallen ist und welchen Satz er zuletzt gehört hat (`cutOff`). Der Hinweis wird nicht gespeichert. Derselbe Lauf antwortet; es startet kein zweiter. |
| Keine Reaktion auf die Unterbrechung | Nach dem Abbruch war es still bis zur neuen Antwort. | Sobald das Hineingesprochene als Nachricht abgeht, sagt das Office ein Wort („Okay.“, „Verstehe.“). Dass der Agent danach selbst noch einmal reagieren sollte, hat [Stufe 2](#gebaut-eine-reaktion-schneller-am-zug-eigene-stimmen-stufe-2-05122026) zurückgenommen: Man hörte es doppelt. |

Geprüft: Tests für die Füllsätze, die Geduld, die Abbruchstelle und den Fehlerfall (`tests/office-talk.test.ts`), für Sprechmodus, sofortigen ersten Satz und Hineinsprechen in einen Lauf (`tests/flow-spoken-turn.test.ts`, `tests/api-agent-loop.test.ts`). Im Office-Labor mit dem Testdienst ohne GPU: Werkzeug vor dem ersten Wort ergibt „Moment, ich seh mir den Code an.“, 3,55 s Stille ergeben „Moment, ich überlege.“, Hineinsprechen ergibt Abbruch, „Verstehe.“ und eine Nachricht mit dem zuletzt gehörten Satz.

Grenzen dieser Stufe:

- **Nicht mit einem echten Agenten im Gespräch abgenommen.** Ob die Modelle die Sprechregel einhalten (kurz, Ansage vor dem Werkzeug, Reaktion auf die Unterbrechung), zeigt erst das Hören; die Tests prüfen, dass die Regel und der Hinweis beim Modell ankommen.
- **Die Unterbrechung wirkt an der Schrittgrenze.** Ein laufendes Werkzeug oder ein laufender Modellaufruf wird nicht abgebrochen; der Agent liest das Hineingesprochene danach. Die Stimme schweigt sofort, wie zuvor.
- **Füllsätze gibt es auf Deutsch und Englisch.** In den anderen Sprachen sagt das Office nichts Eigenes.
- **Doppelte Ansage möglich.** Sagt das kleine Modell „ich schau nach“ und antwortet das Modell der Rolle dann doch ohne Werkzeug, hört man beides.
- **Der Tonfall ist derselbe.** Die Stimme klingt bei „Okay.“ wie bei jedem Satz. Ausdruck, vorab erzeugte kurze Laute und ein schnelleres Ende der Äußerung sind Stufe 2; Zuhörlaute, während der Owner spricht, und eine Messung der Zeit bis zum ersten Ton sind Stufe 3. Beides ist nicht gebaut.

### Gebaut: Eine Reaktion, schneller am Zug, eigene Stimmen, Stufe 2 (05.12.2026)

Nach dem zweiten Gespräch des Owners: besser, aber er hörte Reaktionen doppelt („aha, okay“, gleich darauf fast dasselbe und dann die Antwort), und die Stimme klang nicht echt genug. Dazu eine Recherche der offenen Modelle und Gesprächs-Frameworks (Stand 05.12.2026, unten).

**Eine Reaktion statt zwei.** Die Ursache lag in Stufe 1 selbst: Nach einer Unterbrechung sagte das Office „Okay.“, der Hinweis der Plattform verlangte vom Agenten zusätzlich eine Reaktion, und 3,5 s später konnte noch „Einen Moment.“ folgen.

- Das Wort nach der Unterbrechung sagt nur noch das Office. Der Hinweis an den Agenten (`interjectionNote`) sagt ihm, dass das schon gesagt ist und er sofort auf das Neue eingeht; die Sprechregel verbietet eine bloße Bestätigung am Anfang und erlaubt die Ansage vor einem Werkzeug nur einmal je Antwort.
- Hält sich das Modell nicht daran, lässt das Office die Wiederholung weg (`withoutEcho` in `ui/talk/fillers.ts`): Nach seinem „Okay.“ wird ein „Ah, okay.“ des Agenten nicht gesprochen, und von „Okay, der Build ist rot.“ nur „Der Build ist rot.“; nach „Einen Moment.“ oder einer Werkzeug-Ansage des Office entfällt ein „Moment, ich schau kurz nach.“ des Agenten. Geprüft wird nur der erste Satz danach, und ein Satz, der mehr sagt, bleibt ganz.
- Nach dem „Okay.“ einer Unterbrechung kommt kein „Einen Moment.“ mehr, erst nach 11 s „Ich bin noch dran.“. Und wird gerade ein Satz geschrieben, sagt das Office nichts hinein.

**Schneller am Zug.** Bisher endete eine Äußerung nach 1,0 s Pause, immer. Jetzt liest der Dienst nach 0,3 s Pause, was gesagt wurde: Ist es ein fertiger Satz (Satzzeichen am Ende, kein hängendes Wort wie „und“, „weil“, „dass“), endet der Zug nach 0,55 s; sonst bleibt es bei 1,1 s, weil der Owner nachdenkt. Der gelesene Text ist zugleich das Ergebnis, die zweite Erkennung entfällt. Gemessen mit dem Testdienst: 563 ms statt 984 ms vom letzten Laut bis zum Zug. Vorbild ist die satzzeichenabhängige Pause in RealtimeVoiceChat; ein Modell dafür (Smart Turn v3.2, BSD-2, 23 Sprachen, 8 MB auf der CPU) ist der nächste Schritt und nicht gebaut.

**Kurze Sätze ohne Wartezeit.** Was das Office selbst sagt („Okay.“, „Einen Moment.“, die Werkzeug-Ansagen), schickt es dem Dienst beim Aufwachen (`prepare`). Der erzeugt den Ton, solange nichts anderes zu sagen ist, und behält ihn je Stimme (bis 48 Zeichen, 256 Einträge, auch jeden kurzen Satz, der einmal gesprochen wurde). Wird einer gebraucht, beginnt er sofort statt nach der Synthese.

**Eigene Stimmen, gleichbleibend von Satz zu Satz.** Bisher bekam die Synthese die Klangfarbe eines Clips, den Haru erzeugt hatte. Jetzt lässt `voice.py::design` das Modell *VoiceDesign* (Qwen3-TTS 1.7B, Apache-2.0) je Sprache vier Stimmen aus einer Beschreibung sprechen: zwei Männer, zwei Frauen, im Gesprächston. Niemandes Stimme. Von drei Versuchen bleibt der, den die Erkennung am genauesten zurückliest (Deutsch: 0,997 bis 1,0).

Der erste Wurf dieser Stufe war ein Fehler und ist am selben Tag zurückgenommen: Die Synthese bekam Clip und Text in den Prompt (ICL), wie es die Autoren für die beste Ähnlichkeit empfehlen. Im Gespräch hörte der Owner „zwei Stimmen“. Gemessen: Dieselbe tiefe Männerstimme (Referenz 112 Hz) sprach „Okay.“ mit 279 Hz und den Satz danach mit 92 Hz; über elf Sätze streute die Tonhöhe um 54 Hz. Mit dem Clip im Prompt setzt das Modell den Clip fort und rät bei jedem Satz neu, wie, bei kurzen Sätzen am wildesten. Eine niedrigere Temperatur half nicht verlässlich (29 bis 41 Hz Streuung).

Seitdem nimmt der Dienst von den neuen Clips wieder nur den Sprecher (`x_vector_only`): 12 Hz Streuung bei der Männerstimme, erster Ton nach 173 statt 229 ms, und jede Sprache behält ihre Aussprache. Am ausgerollten Dienst nachgemessen: 86 bis 133 Hz über dieselben elf Sätze, davor 72 bis 178 Hz. Der Text neben jedem Clip (`.txt`) bleibt liegen, wird aber nicht benutzt.

**Das eigene Echo ist nicht der Owner.** Im selben Gespräch kam beim Chef die Nachricht „und die“ an, und er antwortete ein zweites Mal („Der Satz ist bei mir abgebrochen …“). Niemand hatte das gesagt: Die Erkennung hatte aus dem Lautsprecher „und auf deine“ gehört. Der Wortvergleich (`echo.ts`) hielt zwei Wörter in anderer Reihenfolge für den Owner, obwohl der Agent beide in dieser Antwort gesagt hatte. Jetzt braucht es dafür ein Wort, das der Agent nicht gesagt hat; nur aus dessen eigenen Wörtern müssen es vier sein.

**Eine Antwort wird einmal gesagt.** Der Owner hörte Antworten doppelt. Mitgeschnitten auf `dev`: Der Schritt, der die Antwort schreibt, ruft daneben oft ein Werkzeug auf (die Auswahl, `offer_choices`, zu der die Sprechregel selbst rät). Beim `tool_call` galt der live geschriebene Text als erledigt und wurde vergessen; die gespeicherte Antwort kam erst nach dem Werkzeug, war nicht mehr als dieselbe zu erkennen und wurde ganz noch einmal gesprochen. `answer.ts` merkt sich jetzt, was der Schritt schrieb, dessen Werkzeuge begannen, bis der nächste Schritt anfängt. Der Fehler bestand seit dem ersten Gespräch mit Stimme und traf seit Stufe 1 häufiger, weil der Agent öfter eine Auswahl anbietet.

**Ein Text je Antwort, auch wenn die Auswahl nicht gleich passt.** Der Owner fand den Text danach immer noch „doppelt gemoppelt und nicht sauber“. Mitgeschnitten auf `dev` (05.12.2026): Der Chef schrieb in Schritt 2 seine Antwort und rief daneben `offer_choices` auf; die Plattform lehnte die Auswahl ab (eine Aktion ohne Projekt), dann noch zweimal. Die Runden danach schrieben keinen Text mehr, und gespeichert wurde mit dem vierten Aufruf der Notbehelf „Wie soll es weitergehen?“. Die eigentliche Antwort stand nur als Randtext eines Schritts im Verlauf, das Office sprach nach ihr noch den Notbehelf, und der Agent, der seine Antwort im Gespräch nicht wiederfand, zählte die Auswahl in den nächsten Antworten erneut auf. Vier Sekunden gingen dabei für nichts hin.

Jetzt gilt (`runtime/loop.ts`): Der Text neben einer abgelehnten Auswahl ist die Antwort und bleibt es. Die Runde, die die Auswahl berichtigt, wird nicht mehr live mitgeschrieben, bekommt den Hinweis, nichts noch einmal zu schreiben, und ein Text, den sie trotzdem wiederholt, wird nicht gespeichert. Nach zwei weiteren Runden (`FINAL_RETRIES`) endet der Zug mit der Antwort ohne Auswahl; hat der Agent die Lage gelesen, stehen deren nächste Schritte darunter. Das Office merkt sich, was der letzte schreibende Schritt gesagt hat, über die Runden hinweg (`answer.ts`, `closed`) und sagt eine Antwort nicht noch einmal, die erst Runden später gespeichert wird. Die Sprechregel sagt dem Agenten zusätzlich, eine schon genannte Auswahl nicht wieder aufzuzählen. Und die Ankündigung vor einem Werkzeug gibt es nur noch in einer Fassung: Gesagt hat sie das schnelle Gesprächsmodell, den Schritt macht das Modell der Rolle; dessen eigene, ungehörte Formulierung wurde bisher gespeichert („Ich schau kurz über alle Projekte.“ gesagt, „Ich schau kurz in die Projektlage.“ im Verlauf). Jetzt steht im Verlauf, was gesagt wurde (`thread-runtime.ts`).

Recherche, kurz (Quellen im Verlauf der Sitzung, nicht alle unabhängig bestätigt):

| Frage | Ergebnis |
| --- | --- |
| Besseres offenes Modell für Deutsch? | Kein unabhängiger Hörtest. Kandidaten für einen Vergleich: ZONOS3-Mini (Apache-2.0, 43 Sprachen, Betonung bis zum einzelnen Wort, Herstellerangabe 80 ms auf einer H100) und VoxCPM2 (Apache-2.0, 48 kHz). Nicht nutzbar wegen Lizenz: Voxtral TTS, Higgs Audio, Fish Speech, IndexTTS. Chatterbox wird nicht mehr gepflegt. |
| Günstigere GPU? | Nein: Auf einer T4 ist Qwen3-TTS 1.7B langsamer als Echtzeit; für die L4 gibt es keine Zahlen. Die A10 bleibt. |
| Bessere Erkennung? | Für Deutsch nicht belegt. Ein strömendes Modell brächte nur etwas, wenn der Agent schon auf Teiltexte hin beginnt. |
| Was Frameworks anders machen | erster Teilsatz statt erster Satz an die Synthese (RealtimeVoiceChat), Start des Modells schon auf den Teiltext (LiveKit, Pipecat), Füllsatz als Teil des Verlaufs, damit das Modell daran anschließt (LiveKit) |

Grenzen dieser Stufe:

- **Nicht nach Gehör abgenommen.** Die neuen Stimmen sind gemessen, nicht beurteilt; ob sie echter klingen als die alten, entscheidet das Ohr des Owners. Gefällt eine Stimme nicht, erzeugt `design_voices` sie neu, und ohne den Ordner `voices/speech` spricht der Dienst mit den alten Clips.
- **Die Sprechmelodie kommt vom Modell.** Mehr Ausdruck als jetzt braucht ein anderes Modell (Kandidaten in der Tabelle) oder einen Weg, den Clip im Prompt zu halten, ohne dass die Stimme springt; beides ist nicht gebaut.
- **Die Satzende-Erkennung liest Text, nicht Tonfall.** Ein Satz, der fertig klingt, aber weitergeht („Ich hab eine Frage.“ … „Und zwar …“), endet nach 0,55 s; der Rest ist dann die nächste Nachricht und erreicht den Agenten am nächsten Schritt.
- **Der Agent antwortet nicht schneller.** Die Zeit vom Zug bis zum ersten Satz ist die des Modells; ein Start auf den Teiltext hin ist nicht gebaut.
- **Tonfall je Satz** (freudig, bedauernd) steuert noch niemand; `instruct` im Klon-Modus ist laut Bibliothek möglich, aber ungeprüft.

## 6. Daten, Schlüssel, Verbrauch, Recht

**Katalog** `apps/api/src/voice/config.ts`, gleiche Form wie `models/config.ts`. Jeder Anbieter hat:
- `kind` (welcher Adapter)
- `label`
- `apiKeySecret`
- `keyUrl`
- `trainsOnData`
- `region` (`eu` | `us` | `global`)
- `paid`
- `usdPerMChars` je Modell
- kuratierte Stimmen mit Sprache, Geschlecht und Beschreibung

Er lässt sich wie die Modelle per KV-Schlüssel `voices` ohne Deploy überschreiben.

**Tabelle `agent_voices`** (Migration `0057`):

```sql
CREATE TABLE agent_voices (
  tenant_id TEXT NOT NULL,
  agent_id TEXT NOT NULL,
  provider_id TEXT NOT NULL,
  model TEXT NOT NULL,
  voice_id TEXT NOT NULL,
  language TEXT NOT NULL DEFAULT 'de',
  speed REAL,
  instructions TEXT,
  fallback TEXT,          -- JSON: weitere VoiceRef
  updated_by TEXT,
  updated_at INTEGER NOT NULL,
  PRIMARY KEY (tenant_id, agent_id)
);
```

Dazu gehören:
- ein Eintrag in `data/catalog.ts`;
- `pnpm --filter @ugur/node-host pg:schema`;
- die Routen `GET/PUT /api/agents/:id/voice` (Scope `organization:write`).

Ohne Zeile wählt der `VoiceResolver` selbst:
- Er nimmt den Charakter aus der Rollendatei (`voice: { gender, tone }`) und den ersten verfügbaren Anbieter, der für das Projekt erlaubt ist.
- Daraus wählt er eine Stimme, die im Team noch frei ist.
- Die Wahl ist stabil: Sie hängt am Hash von Mandant und Agent.

**Schlüssel:**
- Für den Owner: `ELEVENLABS_API_KEY` usw. werden zuerst in `tooling/cli/src/secrets-manifest.ts` deklariert und dann als GitHub-Actions-Secret für den Worker gesetzt (ADR 0024).
- Andere Mandanten tragen eigene Schlüssel in `provider_credentials` ein (ADR 0033). Der Test beim Speichern ruft die Stimmenliste des Anbieters ab.

**Datenrichtlinie:**
- Der Resolver bekommt `privateContent` wie der Modell-Router.
- Bei einem strengen Projekt bleiben nur Anbieter mit `trainsOnData: false`.
- Bleibt keiner übrig, sagt der Server `error {code:"policy"}`, und das Office spricht mit der Browser-Stimme. Es erklärt das einmal.

**Verbrauch** (ADR 0053):
- `model_calls` und `usage_daily` bekommen `kind` (`chat` | `speech`) und `characters`.
- Gebucht wird je Äußerung mit Anbieter, Modell, Zeichen, Kosten, Zeit bis zum ersten Ton und Rückfällen.
- *Verbrauch & Limits* zeigt Sprache als eigene Zeile.
- Neue Grenzen: `voice_daily_chars` je Mandant und `voice_reply_chars` je Äußerung.

**Kosten zur Einordnung:** Eine Antwort hat im Mittel etwa 600 sprechbare Zeichen. 100 Antworten am Tag kosten dann:

| Anbieter | Kosten pro Tag |
| --- | --- |
| ElevenLabs Flash | 2,40 $ |
| Deepgram Aura-2 | 1,80 $ |
| Inworld TTS-2 | 1,50 $ |

Die Browser-Stimme kostet 0 $.

**Recht und Ehrlichkeit:**
- Die Oberfläche nennt die Stimmen „KI-Stimme“. Die Kennzeichnungspflicht nach Art. 50 Abs. 2 der KI-Verordnung trifft die Anbieter, die Offenlegung im Gespräch übernehmen wir trotzdem.
- Geklont wird nur die eigene Stimme des Owners. Die Einwilligung wird mit Datum gespeichert.
- EU-Datenhaltung und Zero Retention gibt es bei ElevenLabs nur im Enterprise-Tarif, bei Inworld ab dem Developer-Tarif. Deepgram hat einen EU-Endpunkt. Das steht im Katalog je Anbieter und ist in den Einstellungen sichtbar.

## 7. Reihenfolge

Jeder Schritt endet mit etwas, das der Owner auf dev hört, und hat einen Szenario-Test mit simuliertem Anbieter in `pnpm check`.

| Schritt | Inhalt | Abnahme |
| --- | --- | --- |
| **V1 Durchstich** | Port, Textstrecke mit Tests, `SegmentedSpeech`, Adapter `elevenlabs` (Stream-Input-WS) und `fake` (Tests), Sprachkanal als Durable Object und im Node-Host, `SpeechPlayer` mit Worklet, Schalter im Composer, 200-ms-Flush. Eine feste Stimme für alle. Ohne Schlüssel und für private Projekte spricht `BrowserSpeech`. | Im Chat mit dem Chef auf dev: Der erste Ton kommt nach höchstens 700 ms, Code wird nicht vorgelesen, Esc stoppt sofort. Szenario-Test: Deltas hinein, geordnete PCM-Rahmen heraus, Abbruch verwirft den Rest. |
| **V2 Jede Person ihre Stimme** | `agent_voices`, Resolver mit Charakter aus der Rollendatei, *Einstellungen → Stimmen* mit Probehören, Sprachanbieter in *Modelle und Schlüssel*, Datenrichtlinie, Verbrauch und Limits | Sechs Mitarbeiter klingen verschieden. Ein privates Projekt spricht nicht über einen Anbieter, der auswertet. Eine Äußerung steht im Verbrauch. |
| **V3 Austauschbar beweisen** | Adapter `inworld` und `deepgram` (EU), `FallbackSpeech`, `CachedSpeech`, „Vorlesen“ an jeder Nachricht | Probehören derselben Antwort mit drei Anbietern. Ein abgeschalteter Schlüssel fällt mitten in der Antwort auf den nächsten zurück. Nachhören kostet beim zweiten Mal nichts. |
| **V4 Das Büro spricht** | Umfang „gewählte Person“ und „ganzes Büro“, Warteschlange mit Vorrang, Mundbewegung und Ring an der Figur, Wort-Hervorhebung in der Sprechblase | Zwei Agenten arbeiten, man hört sie nacheinander, und man sieht, wer spricht. |
| **V5 Gesprächsmodus** | Diktat und Stimme zusammen: Ende der Rede sendet nach einer Pause, Sprechen des Owners unterbricht den Agenten (Barge-in), gesprochene Wörter landen im Kontext. Seit 05.12.2026 gebaut (Abschnitt 5): mit der Browser-Stimme und mit eigener Erkennung und Stimme auf Modal, mit Barge-in. | Ein Gespräch mit dem Chef ohne Tastatur |
| **V6 Eigene Stimmen** | Qwen3-TTS (Apache-2.0, Deutsch, Streaming) auf Modal für Inhalte, die das Haus nicht verlassen dürfen (läuft seit 05.12.2026 als Mund des Gesprächsmodus, Abschnitt 5); Stimmdesign aus Beschreibung; eigene Stimme des Owners mit Einwilligung | Ein strenges Projekt spricht ohne fremden Anbieter. |

Später, mit eigener ADR: Abgriff in der Runtime für Telefon oder Telegram, Realtime-Modelle für Sprache zu Sprache.

## 8. Anbieter (Stand 02.12.2026)

Die Angaben stammen von den Anbietern. Wo nichts belegt ist, steht „offen“.

| Anbieter, Modell | Text als Strom | Mehrere Kontexte | Zeitmarken | Preis je 1 Mio. Zeichen | Deutsch | Daten | In Workers |
| --- | --- | --- | --- | --- | --- | --- | --- |
| ElevenLabs `eleven_flash_v2_5` | WS `stream-input` | `multi-stream-input`, 5 je Verbindung | Zeichen | 40 $ | ja (32 Sprachen) | EU und Zero Retention nur Enterprise | roher WebSocket, Schlüssel in der ersten Nachricht |
| ElevenLabs `eleven_v4_turbo` | nur Text-to-Dialogue-WS | 5 | offen | offen | ja (90+) | wie oben | wie oben |
| Inworld `inworld-tts-2` / `-flash` | WS bidirektional | 5 | Wort, Zeichen, Viseme | 25 $ / 15 $ (Growth 12,50 $ / 7 $) | ja, Qualität offen | Zero Retention ab Developer, EU nur Enterprise | roher WebSocket |
| Cartesia `sonic-3.6` | WS `continue` | ja, Zahl offen | Wort, Phonem | 38–65 $ | ja (44 Sprachen) | Zero Retention Enterprise, EU offen | roher WebSocket |
| Deepgram Aura-2 (`aura-2-*-de`) | WS Speak/Flush/Clear | nein | nicht dokumentiert | 30 $ | ja (7 deutsche Stimmen) | EU-Endpunkt | roher WebSocket |
| Google Chirp 3 HD | gRPC bidirektional | nein | offen | 30 $ | ja | EU | nur unär per REST |
| Azure DragonHD(Omni) | WS v2, SDK nur C#/C++/Python | nein | Wortgrenzen | offen | ja | EU-Regionen | nur REST je Satz |
| Amazon Polly Generative | HTTP/2 bidirektional | nein | nein | 30 $ | ja | Frankfurt | Streaming offen |
| Fish Audio `s3-pro` | WS (MessagePack) | offen | offen | 15 $ je Mio. Bytes | offen | offen | roher WebSocket |
| Rime `coda`, `mistv3` | WS | offen | Wort (Coda) | offen | ja | offen | roher WebSocket |
| Workers AI `@cf/deepgram/aura-2-en/-es` | Strom, WS nur aura-1 | nein | nein | 30 $ | **nein** | Zero Retention | Binding |
| Workers AI `inworld/tts-2` u. a. (Partner) | nein, Datei-URL | nein | Wort, Zeichen | 25 $ | ja | Zero Retention | Binding |
| OpenAI `gpt-4o-mini-tts` | HTTP-Strom | nein | nein | Token | ja | offen | **Abschaltung 06.01.2027** |
| Hume Octave | — | — | — | — | — | — | **abgeschaltet 13.11.2026** |
| Browser `speechSynthesis` | Satz für Satz | — | Wortgrenzen unzuverlässig | 0 $ | je nach System | Edge-„Natural“-Stimmen senden Text an Microsoft (offen) | im Browser |

Offene Gewichte für Selbsthosting mit Deutsch und gewerblicher Lizenz:
- Qwen3-TTS 0.6B/1.7B (Apache-2.0, Streaming, Stimmdesign, 3-s-Klon)
- Fun-CosyVoice3 (Apache-2.0)
- Chatterbox Multilingual (MIT)
- Zonos (Apache-2.0)

Nicht gewerblich nutzbar sind Voxtral TTS, F5-TTS, XTTS-v2 und Fish S2 Pro.

Quellen (Auswahl):
- ElevenLabs: [Stream-Input](https://elevenlabs.io/docs/api-reference/text-to-speech/v-1-text-to-speech-voice-id-stream-input), [Multi-Context](https://elevenlabs.io/docs/eleven-api/guides/how-to/websockets/multi-context-web-socket), [Modelle](https://elevenlabs.io/docs/overview/models), [Preise](https://elevenlabs.io/pricing/api), [Datenhaltung](https://elevenlabs.io/docs/overview/administration/data-residency)
- Inworld: [WebSocket](https://docs.inworld.ai/api-reference/ttsAPI/texttospeech/synthesize-speech-websocket.md), [Preise](https://inworld.ai/pricing)
- Cartesia: [Kontexte](https://docs.cartesia.ai/use-the-api/tts-websocket/contexts.md), [Modelle](https://docs.cartesia.ai/build-with-cartesia/tts-models/latest)
- Deepgram: [Streaming-TTS](https://developers.deepgram.com/docs/streaming-text-to-speech), [Stimmen](https://developers.deepgram.com/docs/tts-models), [Textstücke](https://developers.deepgram.com/docs/tts-text-chunking)
- OpenAI: [Abkündigungen](https://developers.openai.com/api/docs/deprecations)
- Hume: [dev.hume.ai/llms.txt](https://dev.hume.ai/llms.txt)
- Workers AI: [Modelle](https://developers.cloudflare.com/ai/models/), [MeloTTS](https://developers.cloudflare.com/workers-ai/models/melotts/), [WebSockets in Workers](https://developers.cloudflare.com/workers/runtime-apis/websockets/), [Durable Objects und WebSockets](https://developers.cloudflare.com/durable-objects/best-practices/websockets/index.md)
- Cloudflare: [Agents Voice](https://developers.cloudflare.com/agents/api-reference/voice/)
- Vercel AI SDK: [streamSpeech](https://github.com/vercel/ai/blob/main/content/docs/07-reference/01-ai-sdk-core/12-stream-speech.mdx)
- LiveKit: [TTS](https://github.com/livekit/agents/blob/main/livekit-agents/livekit/agents/tts/tts.py), [StreamAdapter](https://github.com/livekit/agents/blob/main/livekit-agents/livekit/agents/tts/stream_adapter.py), [FallbackAdapter](https://github.com/livekit/agents/blob/main/livekit-agents/livekit/agents/tts/fallback_adapter.py)
- Pipecat: [TTSService](https://github.com/pipecat-ai/pipecat/blob/main/src/pipecat/services/tts_service.py), [Text](https://docs.pipecat.ai/pipecat/learn/text-to-speech.md)
- Browser: [AudioWorklet-Muster](https://developer.chrome.com/blog/audio-worklet-design-pattern), [Autoplay](https://developer.chrome.com/blog/autoplay), [WebCodecs AudioDecoder](https://caniuse.com/mdn-api_audiodecoder)
- Qwen: [Qwen3-TTS](https://huggingface.co/Qwen/Qwen3-TTS-12Hz-1.7B-CustomVoice)

**Nicht belegt, vor V3 prüfen:**
- Datenpolitik von ElevenLabs, Cartesia und Deepgram außerhalb von Enterprise
- deutsche Klangqualität bei Inworld
- ob `eleven_v4_turbo` über den TTS-WebSocket kommt
- Preise von Azure und Gemini TTS
- Satzgrenzen von `Intl.Segmenter` in Safari und Firefox
- `AudioContext({sampleRate})` in Safari

## 9. Risiken

| Risiko | Gegenmittel |
| --- | --- |
| Ein Anbieter ändert Modell oder Preis oder schaltet ab (zweimal im letzten Monat) | Katalog per KV überschreibbar, Ersatzkette je Stimme, Adapter nur über `fetch` und `WebSocket` |
| Lücken oder Knacken zwischen Sätzen | PCM statt MP3, Worklet-Ringpuffer mit Vorlauf, Kontext je Äußerung beim Anbieter |
| Kosten laufen weg | Sprechen nur mit Zuhörer, Grenzen je Tag und Äußerung, Cache für Nachhören, Zeichen im Ledger |
| Durable-Object-Dauer auf dem Free-Plan | Anbieterverbindung nur während einer Äußerung offen, danach schließen; E1 (Workers Paid) |
| Autoplay-Sperre und iOS | Freischalten beim Einschalten und beim Senden, nach App-Wechsel neu, `audioSession` |
| Zwischentext klingt unfertig | Schalter V-E4; Zwischentexte bekommen eine eigene, kürzere Obergrenze |
