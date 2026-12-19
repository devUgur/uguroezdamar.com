# ADR 0066: Automatische Modellwahl, Auto-Free und lernendes Routing

- **Status:** angenommen (04.12.2026), gebaut auf `dev`
- **Datum:** 04.12.2026
- **Bezug:** [ADR 0033](0033-model-providers-and-tenant-keys.md) (Anbieter und Schlüssel), [ADR 0043](0043-task-intelligence-and-deterministic-model-routing.md) (Klassen T0–T4), [ADR 0053](0053-usage-costs-quotas-and-limits.md) (Verbrauch), [ADR 0061](0061-one-router-for-subscription-and-api.md) (ein Verteiler für Abo und API)

## Anlass

Der Owner will:

1. NVIDIA nutzen, indem er nur den Schlüssel einträgt, ohne die Basis-URL kennen zu müssen;
2. einen Modus „Auto-Free“, der nur kostenlose Modelle aller Anbieter nimmt, sie der Reihe nach versucht und trotzdem gute Ergebnisse liefert, ohne die Antwortzeit zu ruinieren;
3. Anbieter und Schichten austauschbar halten, und eine Plattform, die mit jedem Aufruf besser wählt und neue Modelle von selbst aufnimmt.

Bisher kannte der Router nur feste Ketten je Rolle (`config.ts`). Er maß nichts, hatte kein Zeitlimit je Versuch, und eine Ablehnung (HTTP 400) eines einzigen Anbieters beendete die ganze Kette. „Kostenlos“ war nur ein Preis von 0 im Katalog; die `:free`-Modelle von OpenRouter wurden mit dem hohen Sicherheitspreis gebucht.

## Entscheidung

### 1. Schichten

| Schicht | Datei | Aufgabe | Rein? |
| --- | --- | --- | --- |
| Katalog | `models/config.ts` | Anbieter, Modelle, Preise, Regel `free` | Daten |
| Fähigkeiten | `models/capabilities.ts` | Qualität, Tempo, Denken, Code aus dem Namen; `isFreeModel` | ja |
| Gesundheit | `models/health.ts` | was je Modell gelernt wurde; Rechnung und Ablage (`model_stats`) | Rechnung ja |
| Richtlinie | `models/policy.ts` | Modus, Vorrang, Versuche je Mandant (`tenant_routing`); Profil je Rolle | Profile ja |
| Strategie | `models/strategy.ts` | ordnet die Kandidaten eines Schritts, nennt den Grund für jeden ausgeschlossenen | ja |
| Ausführung | `models/router.ts` | probiert in der Reihenfolge, wertet Fehler, lernt | – |
| Adapter | `openai-compatible.ts`, `anthropic.ts`, `workers-ai.ts` | sprechen mit dem Anbieter | – |

Ein neuer Anbieter ist ein Eintrag im Katalog; eine neue Strategie ist eine Funktion neben `planRoute`. `ModelPort` bleibt der einzige Weg zu einem Modell, und die Aufrufer (`thread-runtime.ts`, `thread-memory.ts`) ändern sich nicht: Sie nennen weiter einen Alias.

### 2. Drei Modi

- **Fest** (`manual`, Vorgabe): wie bisher. Gespräch, Mitarbeiter, Standard der Rolle, eingebaute Kette. Neu: Ein Modell, das gerade ein Limit abwartet, rückt ans Ende.
- **Auto** (`auto`): Kandidaten sind alle Modelle aller Anbieter mit Schlüssel (kuratierte und vom Schlüssel geladene). Qualität, Tempo, Preis und gelernte Zuverlässigkeit ordnen sie.
- **Auto-Free** (`free`): wie Auto, aber nur kostenlose Modelle. Kostenpflichtige nur, wenn der Owner „als letzte Rettung“ erlaubt, und dann erst nach allen kostenlosen.

In allen Modi gehen das im Gespräch gewählte Modell und das des Mitarbeiters vor (in Auto-Free das des Mitarbeiters nur, wenn es kostenlos ist). Die Datenrichtlinie gilt unverändert: Private Inhalte erreichen nie einen Anbieter, der Eingaben auswerten darf. Workers AI ist kostenlos und wertet nicht aus; es bleibt in Auto-Free auch für private Projekte.

### 3. Was „kostenlos“ ist

