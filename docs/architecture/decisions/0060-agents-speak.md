# ADR 0060: Die Agenten sprechen

- Status: proposed (wird accepted, wenn der Owner V-E1 bis V-E4 festlegt)
- Datum: 2026-12-02
- Beteiligte: Projektverantwortlicher
- Ergänzt: [ADR 0033](0033-model-providers-and-tenant-keys.md) (Anbieter und Schlüssel), [ADR 0040](0040-platform-core-and-providers.md) (Ports), [ADR 0045](0045-agent-runtime-independent-of-durable-objects.md) (Node-Host), [ADR 0049](0049-live-transcript-of-agent-runs.md) (Live-Text), [ADR 0050](0050-office-settings-and-data-view.md) (Einstellungen), [ADR 0053](0053-usage-costs-quotas-and-limits.md) (Verbrauch)
- Entwurf im Detail: [Stimme der Agenten](../agent-voice.md), mit Anbietervergleich und Quellen

## Kontext

Der Owner will mit den Agenten reden. Diktieren gibt es schon (`useVoiceInput.ts`, Spracherkennung des Browsers). Es fehlt die andere Richtung: Jeder Mitarbeiter hat eine eigene Stimme. Ist sie eingeschaltet, liest das Office vor, was der Agent schreibt, und zwar schon während der Text hereinströmt.

Stand des Codes auf `dev` am 02.12.2026:

| Bereich | Befund |
| --- | --- |
| Live-Text | Die Schleife streamt Text über `onDelta`. `DeltaBuffer` schickt ihn gesammelt jede Sekunde als `{type:"delta"}` an den Live-Hub, und zwar nur, wenn ein Browser verbunden ist. Die fertige Antwort ist das Ereignis `message`. |
| Zwischentext | Text vor einem Werkzeugaufruf kommt ebenfalls als `delta`. Erst `model_result` oder `tool_call` zeigt, dass er keine Antwort war. |
| Quellen | Cloud-Schleife (`runtime/thread-runtime.ts`), Rechner (`nodes/ask.ts`, `nodes/implement.ts`): alle mit derselben Form. |
| Ausgabe von Ton | Keine. Kein TTS-Anbieter, keine Spalte für eine Stimme, kein Audio im Office. |
| Einstellungen je Browser | `StagePrefs` in localStorage (Sprechblasen, Textgröße). |

Recherche (Stand 02.12.2026, Quellen im Entwurf):
- OpenAIs Sprach-API (`gpt-4o-mini-tts`, `tts-1`) wird am 06.01.2027 abgeschaltet.
- Hume Octave ist seit dem 13.11.2026 abgeschaltet.
- MeloTTS auf Workers AI gilt seit dem 20.11.2026 als veraltet.
- Text während des Streamens hineinschicken (WebSocket) können ElevenLabs, Cartesia, Inworld, Deepgram und Fish. Google und Azure können es nur über gRPC oder Node-SDKs, die in Workers nicht laufen.

Der Anbietermarkt ändert sich also im Monatstakt, und Austauschbarkeit ist Pflicht.

## Entscheidung

1. **Gesprochen wird auf dem Server, abgespielt im Browser.**
   - Schlüssel, Datenrichtlinie, Verbrauch, Limits und Cache bleiben in `apps/api`.
   - Der Browser verbindet sich nie direkt mit einem Anbieter. Die einzige Ausnahme ist die eingebaute Browser-Stimme als kostenloser Rückfall.
2. **Ein Port, viele Adapter.**
   - `SpeechPort` in `apps/api/src/voice/` beschreibt einen Anbieter mit seinen Fähigkeiten:
     - Texteingabe während des Streamens
     - Zeitmarken je Wort oder Zeichen
     - Formate und Sprachen
     - Stiltexte
     - Klangfluss über Segmente
   - Adapter sprechen nur `fetch` und `WebSocket`. Sie laufen damit unverändert im Worker und im Node-Host. Es gibt keine Anbieter-SDKs: Die meisten brauchen `ws` und laufen in Workers nicht.
   - Die Form folgt dem `StreamingSpeechModelV4` des Vercel AI SDK, damit sich später ein AI-SDK-Adapter anstecken lässt. Fähigkeiten und Hüllen folgen LiveKit Agents.
3. **Hüllen statt Sonderfälle.** Was nicht jeder Anbieter kann, ergänzt eine Hülle um den Port:
   - `SegmentedSpeech` macht aus Anbietern ohne Streaming-Eingabe einen Strom, Satz für Satz.
   - `FallbackSpeech` wechselt an einer Satzgrenze zum nächsten Anbieter.
   - `CachedSpeech` speichert ganze Antworten in R2 oder im Dateisystem.
   - `MeteredSpeech` bucht Zeichen und Kosten.
   - Der Kern kennt nur den Port.
4. **Eine Textstrecke für alle Anbieter.** Zwischen Live-Text und Anbieter laufen drei Stufen:
   1. ein streamender Markdown-Filter: Code wird zu einem Satz, Links zu ihrem Text, Tabellen und Emojis fallen weg;
   2. ein Aussprache-Lexikon je Mandant;
   3. ein deutschtauglicher Satzschneider mit kurzem erstem Stück für schnellen Klang.

   `Intl.Segmenter` allein trennt „z. B.“ und „3. Oktober“ falsch.
