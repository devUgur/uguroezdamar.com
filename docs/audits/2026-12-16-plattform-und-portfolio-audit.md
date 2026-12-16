# Audit 16.12.2026: Automatisierung, Kosten, Stabilität und Portfolio

- **Stand:** `dev` bei `76ca057`, Code gelesen, Site lokal im Browser geprüft (Desktop 1440 px, Mobil 375 px). Der Live-Zustand von `api-dev` wurde nicht abgefragt.
- **Frage des Owners:** Was hindert die Plattform daran, ressourcensparend, stabil und automatisch zu laufen, auch wenn ein Modell wechselt? Wie weit ist das Portfolio, und wie wird es moderner, ohne seine Form zu verlieren?
- **Bezug:** [Masterplan Agentenplattform](../product/platform-masterplan.md), Abschnitt 3; [Dauerbetrieb](../product/dauerbetrieb-plan.md)

## 1. Kurzfassung

1. **Der Code für die Automatisierung ist da. Die Vorgaben stehen auf Warten.** Ein Projekt läuft nur dann von selbst, wenn sechs unabhängige Schalter zugleich stimmen. Jeder steht ab Werk auf „Owner fragen“.
2. **Die Modellwahl „nur kostenlos“ ist heute die größte Quelle für Instabilität, nicht für Ersparnis.** Fast alle Stillstände der letzten Wochen (U12 bis U18 im Masterplan) hängen an schwachen oder gesperrten Gratis-Modellen. Ein gescheiterter Durchgang kostet mehr Zeit, Tokens und Aufmerksamkeit als ein bezahlter, der gelingt.
3. **Die Ergebnisse hängen am Modell, weil Berichte und Urteile per Regex aus Freitext gelesen werden.** Wechselt das Modell, ändert sich das Format, und der Ablauf bricht.
4. **Die Plattform ist für einen Owner sehr breit geworden.** 48.000 Zeilen in `apps/api/src`, 95 D1-Migrationen, 82 ADRs, 25 Teilpläne, zwei Hosts, 15 Modellanbieter, 599 Commits seit dem 1. November. Jede neue Fläche erhöht die Zahl der Stellen, an denen ein Ablauf stehen bleiben kann.
5. **Portfolio:** 8 Projekte sind als Fallstudie angelegt, öffentlich sind 3. Die deutsche Startseite zeigte weder Profil noch Werdegang noch Arbeitsbereiche, weil das deutsche Profil leer war. Bewegung gab es fast keine. Beides ist mit diesem Audit behoben (Abschnitt 5).

## 2. Warum die Agenten warten

Ein Projekt arbeitet unbeaufsichtigt nur, wenn alles zugleich gilt:

| Schalter | Vorgabe ab Werk | Ort |
| --- | --- | --- |
| Autopilot | aus | `apps/api/migrations/0075_autopilot.sql` (`enabled DEFAULT 0`) |
| Autonomie | „Manuell“: Commit, Preview, PR brauchen Freigabe | `apps/api/src/policy/catalog.ts` (`DEFAULT_AUTONOMY`) |
| Rechner nutzen | erst ab „Ausgewogen“ | `policy/catalog.ts`, `nodes/implement.ts` |
| Ziel | ohne freigegebene `PRODUCT.md` keine Planung; Entwurfsschritt hat `gate: owner` | `work/autopilot-plan.ts`, `definitions/flows/planning/2-design.md` |
| Abschluss der Abläufe | Onboarding, Planung, Review, Quick enden mit `finish: owner` | `definitions.generated.ts` |
| Zeitfenster und Abo | 06:00 bis 24:00, 30 % Wochenreserve, Tickets nur bis 85 % des Fünf-Stunden-Fensters | `usage/plan-gate.ts` |
| Modell über der Mindestqualität | Modus „manuell“, kein bezahlter Ersatz | `models/policy.ts` |
| Gleichzeitigkeit | 1 Ticket je Projekt, 3 je Mandant | `work/limits.ts` |

Dazu kommt die Platzierung `local-first` (`projects/policy.ts`): Ist der Rechner des Owners aus oder das Claude-Abo aufgebraucht, geht die Arbeit nur dann in die Cloud, wenn dort ein Modell über der Schwelle erreichbar ist. Mit „nur kostenlos“ ist das oft nicht der Fall, also parkt das Ticket.

**Empfehlung A1: ein Betriebsprofil statt acht Schalter.** Je Projekt genau eine Wahl, die alle Schalter zusammen setzt:

| Profil | Autopilot | Autonomie | Platzierung | Modelle | Abschluss |
| --- | --- | --- | --- | --- | --- |
| Begleitet | an | Hoch | local-first | auto, bezahlter Ersatz bis Budget | Merge durch Owner |
| Selbstständig | an | Maximal | cloud-first | auto, bezahlter Ersatz bis Budget | Merge nach grüner QA, Release nach `main` beim Owner |

Neue Projekte starten in „Begleitet“. Die harten Grenzen aus ADR 0070, G2 (Release, Produktion, Secrets, Geld, Veröffentlichen) bleiben in jedem Profil beim Owner. Die Projektakte zeigt eine einzige Liste „Was fehlt, damit dieses Projekt läuft“ mit je einem Klick zur Lösung.

> **Nachtrag 16.12.2026 ([ADR 0083](../architecture/decisions/0083-cheap-first-and-guided-start.md)).** Die Tabelle oben unterschätzt den Stand: Die Betriebsart Aus, Begleitet oder Selbstständig gibt es seit ADR 0071 (`policy/mode.ts`, `work/mode.ts`). Sie setzt Autopilot und Stufe mit einem Klick, und der Autopilot nimmt Pläne in jeder eingeschalteten Betriebsart selbst ab. Was fehlte: Neue Projekte standen auf „Aus“. Sie starten jetzt „Begleitet“. A2 ist damit bis auf den Merge erledigt; der folgt der Betriebsart.

**Empfehlung A2: `finish: owner` nur, wo eine Entscheidung wirklich beim Owner liegt.** Planung und Review enden im Profil „Selbstständig“ mit `autonomy` wie die Lieferung; die Frist aus D2 (2 Stunden) gilt dann für alles andere.

## 3. Kosten und Modellwahl

**Befund.** Seit dem 07.12. gilt „erst alles kostenlos“. Die Folgen stehen im Masterplan: unbrauchbare Umsetzungen mit Llama 3.3 (U12, U14), 71 gescheiterte Schritte an einem Abend (U15), Qualitätswerte guter Modelle, die durch Fehler der Auswahl sanken (U16). Am letzten Rand jeder Kette stehen noch `@cf/meta/llama-3.3-70b-instruct-fp8-fast` und `llama-3.1-8b` mit Qualität 0,4, dazu Altnamen wie `deepseek-chat`, `deepseek-reasoner`, `glm-4.5` (`models/config.ts`).

**Empfehlung B1: „Billig zuerst“ statt „nur kostenlos“.** Die Regeln dafür sind schon gebaut (`router.ts`: T0/T1 versuchen erst drei freie Modelle). Es fehlt nur die Erlaubnis zum bezahlten Ersatz:
- `paidFallback: true` mit den vorhandenen Grenzen (10 $ am Tag, 2 $ je Ticket). Ein Durchgang mit einem starken Modell und Prompt-Caching kostet Cent-Beträge; zwölf Durchgänge mit einem schwachen kosten Stunden.
- Für Coder und Planer ein fester, verlässlicher Anker am Ende der Kette (ein aktuelles Claude- oder gleichwertiges Modell), nicht Llama 3.3.
- Gratis-Modelle bleiben erste Wahl für Zusammenfassungen, Einordnung, T0/T1 und Gespräche.

> **Nachtrag 16.12.2026 ([ADR 0083](../architecture/decisions/0083-cheap-first-and-guided-start.md)).** Umgesetzt. Der Haken „bezahlter Ersatz“ wirkte bisher kaum: Im Modus Auto-Free kam ein bezahltes Modell erst nach allen kostenlosen, bei höchstens sechs Versuchen also oft nie. Jetzt antwortet es nach drei ausgefallenen kostenlosen Modellen, und Migration 0100 setzt den Haken für Auto-Free. Claude Sonnet und Opus stehen schon in den Ketten von Coder und Planer; Llama 3.3 fällt bei Arbeitsschritten unter die Schwelle und wird dort übersprungen.

**Empfehlung B2: Abo des Owners und Abo der Projekte trennen.** U13 zeigt, dass die Sitzungen des Owners das Wochenkontingent der Tickets aufbrauchen. Entweder ein eigener API-Schlüssel für die Plattform mit festem Tagesbudget oder ein eigenes Abo für den Rechner. Solange beide aus einem Topf trinken, wartet einer.