Ein Anbieter trägt eine Regel `free`: `"all"` (NVIDIA, Gemini, Workers AI), ein Suffix (`":free"` bei OpenRouter) oder eine Liste einzelner Modelle (`ids`, Z.ai). Ein Preis von 0 allein heißt nicht kostenlos: Modal rechnet seine GPUs je Sekunde ab und wird nie automatisch gewählt (`autoRoute: false`). Ein kostenpflichtiger Anbieter mit kostenloser Stufe (Groq, Cerebras, Mistral) wird es, wenn der Owner beim Schlüssel „kostenlose Stufe“ ankreuzt (`provider_credentials.free_tier`); dann zählen dessen Modelle für diesen Mandanten 0 $. Die Plattform kann das nicht selbst prüfen, deshalb sagt es der Owner.

### 4. Die Rechnung

Jede Rolle hat ein Profil (`ALIAS_PROFILES`): Gewichte für Qualität, Tempo und Preis mit Summe 1, eine Mindestqualität und den Denkaufwand. Der Vorrang des Mandanten (ausgewogen, Qualität, Tempo, Preis) verschiebt die Gewichte um 0,2 und normiert neu. Die Klasse eines Tickets (T0–T4) senkt oder hebt die Mindestqualität.

Für jedes Modell *m* eines Schritts:

```
score(m) = p(m) · u(m) / (1 + λ · t(m))
u(m)     = w_q · Q(m) + w_s · S(m) + w_c · C(m)     (halbiert, wenn Q unter der Mindestqualität liegt)
```

- **p** – Wahrscheinlichkeit einer brauchbaren Antwort: eine Ziehung aus der Beta-Verteilung Beta(2 + gut, 1 + Fehler) (Thompson-Sampling), oder ihr Mittelwert, wenn „Neue Modelle ausprobieren“ aus ist. Der Prior ist bewusst optimistisch: Ein neues Modell wird ausprobiert.
- **Q** – Qualität: Schätzung aus Familie oder Größe im Namen (`capabilities.ts`), oder die Angabe im Katalog; abzüglich des Anteils kaputter Antworten. Code-Modelle bekommen beim Entwickler, Denk-Modelle bei hohem Denkaufwand einen kleinen Bonus.
- **S** – Tempo: erst die Schätzung, mit jeder gemessenen Antwort mehr die gemessene Zeit (10 s ergeben 0,5).
- **C** – Preis: 1 / (1 + Kosten eines typischen Schritts / 0,01 $). Kostenlos ergibt 1.
- **t, λ** – erwartete Dauer eines Versuchs in Einheiten von 10 s; λ ist das Tempo-Gewicht der Rolle.

Die Form ist die klassische Regel für das Durchsuchen von Alternativen nacheinander: Wer die erwarteten Kosten bis zum ersten Erfolg klein halten will, sortiert nach Kosten durch Erfolgswahrscheinlichkeit. Der Wert *u* im Zähler verhindert, dass ein schnelles, schwaches Modell gewinnt.

Danach verteilt die Strategie die ersten Plätze über die Anbieter (höchstens zwei je Anbieter vorne): Ein erschöpftes Konto, etwa NVIDIAs Limit von rund 40 Anfragen pro Minute, verbraucht nicht alle Versuche.

### 5. Lernen

Jeder Versuch wird ein Ergebnis (`AttemptKind`): gut, kaputte Antwort, Limit, Ausfall, Zeitüberschreitung, Schlüssel abgelehnt, Modell unbekannt, Kontext zu klein, keine Werkzeuge, sonstige Ablehnung. `observe()` faltet es in die Zeile des Modells:

- Zähler zerfallen mit einer Halbwertszeit von drei Tagen; die Schätzung folgt einem Anbieter, der besser oder schlechter wird.
- Antwortzeit und erste Zeichen als exponentiell gewichtetes Mittel (Gewicht 0,3).
- Limit, Ausfall, Zeitüberschreitung öffnen einen Schutzschalter: Pause von 30 s (Limit), 20 s (Ausfall) oder 60 s (Zeit), verdoppelt mit jedem Fehler in Folge, höchstens 30 Minuten, oder so lange wie `Retry-After` sagt (höchstens 6 Stunden). Ein Modell unbekannt: 24 Stunden. Abgelehnter Schlüssel: der ganze Anbieter eine Stunde.
- „Kontext zu klein“ lernt das Fenster (kleinster abgelehnter Prompt), „keine Werkzeuge“ merkt es sich; beides zählt nicht als Ausfall.

