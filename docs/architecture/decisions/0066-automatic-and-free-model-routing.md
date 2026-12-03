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

Ein Anbieter trägt eine Regel `free`: `"all"` (NVIDIA, Gemini, Workers AI) oder ein Suffix (`":free"` bei OpenRouter). Ein Preis von 0 allein heißt nicht kostenlos: Modal rechnet seine GPUs je Sekunde ab und wird nie automatisch gewählt (`autoRoute: false`). Ein kostenpflichtiger Anbieter mit kostenloser Stufe (Groq, Cerebras, Mistral) wird es, wenn der Owner beim Schlüssel „kostenlose Stufe“ ankreuzt (`provider_credentials.free_tier`); dann zählen dessen Modelle für diesen Mandanten 0 $. Die Plattform kann das nicht selbst prüfen, deshalb sagt es der Owner.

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

Geschrieben wird ein Batch je Schritt. Zwei gleichzeitige Läufe können sich den letzten Schritt überschreiben; für eine Schätzung ist das in Ordnung und billiger als eine Sperre. Ein neuer Schlüssel beginnt ohne Vorgeschichte.

### 6. Ausführung

- Auto und Auto-Free versuchen höchstens `maxAttempts` Modelle je Schritt (Vorgabe 6, 1 bis 12). Zwei Fehler eines Anbieters im selben Schritt: der Rest des Anbieters wird übersprungen. Zwei Anbieter lehnen dieselbe Anfrage ab: Die Anfrage ist schuld, der Schritt endet.
- Ein abgelehnter Schlüssel, ein zu kleiner Kontext oder fehlende Werkzeuge beenden die Kette in keinem Modus mehr; es geht zum nächsten Modell.
- Zeitlimit bis zum Beginn der Antwort: 60 s (Auto, Fest), 45 s (Auto-Free); ein begonnener Stream läuft zu Ende. Modal hat keins (Kaltstart).
- Denkaufwand: In Auto und Auto-Free kommt er aus dem Profil der Rolle, wenn der Mitarbeiter keinen gesetzt hat. OpenRouter bekommt ihn in seinem eigenen Feld (`reasoning.effort`).
- Tool-Argumente, die kein JSON sind, zählen als kaputte Antwort.

### 7. Wachsen

Die Wartungsrunde (alle 15 Minuten) lädt die Modellliste jedes Schlüssels, die älter als ein Tag ist, neu (höchstens drei je Runde, `models/verify.ts`). Neue Modelle eines Anbieters stehen damit am nächsten Tag in Auto und Auto-Free, mit der Schätzung aus dem Namen; das Lernen übernimmt ab dem ersten Aufruf. Nicht-Chat-Modelle (Einbettungen, Wächter, Retriever, Bildmodelle) bleiben draußen.

### 8. NVIDIA und Cerebras

- **NVIDIA** (`nvidia`): `https://integrate.api.nvidia.com/v1`, OpenAI-Format, Schlüssel `nvapi-…` von build.nvidia.com. Alle Modelle kostenlos (Regel `all`), die Liste lädt der Schlüssel. NVIDIAs Bedingungen sagen nichts Verbindliches zur Auswertung der Eingaben: gilt als auswertend, also nie für private Projekte. Das Limit von etwa 40 Anfragen pro Minute ist nur aus dem Forum belegt; der Schutzschalter fängt es ab.
- **Cerebras** (`cerebras`): `https://api.cerebras.ai/v1`, kostenpflichtig, kostenlose Stufe per Haken beim Schlüssel.

### 9. Schnittstellen und Oberfläche

- `GET /api/models` nennt zusätzlich je Anbieter `free` und `autoRoute`, je Modell `free` und `quality`, und die Richtlinie (`routing`).
- `GET /api/models/health`: Richtlinie, Gelerntes je Modell, Vorschau der Reihenfolge je Rolle (ohne Zufall).
- `GET|PUT /api/models/routing`, `PUT /api/providers/:id/free-tier`, `POST /api/models/health/reset`; Schreiben braucht `providers:write`.
- *Einstellungen → Modelle* im Office: Block „Modellauswahl“ (Modus, Vorrang, Versuche, letzte Rettung, Ausprobieren), „So wählt die Plattform gerade“, „Gelernt je Modell“; bei Anbietern Abzeichen „kostenlos“ oder „teils kostenlos“ und der Haken „kostenlose Stufe“.

## Abgrenzung

- **Gute Antwort heißt bisher: brauchbar geliefert.** Ob eine Antwort inhaltlich gut war, misst die Plattform noch nicht je Modell. Der nächste Schritt ist, Urteile der QA und das Ende eines Laufs (fertig, Rückgabe, abgebrochen) als Rückmeldung in `model_stats` zu schreiben. Die Rechnung hat dafür schon den Platz (Q aus Schätzung und Gelerntem).
- **Keine parallelen Anfragen** an zwei Modelle („Hedging“): Es verdoppelt den Verbrauch der knappen kostenlosen Limits und verträgt sich nicht mit dem Live-Text.
- **Recherche im Netz und eigenes Wissen** sind nicht Teil des Routings. Das Wissen der Agenten liegt im Wissensmodul (`apps/api/src/knowledge/`); eine Recherche-Fähigkeit ist ein Werkzeug der Agenten, kein Teil der Modellwahl.
- **Der Verteiler aus ADR 0061** (Abo-CLI, Rechner, Cloud) bleibt eigenständig; diese ADR ordnet nur die Cloud-Sprosse.

## Belege

`tests/api-model-routing.test.ts` (SQLite und Postgres): NVIDIA nur mit Schlüssel, Modellliste ohne Wächter und Einbettungen; `:free` kostet 0 $, Modal ist nie kostenlos; Schätzung aus dem Namen; Schutzschalter mit Verdopplung und `Retry-After`; Halbwertszeit; Kontextfenster und Werkzeuge aus Ablehnungen; Beta-Ziehung; Auto-Free ohne bezahlte Modelle und mit letzter Rettung; Auto ordnet nach Qualität und schiebt wartende ans Ende; Verteilung über Anbieter; der Router geht nach einem Limit weiter und beginnt den nächsten Schritt beim Anbieter, der antwortete; ein Anbieter ohne Werkzeuge beendet die Kette nicht; „kostenlose Stufe“ beim Schlüssel; die Wartungsrunde lädt veraltete Modelllisten neu.

## Offen

- Abnahme im Office durch den Owner, mit echtem NVIDIA-Schlüssel auf dev.
- Rückmeldung der QA je Modell (siehe Abgrenzung).
- Ob Auto-Free für Gesprächsantworten schnell genug ist, zeigt erst der Betrieb; die Vorschau auf der Seite und „Gelernt je Modell“ machen es sichtbar.