**Empfehlung B3: CI nicht doppelt laufen lassen.** Jeder Push auf `dev` startet `ci.yml` zweimal, einmal als `push` und einmal als `pull_request` für den offenen Release-PR #71 (in den letzten 40 Läufen 21 und 19). `ci.yml` hat keine `concurrency`. Vorschlag: `concurrency: { group: ci-${{ github.ref }}, cancel-in-progress: true }` und `pull_request` nur für Branches außer `dev`, oder den Release-PR erst kurz vor dem Release öffnen. Halbiert die Actions-Minuten ohne Prüfverlust.

## 4. Stabilität bei Modellwechsel

**Befund.** Werkzeugaufrufe sind mit zod geprüft und werden repariert. Berichte und Review-Urteile aber lesen `workflow/report.ts` und `workflow/review.ts` per Regex als JSON-Block aus freiem Text. Das ist die Stelle, an der ein anderes Modell ein anderes Ergebnis liefert, obwohl es inhaltlich richtig gearbeitet hat (vgl. U16: ein Rückblick wurde wegen 340 statt 300 Zeichen verworfen).

**Empfehlung C1: Strukturierte Ausgaben als Werkzeug.** Jede Rolle gibt ihr Ergebnis über ein Werkzeug `submit_plan`, `submit_report`, `submit_verdict` mit zod-Schema ab, statt JSON in Text zu schreiben. Das kann jedes Modell mit Tool-Calling, die Reparatur in `tool-arguments.ts` greift dann auch hier, und ein Fehler geht mit Grund an das Modell zurück statt den Ablauf zu beenden.

**Empfehlung C2: Kleiner Prüfsatz je Rolle.** Fünf bis zehn feste Aufgaben je Rolle (Planer, Coder, QA) mit bekanntem Ergebnis. Er läuft, bevor ein Modell neu in eine Kette kommt, und einmal pro Woche gegen die aktiven Ketten. Die Bausteine (Regressionsrunde, `/api/quality`) existieren; es fehlt der feste Satz und das Tor.

**Empfehlung C3: Modell-IDs an einer Stelle.** Heute stehen sie in `models/config.ts` und `nodes/port.ts` doppelt. Ein Alias je Rolle („coder-strong“, „planner-strong“) in einer Datei; ausgemusterte Namen fallen beim täglichen Abgleich der Modelllisten automatisch heraus, statt erst im Lauf mit 404/410 aufzufallen.

## 5. Ausführung

**Befund.** Programmiert wird auf dem Rechner des Owners (Docker) oder in der Cloud mit einem API-Modell. Ist der Rechner aus, hängt alles am Cloud-Modell (Abschnitt 3). Die Entscheidung über eine dauerhaft laufende Cloud-Maschine (ADR 0061, E1) ist offen.

**Empfehlung D1:** E1 entscheiden. Ein ständig erreichbarer Ausführungsort (eine kleine VM mit dem vorhandenen Node-Image aus `node-host-image.yml`) macht die Plattform unabhängig vom PC. Das ist billiger als jede weitere Ausweichregel im Router.

## 6. Umfang

**Befund.** 599 Commits in sechs Wochen, fast alle mit Doku-Nachzug in ADR und Plan. Zwei Hosts (Cloudflare und Node mit PGlite), 15 Anbieter, Stimme, Projektfabrik, Wissensgraph, Tresor mit Sicherungen und Rotation. Kein Modul ist tot, aber jedes ist eine Stelle mehr, an der ein Ablauf warten kann. `PLAN.md` beschreibt noch den Stand vom 21.10. (Portfolio-Phasen), der Masterplan den vom 06.12.

**Empfehlung E1: Breite einfrieren, bis ein Projekt eine Woche allein läuft.** Kriterium: `pnpm ugur report <projekt> --days 7` zeigt jeden Tag gemergte Tickets ohne Eingriff des Owners. Bis dahin keine neuen Bausteine, nur A1, A2, B1 bis B3, C1 und D1.

**Empfehlung E2: Doku verschlanken.** `PLAN.md` auf einen Verweis zum Masterplan plus die offenen Punkte des Portfolios kürzen. Teilpläne, deren Schritte erledigt sind, als „abgeschlossen“ markieren, statt sie weiter zu pflegen. Für Agenten heißt das: weniger Kontext, der bei jeder Aufgabe geladen werden muss.

## 7. Portfolio

### Stand

| Projekt | Öffentlich | Cover/Vorschau | Anmerkung |
| --- | --- | --- | --- |
| ViralSync | ja | Bild | Repository privat, nicht verlinkt |
| Video Lab | ja | Bild | keine Demo |
| Plattform für Produktplatzierung | ja | keins | Arbeitgeberprojekt, Karte ohne Bild |
| Spotlees, La Barberia, Atiye, CarXperts, Fluffy Strays | nein, Entwurf | Live-Vorschau auf `*.workers.dev` | warten auf Freigabe des Owners |