Geschrieben wird ein Batch je Schritt. Zwei gleichzeitige Läufe können sich den letzten Schritt überschreiben; für eine Schätzung ist das in Ordnung und billiger als eine Sperre. Ein neuer Schlüssel beginnt ohne Vorgeschichte der Zuverlässigkeit; die Urteile der QA (Abschnitt 10) bleiben, denn sie gelten dem Modell, nicht dem Schlüssel.

### 6. Ausführung

- Auto und Auto-Free versuchen höchstens `maxAttempts` Modelle je Schritt (Vorgabe 6, 1 bis 12). Zwei Fehler eines Anbieters im selben Schritt: der Rest des Anbieters wird übersprungen. Zwei Anbieter lehnen dieselbe Anfrage ab: Die Anfrage ist schuld, der Schritt endet.
- Erst jeder Anbieter, dann ein zweiter Durchgang (07.12.2026): Nach zwei Limits, Ausfällen oder Zeitüberschreitungen eines Anbieters im selben Schritt warten seine übrigen Modelle, bis jeder andere Anbieter dran war. Das gilt auch für Gemini, dessen Limits je Modell zählen und den Anbieter deshalb nie ganz ausschließen; vorher gingen 7 von 12 Versuchen an Gemini, und 8 Modelle anderer Anbieter kamen nicht dran. Ein zurückgezogenes Modell (404, 410) kostet keinen Durchgang.
- Jeder gescheiterte Modellversuch wird gemeldet (`RouteOptions.onAttempt`): Er ist ein Ereignis `model_attempt` mit Modell und Art des Fehlers, im Office die Zeile „sucht ein freies Modell · kimi-k3.1-pro überlastet, nächstes …“, und ein Lebenszeichen des Laufs. Ein Schritt, der minutenlang Modelle durchgeht, sieht so nicht mehr aus wie ein toter Lauf.
- Ein kaputter Werkzeugaufruf im Verlauf vergiftet das Gespräch nicht mehr (07.12.2026): Der Stream-Leser trennt parallele Aufrufe auch dann nach ihrer `id`, wenn der Anbieter allen denselben Index gibt (Gemini). Was hinausgeht, hat immer gültige JSON-Argumente (`models/tool-arguments.ts`: das erste vollständige Objekt, sonst `{}`); gespeichert bleibt, was kam. Ein 400, das eine Nachricht des Verlaufs beanstandet (`messages[24]…`, „invalid argument“), gilt als Fehler der Anfrage, nicht als „kann keine Werkzeuge“.
- Tageskontingente warten bis zum Zurücksetzen, nicht Minuten (`dailyQuota` in `models/health.ts`): OpenRouters `free-models-per-day` sperrt alle `:free`-Modelle des Kontos bis 00:00 UTC, im laufenden Schritt und über die Zeile `:free` des Anbieters auch in den folgenden. Bei Gemini sagt die `quotaId` (`…PerDay…`), ob die Tagesgrenze je Modell (`PerModel`) oder für die freie Stufe gilt; sie wartet bis 08:00 UTC (Mitternacht Pazifikzeit). Googles `retryDelay` im Text gilt wie ein Retry-After.
- Ein leeres Konto ist weder ein Limit noch eine abgelehnte Anfrage (`billing` in `models/health.ts`, 08.12.2026): 402 oder „Insufficient Balance“/„insufficient_quota“/„exceed your available credits“ stellt die kostenpflichtigen Modelle des Anbieters zurück, im Schritt und über die Zeile `:paid` 30 Minuten lang auch in den folgenden; seine freien Modelle bleiben im Rennen. Vorher zählten DeepSeek und OpenRouter mit 402 als zwei Ablehnungen derselben Anfrage, und der Schritt endete nach drei Versuchen, ohne einen anderen Anbieter zu fragen. Bleibt am Ende nur ein leeres Konto, scheitert der Schritt mit dessen Meldung; sonst zählen nur die übrigen Fehler für „Modelle belegt“.
- Ein abgelehnter Schlüssel, ein zu kleiner Kontext oder fehlende Werkzeuge beenden die Kette in keinem Modus mehr; es geht zum nächsten Modell.
- Zeitlimit bis zum Beginn der Antwort: 60 s (Auto, Fest), 45 s (Auto-Free); ein begonnener Stream läuft zu Ende. Modal hat keins (Kaltstart).
- Denkaufwand: In Auto und Auto-Free kommt er aus dem Profil der Rolle, wenn der Mitarbeiter keinen gesetzt hat. OpenRouter bekommt ihn in seinem eigenen Feld (`reasoning.effort`).
- Tool-Argumente, die kein JSON sind, zählen als kaputte Antwort.

