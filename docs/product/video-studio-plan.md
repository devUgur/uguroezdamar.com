# Video-Plan: Video Studio an der Plattform

- **Stand:** 06.12.2026, geprüft gegen den Code auf `dev` (`6fa6810`) und gegen das Repository des Video Studios (README, Verträge und Architektur-Doku vom 14.11.2026, offene Pull Requests am 06.12.2026)
- **Zweck:** Festlegen, wie die Videoproduktion an die Plattform kommt, ohne dass etwas doppelt entsteht: was im Video Studio bleibt, was die Plattform übernimmt, was das Office zeigt, in welcher Reihenfolge es gebaut wird
- **Besitzer:** Owner (Ugur)
- **Vorrang:** Teilplan des [Masterplans Agentenplattform](platform-masterplan.md), dort **Phase 5**. Bei Widerspruch gilt der Masterplan. Vorschlag, bis Ugur die Entscheidungen aus Abschnitt 6 getroffen hat; bis dahin ändert dieser Plan keinen Code.
- **Namen:** Die Schritte heißen M1 bis M9 (Medien). V1 bis V4 gehören zur [Stimme](../architecture/agent-voice.md), `VS-…` sind Tickets des Projekts `video-studio`.
- **Anlass:** Die Nachprüfung vom 06.12.2026 ([Strukturplan](structure-plan.md), Abschnitt 2.6): Phase 5 war eine halbe Seite, und die Brücke zwischen Plattform und Video Studio war nirgends entworfen.

## 1. Kurz

Das Video Studio gibt es schon, als eigenes Repository und als lokale Anwendung mit eigener Auftragsverarbeitung. Die Plattform kennt davon nur den Code: Das Team arbeitet an seinem Repository, von der Produktion selbst sieht das Office nichts.

**Vorschlag:** Die Plattform baut die Videopipeline nicht nach. Das Video Studio bleibt die Werkstatt, in der Videos entstehen und bearbeitet werden. Die Plattform bekommt es als **Verbindung** (wie ViralSync im Strukturplan, Abschnitt 3.6): Sie sieht seine Aufträge, löst welche aus, bewacht Geld und Freigaben und zeigt Ergebnis und Vorschau im Office. Der Weg dorthin führt über den Rechner, auf dem das Video Studio läuft; kein Port wird geöffnet.

Damit gibt es jede Sache genau einmal: bearbeitet wird im Video Studio, gesteuert und freigegeben im Office.

## 2. Befunde

### 2.1 Was das Video Studio heute ist

Gelesen im Repository `video-studio` (privat, Stand der README 14.11.2026, Version 0.1.0).

| Thema | Befund |
| --- | --- |
| Zweck | Aus gesprochenem deutschen Text, KI-Standbildern, animierten Beschriftungen und Remotion-Kompositionen entsteht ein vertikales Video. Es schneidet kein vorhandenes Videomaterial |
| Aufbau | React/Vite-Oberfläche → FastAPI → SQLite und eine Mediathek aus Dateien; ein lokaler Worker; Sprache und Bilder auf Modal; Rendering mit Remotion in einem eigenen lokalen Node-Prozess |
| Erreichbar | nur auf `127.0.0.1` (API 8000, Oberfläche 5173), ohne Anmeldung, ohne Chat; alle Daten im Ordner `workspace/` |
| Aufträge | vier Arten: `voice_design`, `voice_synthesis`, `image_generate`, `render`. Zustände mit Lease und Herzschlag, darunter `waiting_for_approval` und `unknown_remote` (nach einem Absturz wird nie blind ein zweiter bezahlter Auftrag gestartet) |
| Geld | Jeder bezahlte Auftrag wartet auf eine Freigabe mit Obergrenze (`POST /api/v1/jobs/{id}/approval`); Schätzung, Freigabe und Verbrauch stehen unveränderlich im Kostenjournal (`GET /api/v1/usage`) |
| Prüfungen vor dem Rendern | Ein Render-Auftrag verlangt sieben Bestätigungen: Rechte, Stimme, Untertitel, Fakten, Bilder, Exporteinstellungen und die geprüfte Fassung des Timings. Ohne sie gibt es nur eine technische Vorschau |
| Verträge | JSON-Schemas für Auftrag, Kostenereignis, Render-Anfrage, Videospezifikation, Erzählung, Storyboard und Stimmprofil |
| Stand | MVP in Arbeit: Import, Projekt- und Szenenbearbeitung und der lokale Render laufen; ein einzelnes bezahltes Bild wurde auf Modal geprüft; sieben Pull Requests sind offen |