Alle acht gibt es auf Deutsch und Englisch, Platzhalter gibt es keine. Ohne Fallstudie sind unter anderem `Repoan-CLI`, `betterbench`, `aidevops-web` (öffentlich) und `Pebblewick`, `video-studio`, `PorteNotes`, `android-game-agent` (privat). Blogartikel: keine.

### Mit diesem Audit umgesetzt (auf `dev`, lokal geprüft)

- **Deutsche Startseite vollständig:** `content/profile.de.ts` übersetzt die veröffentlichten englischen Angaben (nichts Neues), die Sektion „Arbeitsbereiche“ ist zweisprachig und erscheint auch auf `/de`. Die deutsche Startseite hat jetzt dieselben sechs Sektionen wie die englische.
- **Bewegung, ohne neue Bibliothek und ohne JavaScript:** Die Überschrift baut sich zeilenweise auf, der Rest des Hero folgt gestaffelt. Karten, Sektionsköpfe und Listen steigen beim Scrollen ein (CSS `animation-timeline: view()`), die rechte Karte etwas später als die linke. Eine Haarlinie unter dem Kopf zeigt den Lesefortschritt. Beim Wechsel von der Liste zur Fallstudie wandern Bild und Titel an ihren neuen Platz (React `ViewTransition`, in Next.js 16 ohne Konfiguration). Alles entfällt bei `prefers-reduced-motion`, Browser ohne Unterstützung zeigen die Seite unverändert.
- **Kleinigkeit:** Der Gedankenstrich der Überschrift bricht auf dem Handy nicht mehr allein um.

### Nächste Schritte

1. **Freigabe der fünf Entwürfe** (Owner): Das verdreifacht die öffentlichen Projekte sofort, Texte und Live-Vorschauen sind fertig.
2. **Live-Vorschauen sparsamer laden:** Die Projektseite lädt fünf vollständige Websites in Iframes. Vorschlag: auf der Liste ein Standbild (Screenshot beim Build oder per Agent), das Iframe erst auf der Fallstudie. Spart Datenvolumen und hält die Liste schnell.
3. **Bildschirmfoto für die Produktplatzierung**, sofern der Arbeitgeber zustimmt; sonst bleibt die Architekturgrafik der Fallstudie das Bild der Karte.
4. **Kandidaten für weitere Fallstudien:** `Repoan-CLI` (öffentlich, sofort verlinkbar) und die Agentenplattform selbst (dieses Repository ist öffentlich). Pebblewick nur nach Freigabe.
5. **Beschriftung der Live-Vorschau** („Der Rahmen lädt die aktuell ausgelieferte Version“) klingt nach Technik; kürzer: „Live-Website“.

## 8. Die übrigen Webseiten (Nachtrag 16.12.2026)

Geprüft per HTTP und im Browser: Site (Produktion), Portal, Office (Produktion und Dev), Agenten-API, die fünf Demo-Seiten der Entwürfe, ViralSync. Alle 14 Adressen antworten mit 200; keine Konsolenfehler auf den geprüften Seiten.

| Seite | Befund | Gewicht |
| --- | --- | --- |
| Portal, Login | **Offene Weiterleitung nach dem Login:** `LoginForm.tsx` lässt jedes `next` zu, das mit `/` beginnt, also auch `//fremde-seite.de`. Wer einen präparierten Link zum echten Login schickt, landet nach der Anmeldung auf einer fremden Seite. | hoch, kleine Änderung |
| Portal | Keine Schutz-Header: weder `X-Frame-Options` noch `frame-ancestors`, kein `nosniff`, keine `Referrer-Policy`. Login und Verwaltung lassen sich in fremde Seiten einbetten (Clickjacking). Kein `noindex`; `robots.txt` leitet auf den Login um. | mittel |
| Office | Dasselbe: keine Schutz-Header, kein HSTS. `noindex` ist gesetzt. | mittel |
| Portal, Login | Englisch („Access Portal“, „Sign In“), Office und Fehlermeldungen Deutsch. Das Formular ruft per `fetch` die eigene API, wo nach AGENTS.md eine Server Action reicht. Die Begrenzung der Fehlversuche (5 je IP) ist vorhanden. | niedrig |
| Demo-Seiten (5) | Sauber: als Demo gekennzeichnet, `noindex` per Meta, Header und `robots.txt`, Formulare versenden laut Text nichts, `frame-ancestors` erlaubt das Portfolio. `frame-ancestors` nennt auch `https://*.vercel.app`, also jede Vercel-Seite; enger wäre das eigene Vercel-Team. Die Formulare haben `method="get"` ohne `action`: ohne JavaScript landen Name und E-Mail in der Adresszeile. | niedrig |
| ViralSync | `frame-ancestors 'none'`: Die Live-Vorschau im Portfolio kann nie laden, es bleibt beim Cover-Bild. Das ist gewollt, aber dann sollte die Fallstudie `preview: false` setzen, statt bei jedem Aufruf die Auslieferung zu fragen. | niedrig |
| Site | HSTS, `nosniff`, `Referrer-Policy`, `X-Frame-Options`, Sitemap, `robots.txt`, Canonical und OG-Bild vorhanden. Keine Content-Security-Policy. | niedrig |