### 7. Wachsen

Die Wartungsrunde (alle 15 Minuten) lädt die Modellliste jedes Schlüssels, die älter als ein Tag ist, neu (höchstens drei je Runde, `models/verify.ts`). Neue Modelle eines Anbieters stehen damit am nächsten Tag in Auto und Auto-Free, mit der Schätzung aus dem Namen; das Lernen übernimmt ab dem ersten Aufruf. Nicht-Chat-Modelle (Einbettungen, Wächter, Retriever, Bildmodelle) bleiben draußen.

### 8. NVIDIA, Cerebras und Z.ai

- **NVIDIA** (`nvidia`): `https://integrate.api.nvidia.com/v1`, OpenAI-Format, Schlüssel `nvapi-…` von build.nvidia.com. Alle Modelle kostenlos (Regel `all`), die Liste lädt der Schlüssel. NVIDIAs Bedingungen sagen nichts Verbindliches zur Auswertung der Eingaben: gilt als auswertend, also nie für private Projekte. Das Limit von etwa 40 Anfragen pro Minute ist nur aus dem Forum belegt; der Schutzschalter fängt es ab.
- **Cerebras** (`cerebras`): `https://api.cerebras.ai/v1`, kostenpflichtig, kostenlose Stufe per Haken beim Schlüssel.
- **Z.ai** (`zai`, 08.12.2026): `https://api.z.ai/api/paas/v4`, die normale API, nicht der Coding Plan (der gilt nur in Z.ais eigenen Werkzeugen und läuft als Coder auf einem Rechner). Kostenlos sind `glm-4.7-flash`, `glm-4.5-flash` und `glm-4.6v-flash`, der Rest kostet nach Z.ais Preisliste; die API hat kein `GET /models`, der Katalog steht in `models/config.ts`. Z.ai kennt bei `tool_choice` nur `auto`: Ein Schritt, der in Worten antworten muss, geht ohne Werkzeuge hinaus (`autoToolChoiceOnly`). Ein leeres Konto meldet Z.ai als 429 mit Code 1113 und zählt als `billing`. Wie bei den anderen chinesischen Anbietern gilt Z.ai als auswertend (`trainsOnData`), private Projekte gehen nicht hin.

### 9. Schnittstellen und Oberfläche

- `GET /api/models` nennt zusätzlich je Anbieter `free` und `autoRoute`, je Modell `free` und `quality`, und die Richtlinie (`routing`).
- `GET /api/models/health`: Richtlinie, Gelerntes je Modell, Vorschau der Reihenfolge je Rolle (ohne Zufall).
- `GET|PUT /api/models/routing`, `PUT /api/providers/:id/free-tier`, `POST /api/models/health/reset`; Schreiben braucht `providers:write`.
- *Einstellungen → Modelle* im Office: Block „Modellauswahl“ (Modus, Vorrang, Versuche, letzte Rettung, Ausprobieren), „So wählt die Plattform gerade“, „Gelernt je Modell“; bei Anbietern Abzeichen „kostenlos“ oder „teils kostenlos“ und der Haken „kostenlose Stufe“.

### 10. Nachtrag (04.12.2026): Urteile der QA je Modell

Zuverlässigkeit (*p*) sagt, ob ein Modell brauchbar antwortet; ob seine Arbeit taugt, sagt erst die QA. Die Wartungsrunde schreibt deshalb jedes entschiedene Urteil über eine Umsetzung den Modellen gut, die sie geschrieben haben (`models/feedback.ts`, Migration 0074):