### 2.2 Was die Plattform davon kennt

| Thema | Befund | Beleg |
| --- | --- | --- |
| Projekt | `video-studio` ist ein Projekt in der Betriebsart „Begleitet“. Sein Ziel (`PRODUCT.md`) liegt als Pull Request vor | `pnpm ugur autopilot status --stage dev`, Pull Request 12 im Repository |
| Apps und Umgebungen | keine: Das Repository hat kein Manifest (`.github/platform.json`), und eine lokale Anwendung hat keine Adresse | Verzeichnis `.github` des Repositories |
| Rollen und Abläufe | nur Software: acht Rollen, fünf Abläufe. Kein Fachgebiet, keine Rolle und kein Ablauf für Medien | `apps/api/definitions/agents`, `definitions/flows` |
| Aufträge an einen Rechner | zwei Arten: umsetzen und fragen | `nodes/port.ts` (`NODE_JOB_KINDS`) |
| Dateien | Der Dateispeicher (R2, Bindung `FILES`) nimmt Binärdaten an, gibt aber nur Text zurück; er dient heute nur Skill-Bündeln | `platform/ports.ts` (`BlobPort`), `wrangler.jsonc` |
| Ergebnisse | Es gibt keine Tabelle für Ergebnisse. Eine Lieferung endet fest im Squash-Merge eines Pull Requests | `workflow/complete.ts`, Masterplan 3.2 |
| Rendering | keins. Auf Modal liegen bei der Plattform nur eigene Sprachmodelle und die Stimme | `apps/api/modal/` |
| Geld | Budgets je Tag und Ticket für Modellkosten; keine Freigabe für einen einzelnen bezahlten Auftrag | `work/limits.ts`, `policy/catalog.ts` |

### 2.3 Zwei Dinge, die „Video“ heißen

- **Im Auftrag vom Anfang** (`docs/prompt.md`) steht: Videos von YouTube laden und automatisch zu Shorts schneiden.
- **Im Masterplan, Phase 5**, steht ein Ablauf `youtube-shorts-production`, der vorhandenes Material schneidet, mit sechs festen Regeln. Regel 1 und 2: nur eigene Aufnahmen oder Material mit belegten Rechten; keine fremden Videos laden und kaum verändert wieder veröffentlichen (ADR 0070, entschieden am 06.12.2026).
- **Das Video Studio** macht etwas Drittes: Es erzeugt Videos aus Text, Stimme und Bildern.

Das sind zwei Abläufe mit verschiedenen Werkzeugen. Der erzeugende hat eine Anwendung, der schneidende hat noch keine Zeile Code. Welcher zuerst kommt, ist Entscheidung MD1.

## 3. Zielbild

### 3.1 Wer was tut

| Ort | Aufgabe | Nicht seine Aufgabe |
| --- | --- | --- |
| **Video Studio** | Werkstatt: Projekt, Videospezifikation, Erzählung, Storyboard, Mediathek, Aufträge, Rendering, Kostenjournal; die Oberfläche zum Bearbeiten | Agenten, Tickets, Freigaberegeln, Team |
| **Plattform** | Team und Ablauf des Fachgebiets `video`, Auslösen von Aufträgen, Geld-Tor, Prüfungen, Wartegründe, Verbrauch, Veröffentlichen | eine zweite Auftragsverarbeitung, ein zweiter Editor, eigenes Rendering |
| **Office** | sehen, was produziert wird, von wem und was es kostet; Vorschau; freigeben | Szenen bearbeiten |
| **Rechner** | die Brücke: Er läuft neben dem Video Studio, liest dessen Aufträge und führt Aufträge der Plattform gegen dessen lokale API aus | – |

Das Video Studio ist damit zweierlei, wie ViralSync: ein **Projekt** der Plattform (sein Code) und ein **Plugin** (seine Auftrags-API als Dienst).

### 3.2 Die Brücke über den Rechner

Die Agenten-API läuft auf Cloudflare und erreicht `127.0.0.1` nicht. Der Rechner des Owners ist aber schon von sich aus mit der Plattform verbunden und nimmt Aufträge an (ADR 0042). Er wird die Brücke:

1. **Spiegel.** Der Rechner liest in kurzem Abstand Zustand, Aufträge und Kostenjournal des Video Studios und meldet Änderungen. Die Plattform führt sie als gespiegelte Produktionsaufträge, so wie sie Deployments aus GitHub spiegelt. Das gilt auch für Aufträge, die Ugur selbst in der Oberfläche des Video Studios startet.
2. **Auslösen.** Eine neue Auftragsart am Rechner ruft die lokale API: Projekt anlegen, Spezifikation, Erzählung oder Storyboard schreiben, Auftrag einstellen. Der Idempotenz-Schlüssel kommt aus dem Schritt der Plattform, damit eine Wiederholung nie einen zweiten bezahlten Auftrag startet.
3. **Ergebnis.** Die Originale bleiben in der Mediathek des Video Studios. Die Plattform bekommt die Beschreibung (Art, Dauer, Format, Prüfsumme, Herkunft, Kosten) und eine kleine Vorschau, damit das Office das Ergebnis auch zeigt, wenn der Rechner aus ist (Entscheidung MD3).

Ist der Rechner aus oder das Video Studio nicht gestartet, steht das als Wartegrund am Projekt und an der Figur („Video Studio nicht erreichbar“). Dieser Grund fehlt heute (Strukturplan 2.6).

### 3.3 Fähigkeiten und Tore

| Fähigkeit | Auftrag im Video Studio | Tor |
| --- | --- | --- |
| `media.voice` | `voice_design`, `voice_synthesis` | Geld; Stimmprofil mit belegter Einwilligung |
| `media.image` | `image_generate` | Geld |
| `media.render` | `render` | die sieben Bestätigungen |
| `publish.youtube`, `publish.schedule` | – (Plattform, M8) | Klasse `publish`, je Kanal (G3) |

- **Geld** bleibt bei Ugur (G2). Vorschlag: Er gibt je Projekt einen Rahmen frei; innerhalb des Rahmens gibt der Autopilot einzelne Aufträge frei, darüber wartet der Auftrag mit dem Grund „Wartet auf deine Freigabe: geschätzt x $“. Ohne Rahmen wartet jeder bezahlte Auftrag (Entscheidung MD5). Im Policy-Katalog wird das die Klasse `spend`.
- **Rechte** bestätigt nur Ugur, aber je Quelle (Stimmprofil, Aufnahme, Bildmodell), nicht je Video. Ein Render, der nur Quellen mit bestätigten Rechten benutzt, besteht diese Prüfung; jeder andere wartet auf ihn.
- **Die übrigen Bestätigungen** (Stimme, Untertitel, Fakten, Bilder, Export, Timing) gehören der QA des Fachgebiets, zuerst ohne Modell (Format, Länge, Ton vorhanden, Untertitel decken den Text), dann mit Urteil. Ob ein Agent sie allein setzen darf, ist Entscheidung MD4.

### 3.4 Team, Ablauf und Skills

- **Fachgebiet `video`** mit eigenen Rollen (Masterplan A1). Vorschlag für den erzeugenden Ablauf: Redaktion (Thema, Quellen, Fakten), Text (Skript und Erzählung), Stimme, Bild (Storyboard und Bildaufträge), Schnitt (Spezifikation, Timing, Render), QA, Veröffentlichung. Besetzt wird je Projekt (Strukturplan S4).
- **Ablauf `video-production`:** Ziel („ein Video über X“) → Recherche und Fakten → Skript → Erzählung → Storyboard → Bilder → Timing → Prüfungen → Render → Abnahme durch Ugur → Veröffentlichen.
- **Skills** sind `SKILL.md`-Pakete des Fachgebiets, zum Beispiel für Sprechtext, Bildprompts, Untertitelregeln, Kompositionsregeln und die Prüfliste der QA. Sie kommen über den geprüften Import (ADR 0068) und wirken erst, wenn installierte Skills zur Laufzeit geladen werden (Strukturplan S8). Welche es gibt und woher, klärt die Recherche aus Masterplan A4; hier wird keiner erfunden.

### 3.5 Im Office

- In der Projektakte ein Reiter **Produktion**: Videos des Projekts mit Stand, laufende und wartende Aufträge mit Art, Zustand, Kosten und Grund, die Vorschau, die Freigaben.
- Eine Figur arbeitet, wenn ihr Auftrag läuft, und nur dann (Masterplan, Abschnitt 9: keine Aktivität ohne Ereignis).
- Ein Link führt in die Oberfläche des Video Studios, wenn sie auf diesem Rechner läuft. Bearbeitet wird dort.
- Der Produktionsraum der Welt (Masterplan O3) folgt auf den Reiter, nicht umgekehrt.