**Behoben am 16.12.2026:** Die Weiterleitung nach dem Login prüft `safeNextPath` (`packages/core`) mit dem URL-Parser; das Office nutzt dieselbe Prüfung und ließ vorher `/<Tab>/fremde-seite.de` durch. Portal und Office senden `X-Frame-Options: DENY`, `frame-ancestors 'none'`, `nosniff`, `Referrer-Policy`, `Permissions-Policy` und `X-Robots-Tag: noindex`; das Office dazu HSTS. Das Portal beantwortet `robots.txt` ohne Anmeldung mit `Disallow: /`.

**Release-Abstand.** `dev` ist 144 Commits vor `main`, die letzte Auslieferung war am 06.12. Der Release-PR #71 ist seit dem 14.12. offen und lässt sich mergen. Das Portal in Produktion stammt laut Cache-Alter von Ende November. Je länger der Abstand, desto größer und schwerer prüfbar wird der nächste Release. Vorschlag: wöchentlich ausliefern, in kleineren Paketen.

**Stand der übrigen Empfehlungen (16.12.2026, abends).**

| Punkt | Stand |
| --- | --- |
| Portal, Login und Einladung | Deutsch, als Server Actions statt `fetch` auf eigene Route Handler; `/api/auth/login` und `/api/auth/invites/accept` entfallen. Funktioniert ohne JavaScript, Fehlversuche behalten die E-Mail. „Zur Website“ führt auf die Website. |
| Demo-Seiten | `frame-ancestors` nennt statt `https://*.vercel.app` die feste Branch-Adresse der Portfolio-Vorschau (ein CSP-Platzhalter kann nicht auf ein Team eingrenzen); das Portfolio prüft auf Vorschauen gegen `VERCEL_BRANCH_URL`. Formulare mit `method="post"`. In allen fünf Repositories auf `dev`. Folge: Auf der Adresse je Commit einer Vorschau bleibt das Cover-Bild. |
| ViralSync | `preview: false` (auch die Dev-Auslieferung verbietet das Einbetten). |
| Site, CSP | Gesendet in Produktion und auf Vorschauen; `frame-src` folgt `preview-hosts.ts`. Scripts mit `'unsafe-inline'`, weil Nonces jede Seite dynamisch machen würden. |
| B3, CI doppelt | `concurrency` je Branch oder PR; der Release-PR `dev` → `main` läuft nicht noch einmal, `validate` des Pushs auf `dev` erfüllt die Regel von `main`. |
| C1, Ergebnisse als Werkzeug | `report_submit` und `patch_submit` (`apps/api/src/tools/submit.ts`): Bericht und Rückblick werden mit zod geprüft, der Patch zusätzlich gegen den Plan, ein Fehler geht im selben Lauf an das Modell zurück. Die Abgabe wird das Ergebnis des Schritts in der Form, die Engine und Wiederholung schon lesen. Der Textblock bleibt für Rechner ohne Plattform-Werkzeuge. |
| C3, Modellnamen | Die Claude-Versionen stehen in `apps/api/src/models/claude-versions.ts`; Katalog, Ketten und die festen Versionen für Claude Code lesen daraus. Ausgemusterte Namen erkennt der Router schon heute (404/410 überspringt das Modell). |
| E2, Doku | `PLAN.md` ist ein kurzer Einstieg mit dem Offenen; die alte Roadmap liegt als [abgeschlossen](../product/portfolio-roadmap-2026-10.md) im Archiv. |
| D1, Cloud-Rechner | Offen, Entscheidung des Owners: kostet monatlich. |
| B2, eigenes Budget | Offen, Entscheidung des Owners. |
| Release | PR #71, Entscheidung des Owners. |