- **Welcher Schritt:** ein `implement`-Schritt eines Lieferlaufs, der fehlschlug oder nach dem die erste QA entschied. Das Ergebnis kommt aus derselben Regel wie in der Auswertung (`outcomeOf` in `evaluation/scorecard.ts`): angenommen, zur Nacharbeit zurück, an den Owner übergeben, gescheitert. Noch offene Schritte warten; ältere als 28 Tage zählen nicht mehr.
- **Wessen Arbeit:** die Modellaufrufe im Gesprächsfaden des Schritts während seiner Laufzeit, aufgeteilt nach ausgegebenen Tokens. Ein Schritt, der von einem Modell auf ein anderes auswich, zählt für beide nach ihrem Anteil. Ein Schritt ohne Cloud-Aufruf (die CLI eines Rechners) bekommt eine Markierung und zählt für kein Modell.
- **Gewichte:** angenommen 1 gut; Nacharbeit 1 schlecht; an den Owner 0,25 schlecht; gescheitert 0,5 schlecht (ein Fehlschlag kann auch an der Umgebung liegen). Die Zähler zerfallen mit 14 Tagen Halbwertszeit.
- **Rechnung:** *Q* ist der Mittelwert einer Beta-Verteilung um die Schätzung aus dem Namen, `Q = (k · q₀ + gut) / (k + gut + schlecht)` mit k = 4. Ohne Urteile bleibt es die Schätzung; nach vielen Urteilen ist es der Anteil angenommener Arbeit. Vier Urteile wiegen so viel wie die Schätzung.
- **Einmal je Schritt:** `model_feedback` hält eine Zeile je Schritt und Modell; sie entsteht vor der Änderung an `model_stats`. Die Urteilsspalten schreibt nur die Wartungsrunde, die Zuverlässigkeit nur der Router: Keiner überschreibt die Spalten des anderen.
- **Oberfläche:** „Gelernt je Modell“ zeigt die Spalte „Qualität“ mit angenommenen und zurückgegebenen Anteilen; die Schätzung aus dem Namen steht im Tooltip.

### 11. Nachtrag (05.12.2026): Mindestqualität für Arbeit mit Werkzeugen

**Anlass.** Auf dev hatte der Entwurfsschritt eines Vorhabens (UGR-11) keinen Schlüssel für Claude, Gemini lief in die Zeitgrenze, und die Kette fiel auf Llama 3.3 70B (Workers AI) zurück. Das Modell rief 24-mal dasselbe `memory_update` auf, bis die Schrittgrenze griff; sechs Runden endeten so. Die Mindestqualität halbierte nur den Wert, ein schwaches Modell blieb als letzter Platz.

**Entscheidung.** Für Arbeit an einer Aufgabe (ein Schritt eines Ablaufs, ein Ticket) mit Werkzeugen ist die Mindestqualität der Rolle eine Grenze, kein Abschlag (`RouteNeed.floor`, `strategy.ts`):

- Ein Modell, dessen gelernte Qualität darunter liegt, wird nicht versucht; der Plan nennt es mit „unter der Mindestqualität der Rolle“. Eine Wahl im Gespräch oder beim Mitarbeiter (`pinned`, `preferred`) gilt weiter.
- Im manuellen Modus treten nach der Kette der Rolle höchstens drei Modelle des Katalogs ein, die einen Schlüssel haben und die Grenze erreichen, die stärksten zuerst (`ModelRouter.rescue`).
- Bleibt kein Modell, das versucht werden darf, endet der Aufruf mit `NO_CAPABLE_MODEL` („Kein geeignetes Modell erreichbar“). Die Ablauf-Engine gibt einen solchen Schritt sofort an den Owner, mit der Bitte um einen Schlüssel oder den Rechner, statt ihn zu wiederholen.
- Gespräche behalten das Auffüllen am Ende: Dort wartet jemand auf eine Antwort, und eine schwache ist besser als keine.

Die Klasse des Tickets verschiebt die Grenze wie bisher: Ein T0-Ticket darf ein kleines Modell nehmen, ein T4-Ticket nicht.

### 12. Nachtrag (13.12.2026): Einfache Schritte fragen zuerst kostenlose Modelle

Unabhängig vom eingestellten Modus läuft ein einfacher Schritt wie in Auto-Free mit letzter Rettung: ein Ticket der Klasse T0 oder T1 und ein Nebenaufruf der Rolle `worker-cheap` ohne Ticket (Absicht lesen, Verlauf zusammenfassen). Der Router ordnet dafür erst die kostenlosen, dann die bezahlten Modelle (`freeFirst` in `apps/api/src/models/router.ts`).