## 4. Schritte

Jeder Schritt endet auf `dev` mit grünem `pnpm check`, einem Test, der die Abnahme beweist, und etwas, das Ugur im Office sieht. Schritte, die das Repository des Video Studios ändern, sind dort eigene Tickets.

| Schritt | Inhalt | Abnahme | Braucht |
| --- | --- | --- | --- |
| **M1 Fachgebiet und Team** | Rollen und Abläufe tragen ein Fachgebiet; die heutigen werden `software`. Rollen des Fachgebiets `video`; `video-studio` wählt beide Fachgebiete | Die Projektakte zeigt das Videoteam; kein Software-Ablauf ändert sich (Test) | Masterplan A1, Strukturplan S4 |
| **M2 Verbindung und Spiegel** | Plugin `video-studio` mit den Fähigkeiten aus 3.3, Prüfung über `/health`, Kostenmeldung aus dem Kostenjournal. Der Rechner spiegelt Aufträge und Kosten, nur lesend. Reiter *Produktion* mit der Auftragsliste. Wartegrund „nicht erreichbar“ | Ein im Video Studio gestarteter Auftrag steht innerhalb einer Minute mit Zustand und Kosten im Office; ist das Video Studio aus, steht dort der Grund | Strukturplan S6, MD2 |
| **M3 Ergebnisart Mediendatei** | Der Dateispeicher gibt Binärdaten zurück. Tabelle für Ergebnisse mit Herkunft (Auftrag, Modellrevision, Kosten, Prüfsumme). Vorschau-Kopie. Prüfung ohne Modell | Ein fertiges Video des Video Studios läuft als Vorschau im Office, auch wenn der Rechner danach aus ist; ein Video ohne Tonspur fällt durch die Prüfung (Test) | Masterplan A2 und P5, MD3 |
| **M4 Aufträge auslösen** | Auftragsart am Rechner für die lokale API; ein Agent fordert die Fähigkeit an, die Plattform löst die Bindung des Projekts auf. Wiederholung ohne zweiten Auftrag; `unknown_remote` wartet auf den Abgleich | Ein Schritt der Plattform erzeugt ein Bild im Video Studio (kostenfreier Anbieter `mock`); ein abgebrochener Schritt startet beim Wiederholen keinen zweiten Auftrag (Test) | M2, Masterplan P1 |
| **M5 Geld-Tor** | Klasse `spend` im Policy-Katalog; Rahmen je Projekt; ein Auftrag in `waiting_for_approval` wird innerhalb des Rahmens freigegeben, sonst wartet er mit Betrag und Grund bei Ugur | Ohne Rahmen wartet ein bezahlter Auftrag im Office auf Ugur; mit Rahmen läuft er, und der Betrag steht im Verbrauch des Projekts | M4, MD5, Strukturplan S6 |
| **M6 Ablauf `video-production`** | Der Ablauf aus 3.4 mit den Toren aus 3.3; Abnahme eines Videos statt Merge als Ende einer Lieferung | Aus einem Satz entsteht ein Video bis zur Vorschau; jede der sieben Bestätigungen trägt, wer sie gesetzt hat; ohne bestätigte Rechte gibt es keinen Produktions-Render (Test) | M1, M3, M5, MD4 |
| **M7 Produktionsraum** | Render-Aufträge und fertige Videos in der Welt (Masterplan O3, O4); Klick auf einen Mitarbeiter zeigt Video, Szene, Skills, Dateien und Fortschritt | Abnahme der Phase 4 des Masterplans | M6 |
| **M8 Veröffentlichen** | YouTube über die offizielle Data API mit OAuth, zuerst privat oder geplant; oder Einplanen über ViralSync (Strukturplan S9). Klasse `publish`, je Kanal | Ein freigegebenes Video steht als privates oder geplantes Video im Kanal; ohne Freigabe und ohne freigegebenen Redaktionsplan geschieht nichts (Test) | M6, Strukturplan S6 und S9, D5 |
| **M9 Shorts aus vorhandenem Material** | Zweiter Ablauf: Momente finden, schneiden, Untertitel. Schritt *Content Rights Check* vor allem anderen. Braucht eine Fähigkeit zum Schneiden, die es heute nirgends gibt | Abnahme der Phase 5 des Masterplans: aus eigenem Material fünf Shorts, geprüft, einer freigegeben | M6, MD1 |