5. **Der Zuhörer treibt, nicht der Agent.**
   - Gesprochen wird nur, was ein Browser mit eingeschalteter Stimme gerade hört. Kosten entstehen nur, wenn jemand zuhört.
   - Der Browser öffnet einen eigenen Sprachkanal (`/api/voice`, WebSocket mit Ticket) und reicht den Live-Text weiter, den er ohnehin bekommt. Die Runtime der Agenten bleibt unverändert.
   - Die Textquelle ist im Kern eine Schnittstelle. Ein Abgriff direkt in der Runtime, etwa für Telefon oder Telegram, ist damit ein zweiter Eingang, kein Umbau.
6. **Ton als rohes PCM in Binärrahmen.**
   - 16 Bit, 24 kHz, mit einem kurzen Kopf aus Äußerung und Segment.
   - Abgespielt wird über Web Audio mit einem AudioWorklet-Ringpuffer; Media Source Extensions und MP3 werden nicht verwendet, denn iOS und Firefox sind dort unzuverlässig.
   - Anbieter, die nur fertige Dateien liefern, kommen als ganzes Segment und werden mit `decodeAudioData` in denselben Zeitplan gelegt.
7. **Stimme je Mitarbeiter, Hören je Browser.**
   - Die Stimme ist Sache des Mandanten. Neue Tabelle `agent_voices`: Anbieter, Modell, Stimme, Sprache, Tempo, Stiltext.
   - Die Rollendatei gibt nur einen Charakter vor (`voice:` im Front-Matter); daraus wird ohne Einrichtung eine eigene Stimme je Mitarbeiter gewählt.
   - Ob und was vorgelesen wird, ist Sache des Browsers und steht in `StagePrefs`: an oder aus; nur der offene Chat, die gewählte Person oder das ganze Büro; Lautstärke; Tempo; Zwischentexte.
8. **Gleiche Regeln wie bei Modellen.**
   - Schlüssel liegen in `provider_credentials` (ADR 0033), Worker-Secrets gelten nur für den Owner.
   - Text aus privaten Projekten geht nur an Sprachanbieter mit `trainsOnData: false`. Unbekannt zählt als „wertet aus“.
   - Verbrauch geht als `kind = 'speech'` mit Zeichenzahl in den Ledger (ADR 0053).
   - Je Mandant gibt es eine Tagesgrenze in Zeichen, je Antwort eine Obergrenze. Danach folgt „Den Rest findest du im Chat.“
9. **Ehrlich gekennzeichnet.**
   - Das Office nennt die Stimmen „KI-Stimme“.
   - Eine geklonte Stimme ist nur die eigene des Owners, mit gespeicherter Einwilligung. Stimmen anderer realer Personen werden nicht nachgebildet.

## Offene Entscheidungen des Owners

| # | Frage | Empfehlung |
| --- | --- | --- |
| V-E1 | Erster Anbieter | **ElevenLabs Flash v2.5** über den Stream-Input-WebSocket: der am besten dokumentierte Streaming-Weg, Deutsch enthalten, Zeitmarken je Zeichen, 40 $ je Million Zeichen. Die deutsche Klangqualität hat die Recherche nicht verglichen; sie entscheidet das Ohr. Als zweiter Adapter in V3 **Inworld TTS-2**: 25 $, Zero Data Retention ab dem Developer-Tarif, Viseme für Lippenbewegung. Endgültig entscheidet das Probehören beider in V3. |
| V-E2 | Datenpolitik von ElevenLabs | Vor dem Einschalten aus den Bedingungen einstufen. Bis dahin „wertet aus“: Private Projekte sprechen mit der Browser-Stimme, offene mit ElevenLabs. |
| V-E3 | Tagesgrenze | 100 000 Zeichen je Tag, etwa 4 $ bei ElevenLabs; 2 000 Zeichen je Antwort |
| V-E4 | Zwischentexte vorlesen | Ja als Standard. Sie sind kurz („Ich schaue mir die Tests an.“) und klingen wie ein Kollege, der mitdenkt. Aus heißt: Erst die fertige Antwort wird gesprochen, dann eine Sekunde später. |

## Alternativen

- **Der Browser spricht direkt mit dem Anbieter, mit Einmal-Token.**
  - Das gibt es bei ElevenLabs und Cartesia und spart einen Weg.
  - Verworfen: Ein Token gibt eine ganze Sitzung frei, ohne Zeichengrenze. Verbrauch, Datenrichtlinie, Rückfall und Cache gingen verloren, und jeder Anbieter bräuchte Code im Browser.
- **Ton über den Live-Hub verteilen.**
  - Verworfen: Der Hub sendet an alle Browser des Mandanten und schläft (Hibernation). Ton gehört nur zum Zuhörer und hält den Anbieter offen.
- **Sprechen in der Runtime, immer.**
  - Verworfen für den Anfang: Das kostet auch ohne Zuhörer und koppelt jede Textquelle an Ton. Die Runtime bleibt als zweite Quelle möglich (Punkt 5).