- **Höchstens drei kostenlose Versuche je Schritt.** Danach antwortet ein bezahltes Modell, sofern eines da ist. Eine schlechte Stunde der kostenlosen Kontingente kostet so Sekunden und nicht den Schritt.
- **Die Wahl des Owners gilt.** Ein für das Gespräch, den Mitarbeiter oder die Rolle gewähltes Modell wird gefragt wie gewählt. Steht das Konto ohnehin auf Auto-Free, gilt dessen eigene Einstellung zur letzten Rettung.
- **Nicht erfasst:** Gesprächsantworten (`talk`) und die Klassen ab T2. Dort entscheidet weiter der eingestellte Modus; im Modus Automatisch zählt der Preis bereits in der Rechnung mit.

### 13. Nachtrag (13.12.2026): Die Modellliste bringt Fenster, Werkzeuge und Preis mit

Beim Laden der Modellliste eines Schlüssels (`models/discover.ts`, `discoverCatalog`) liest die Plattform mit, was der Anbieter je Modell angibt: Kontextfenster, ob das Modell Werkzeuge aufruft, und den Preis je Million Tokens. Heute liefert das OpenRouter; andere Anbieter lassen die Felder weg, dort bleibt es bei der Schätzung aus dem Namen. Gespeichert wird es am Schlüssel (`provider_credentials.model_facts`, Migration `0093`), der Router übernimmt es für entdeckte Modelle in den Katalog.

- **Werkzeuge:** Ein Modell ohne Werkzeuge steht in einem Schritt mit Werkzeugen von Anfang an hinten, statt erst nach einer Ablehnung.
- **Preis:** Ein entdecktes bezahltes Modell wird mit seinem Listenpreis gerechnet und gebucht, nicht mit der Sicherheitsschätzung von 5 $ und 25 $ je Million.
- **Kuratierte Einträge** in `models/config.ts` gehen vor; die Liste des Anbieters überschreibt sie nicht.

## Abgrenzung

- **Gemessen wird die Umsetzung, nicht jede Antwort.** Gesprächsantworten, Pläne und Prüfungen der QA selbst bekommen kein Urteil; ihre Modelle lernen nur Zuverlässigkeit und Tempo.
- **Keine parallelen Anfragen** an zwei Modelle („Hedging“): Es verdoppelt den Verbrauch der knappen kostenlosen Limits und verträgt sich nicht mit dem Live-Text.
- **Recherche im Netz und eigenes Wissen** sind nicht Teil des Routings. Das Wissen der Agenten liegt im Wissensmodul (`apps/api/src/knowledge/`); eine Recherche-Fähigkeit ist ein Werkzeug der Agenten, kein Teil der Modellwahl.
- **Der Verteiler aus ADR 0061** (Abo-CLI, Rechner, Cloud) bleibt eigenständig; diese ADR ordnet nur die Cloud-Sprosse.

## Belege

`tests/api-model-routing.test.ts` (SQLite und Postgres): NVIDIA nur mit Schlüssel, Modellliste ohne Wächter und Einbettungen; `:free` kostet 0 $, Modal ist nie kostenlos; Schätzung aus dem Namen; Schutzschalter mit Verdopplung und `Retry-After`; Halbwertszeit; Kontextfenster und Werkzeuge aus Ablehnungen; Beta-Ziehung; Auto-Free ohne bezahlte Modelle und mit letzter Rettung; Auto ordnet nach Qualität und schiebt wartende ans Ende; Verteilung über Anbieter; der Router geht nach einem Limit weiter und beginnt den nächsten Schritt beim Anbieter, der antwortete; ein Anbieter ohne Werkzeuge beendet die Kette nicht; „kostenlose Stufe“ beim Schlüssel; die Wartungsrunde lädt veraltete Modelllisten neu; ein T1-Ticket und ein Nebenaufruf kosten im manuellen Modus 0 $, nach drei ausgefallenen kostenlosen Modellen antwortet ein bezahltes, die Wahl des Owners und T3 bleiben unberührt. `tests/api-model-feedback.test.ts` (SQLite und Postgres): Rechnung und Zerfall der Urteile, Anteile nach Tokens, ein angenommenes Modell steht vor einem zurückgegebenen; die Wartungsrunde schreibt jeden entschiedenen Schritt einmal gut, lässt offene warten, markiert Schritte ohne Cloud-Aufruf; ein neuer Schlüssel behält die Urteile.

## Offen

- Abnahme im Office durch den Owner, mit echtem NVIDIA-Schlüssel auf dev.
- Ob Auto-Free für Gesprächsantworten schnell genug ist, zeigt erst der Betrieb; die Vorschau auf der Seite und „Gelernt je Modell“ machen es sichtbar.