**Reihenfolge:** M1 und M2 nebeneinander, dann M3 → M4 → M5 → M6. M7 und M8 folgen auf M6. M9 zuletzt.

**Voraussetzungen aus dem Strukturplan:** M2 braucht den Plugin-Vertrag (S6), M1 die Besetzung (S4), wirksame Skills S8. Vor S6 beginnt dieser Plan nicht.

## 5. Was bewusst nicht passiert

- Kein Nachbau der Pipeline in `apps/api` und kein Rendering auf Cloudflare (D4 des Masterplans).
- Kein offener Port am Rechner und keine Anmeldung im Video Studio nur für die Plattform.
- Kein bezahlter Auftrag ohne Freigabe oder freigegebenen Rahmen.
- Kein Laden fremder Videos, um sie kaum verändert wieder zu veröffentlichen (Masterplan, Phase 5, Regel 2). Der Wunsch aus `docs/prompt.md` wird als M9 mit eigenem oder lizenziertem Material gebaut.
- Kein zweiter Editor im Office.

## 6. Entscheidungen des Owners

Ugur hat MD1 bis MD5 am 07.12.2026 wie empfohlen entschieden und MD6 dazugenommen. Die Agenten planen M1 bis M9 darauf.

| # | Frage | Entscheidung |
| --- | --- | --- |
| MD1 | Welche Produktion zuerst: Videos erzeugen (Video Studio, vorhanden) oder Shorts aus vorhandenem Material schneiden (nichts vorhanden)? | Erzeugen zuerst, weil die Werkstatt steht. Schneiden als M9, nur mit eigenem oder lizenziertem Material |
| MD2 | Wie erreicht die Plattform das Video Studio: über den Rechner, oder meldet sich das Video Studio selbst mit einem Token bei der Plattform? | Über den Rechner. Das Video Studio bleibt ohne Anmeldung und ohne Wissen über die Plattform |
| MD3 | Wo liegen fertige Medien? | Originale lokal im Video Studio; Beschreibung und eine kleine Vorschau im Dateispeicher der Plattform (R2, vorhanden). Alles in R2 erst, wenn ein zweiter Rechner oder ein Team es braucht |
| MD4 | Wer setzt die Bestätigungen vor dem Rendern? | Rechte nur Ugur, je Quelle. Alle anderen die QA; in „Begleitet“ sieht Ugur vor dem Produktions-Render die Vorschau, in „Selbstständig“ erst bei der Abnahme des Videos |
| MD5 | Gibt es einen Geldrahmen, in dem bezahlte Aufträge ohne einzelne Freigabe laufen? | Ja, je Projekt und Tag, von Ugur gesetzt; Vorgabe 0 $, also wartet zunächst jeder bezahlte Auftrag |
| MD6 | Unter welcher Adresse erreicht Ugur das Video Studio von unterwegs? | `video-studio.uguroezdamar.com`. Die Oberfläche läuft weiter auf seinem Rechner und wird über einen Cloudflare Tunnel erreicht, der nur nach außen verbindet: kein offener Port, kein Rendering in der Cloud (D4). Davor steht Cloudflare Access, nur für Ugur; das Video Studio selbst bleibt ohne eigene Anmeldung (MD2). Tunnel, DNS-Eintrag und Access legt Ugur im Cloudflare-Konto von uguroezdamar.com an, nicht ein Agent. Das Repository des Video Studios bekommt dafür nur, was es braucht: eine Basisadresse aus der Konfiguration, `/health` und eine Anleitung |

D4 (wo gerendert wird) und D5 (welche Plattformen) stehen im Masterplan, Abschnitt 4. Zu D4 zeigt der Bestand: Das Video Studio rendert lokal mit Remotion und nutzt Modal für Sprache und Bilder.

## 7. Verwandte Dokumente

- [Masterplan Agentenplattform](platform-masterplan.md), Phase 5, und [ADR 0070](../architecture/decisions/0070-one-platform-three-products.md)
- [Strukturplan](structure-plan.md): Verbindungen (3.2, S6), Apps miteinander (3.6, S9), Nachprüfung (2.6)
- [ADR 0042](../architecture/decisions/0042-hybrid-execution-nodes.md): Rechner des Owners
- [ADR 0068](../architecture/decisions/0068-installed-skills.md): installierte Skills