- **Vercel AI SDK `experimental_streamSpeech` übernehmen.**
  - Zurückgestellt: Die Funktion ist experimentell, nur ElevenLabs und Deepgram streamen dort, und es wäre eine neue Bibliothek ohne belegten Nutzen. Die Schnittstelle ist angelehnt, damit ein Wechsel ein Adapter bleibt.
- **Cloudflare `agents/voice`.**
  - Nicht übernommen: Es ist Beta, Englisch zuerst und an das Agents SDK und Durable Objects gebunden, und es liefert MP3. Es dient nur als Referenz für Satzschneider und Abbruch.
- **Sprache zu Sprache (Realtime-Modelle).**
  - Nicht Teil dieser Entscheidung: Ein Realtime-Modell ersetzt den Agenten mit seinen Werkzeugen, Freigaben und Protokollen. Ein Gesprächsmodus mit Diktat und Stimme kommt in V5 auf dem bestehenden Weg.

## Folgen

- Ein neuer Ordner `apps/api/src/voice/` mit Kern, Textstrecke und Adaptern. Cloudflare-Code steht nur in `src/cloudflare/voice-object.ts`: ein Durable Object je Sprachverbindung, das den Anbieter-WebSocket hält. Der Node-Host hängt denselben Kern an seinen WebSocket-Server.
- Migration `0057_agent_voices.sql` mit einem Eintrag in `data/catalog.ts`. Das Postgres-Schema wird nachgezogen.
- `DeltaBuffer` flusht für Threads mit Zuhörer alle 200 ms statt jede Sekunde, damit der erste Satz früher klingt.
- Auf dem Free-Plan zählt jede Sprachverbindung als Durable-Object-Dauer. Mit viel Vorlesen wird E1 (Workers Paid) dringender.
- Reihenfolge V1 bis V6 und Abnahmen stehen im [Entwurf](../agent-voice.md#7-reihenfolge).
- Stand 05.12.2026, Stufe 2: Reaktionen kommen nur noch einmal (das Office lässt weg, was der Agent wiederholt), der Zug endet nach einem fertigen Satz nach 0,55 s statt 1,0 s, kurze Sätze liegen als Ton bereit, und der Agent spricht mit eigenen, aus einer Beschreibung entworfenen Stimmen (Qwen3-TTS VoiceDesign). Der Klon mit Clip und Text im Prompt (ICL) wurde am selben Tag zurückgenommen, weil die Stimme von Satz zu Satz sprang; es gilt wieder nur der Sprecher des Clips. [Entwurf](../agent-voice.md#gebaut-eine-reaktion-schneller-am-zug-eigene-stimmen-stufe-2-05122026).
- Stand 05.12.2026, nachts: Im gesprochenen Gespräch weiß der Agent, dass er gehört wird (Sprechregel im Systemprompt), sein erster Satz geht ohne Zurückhalten hinaus, das Office füllt Stille mit kurzen Sätzen, und was der Owner hineinspricht, erreicht den laufenden Lauf am nächsten Schritt samt der Stelle, an der er unterbrochen hat. [Entwurf](../agent-voice.md#gebaut-menschlicher-sprechen-stufe-1-05122026).
- Stand 05.12.2026, am Abend: Der Agent selbst spricht mit menschlicher Stimme und lässt sich ins Wort fallen (Spur B, Standard des Talk-Knopfs). Erkennung (Whisper large-v3-turbo) und Stimme (Qwen3-TTS) laufen als zweiter Dienst auf Modal; der Browser reicht den Live-Text Satz für Satz dorthin, wie in Punkt 1 vorgesehen, aber direkt und mit Ticket statt über `/api/voice`. Der `SpeechPort` mit fremden Anbietern (V1 bis V3) bleibt offen. Statt des 200-ms-Flushs schickt `DeltaBuffer` den ersten Satz jedes Schritts sofort. [Entwurf](../agent-voice.md#gebaut-der-agent-selbst-mit-menschlicher-stimme-05122026).
- Stand 05.12.2026, später am Tag: Der Talk-Knopf spricht jetzt standardmäßig mit menschlicher Stimme (Haru-4B auf Modal, beide Seiten gleichzeitig). Abweichung von Punkt 1: Der Ton läuft vom Browser direkt zum Sprachdienst, mit einem Ticket, das die API signiert; der `SpeechPort` und der Sprachkanal `/api/voice` für Spur B sind davon unberührt und weiter offen. Begründung und Grenzen im [Entwurf](../agent-voice.md#gebaut-gespräch-mit-menschlicher-stimme-05122026).
- Stand 05.12.2026: Der Gesprächsmodus (V5) ist im Office mit der Stimme des Browsers gebaut (`ui/talk/`, Knopf im Eingabefeld), ohne Server, Anbieter und Schlüssel. Er ändert an dieser Entscheidung nichts: Die Stimme vom Server (V1) ersetzt später nur den Teil, der spricht. Einzelheiten und Abweichungen im [Entwurf](../agent-voice.md#5-im-office).
