# R4 — Portfolio auf Award-Niveau: Recherche, Audit und Plan

**Status:** Phase 0 entschieden (18.12.2026: Variante A mit Signal-Zinnober, [ADR 0084](../architecture/decisions/0084-portfolio-r4-type-accent-and-motion.md) angenommen). Phase 1 gebaut: Fraunces, Mona Sans, Token `signal`, `MotionProvider` mit GSAP und Lenis. Phase 2 gebaut: Achsen von Fraunces, die auf Scrollen und Zeiger reagieren (`KineticName`). Phase 3 gebaut: Der Name entsteht als Konstruktionszeichnung und wird von einem Druckkopf gedruckt; Lupe und Taste B zeigen als Röntgenblick die echten Komponenten mit Namen und Maßen; der Querschnitt ist eine Explosionszeichnung mit Achsen, Datenpaketen, Pipeline und Tiefenanzeige. Phase 4 gebaut: Projektstrecke, auf dem Desktop seitwärts gescrubbt, mobil wischbar, Index ohne Dopplung. Phase 5 gebaut: Startseite in sechs Akten; Arbeitsweise mit drei Grundsätzen, Wort für Wort per Scroll-Timeline aufgedeckt; „Gerade in Arbeit“ mit der Agentenplattform (nur Text, kein Link); Kontakt-Finale in voller Höhe, das beim Hineinscrollen in die Akzentfläche wechselt und dessen Frage wächst. Footer mit drei Linkspalten und dem Namen über die volle Breite, von der Schnittlinie durchschnitten; /about und /education in einer Grammatik (Jahre in Fraunces), Arbeitsbereiche auf /about, Weiterlesen-Link am Seitenende. Phase 6 gebaut: Fallstudien-Vorlage mit großem Titel, Steckbrief-Leiste mit Kapiteln (angepinnt), nummerierten Kapiteln aus der MDX, Querschnitt des Projekts als Schnittzeichnung und „Nächstes Projekt“ mit View Transition. Phase 7 gebaut: Seitenkopf aller Unterseiten mit großem Titel und Schnittlinie, /projects aus denselben Panels wie die Projektstrecke, Artikel als Zeilen, /contact mit Faktenspalte, 404 mit gebauter und gezeichneter Hälfte. Phase 8 gebaut: Cursor-Ring mit Zuständen (Link, „Ansehen“ über Projekten, Textfeld, Druck), Unterstreichungen laufen durch, jeder Seitenwechsel aus Kopf, Fuß und Weiter-Links zieht die Schnittlinie unter dem Kopf durch; kein Preloader · **Owner:** Ugur Özdamar · **Stand:** 18.12.2026

Dieser Plan baut auf [R2 Editorial Engineering](r2-design-brief.md), [R3 Redesign](portfolio-r3-redesign.md) und [R3 Erfahrung](portfolio-r3-experience-plan.md) auf. Er ändert nichts an den Inhaltsregeln: keine erfundenen Projekte, Kunden, Kennzahlen oder Screenshots, Drafts nur lokal und in Vorschauen.

> **Was der Owner entscheiden muss, bevor gebaut wird:** Die Skill-Regel „warmer Hintergrund, Playfair, Inter, JetBrains Mono – nicht ändern“ und der Brief-Satz „Bewegung ohne Animationsbibliothek“ stehen diesem Plan im Weg. Der Plan schlägt vor, beide bewusst neu zu entscheiden (Phase 0, eine neue ADR). Ohne diese Freigabe bleibt nur die Variante „Feinschliff im bestehenden System“ (siehe Abschnitt 6, Variante C).

---

## 1. Was ausgezeichnete Portfolios gemeinsam haben

Grundlage: Awwwards-Kategorie *Portfolio Honors* (monatlich) und Site of the Day 2023–2026, direkt auf awwwards.com geprüft. Schriften und Stack wurden aus dem HTML der Live-Seiten gelesen, weil Awwwards sie nicht nennt. CSSDA und FWA ließen sich nicht verlässlich prüfen. Webby zeichnet in „Personal Website“ fast nur Essay-Seiten aus und taugt deshalb nicht als Maßstab. Eine Kategorie „Portfolio of the Year“ gibt es bei Awwwards nicht.

### Ausgewählte Gewinner

| Portfolio | Auszeichnung | Was es ausmacht |
| --- | --- | --- |
| [Bruno Simon](https://bruno-simon.com) | Portfolio Honors Dez 2025, Site of the Month Jan 2026 | Das Portfolio ist ein Spiel: Man fährt mit einem Auto über eine Insel (Three.js/WebGPU, Physik, Sound). Das Spiel ist sein eigenes Handwerk. |
| [Antoine Wodniack](https://wodniack.dev) | Portfolio Honors Nov 2024, SOTD 7,56 | Astro + GSAP. Ultraleichte Serif (PP Editorial New) mit Mono, nur zwei Farben: Rot #f40c3f auf fast Schwarz. Getragen von der Typografie. A11y 6,2. |
| [Pacôme Pertant](https://pacomepertant.com) | Portfolio Honors Mai 2026, SOTD **7,76** (Creativity 8,09) | Motion- und Sounddesigner. Sound und Rhythmus sind Teil der Gestaltung, Animations-Score 8,6. |
| [Henri Heymans](https://henriheymans.com) | SOTD Feb 2025, 7,52 | Nuxt, Lenis, GSAP, Three. Eine Grotesk in drei Schnitten, Schwarz-Weiß. Intro-Interaktion, Galerieübergang beim Scrollen, Hover-Vorschau. |
| [Grégory Lallé](https://gregorylalle.com) | Portfolio Honors Okt 2024, SOTD 7,48 | OGL. Reveal beim Laden, Raster-Startseite, „Works Focus View“, Übergänge zwischen den Arbeiten. WPO 8,2. |
| [Gianluca Gradogna](https://gianlucagradogna.com) | Portfolio Honors Jan 2025, SOTD 7,40 | Horizontales, endloses Layout, Seitenübergänge. Grotesk + Serif. |
| [Elliott Mangham](https://elliott.mangham.dev) | Portfolio Honors Nov 2025, SOTD 7,24 | Astro, GSAP, Lenis. Preloader und **Walkthrough-Videos der Projekte** statt Screenshots. WPO 8,2. |
| [Francesco Michelini](https://francescomichelini.com) | Portfolio Honors Nov 2023 | Eine knallige Akzentfarbe (Neon-Lime), Vollbild-Galerie, eigene Fallstudien-Seiten. |
| [Olha Lazarieva](https://olhalazarieva.com) | Portfolio Honors Sep 2025 | Minimales Designsystem, #101010 / #F7F7F7, 3D-Akzente. |
| [Jesper Landberg](https://jesperlandberg.com) | Portfolio Honors Aug 2026, zweimal Independent of the Year | Nuxt, Three, GSAP. Bild-Shader und Übergänge. |
| [Arnaud Rocca](https://arnaudrocca.fr) (Codrops 2026) | Award nicht geprüft | **Eine Akzentfarbe je Projekt.** Vorbildliche Barrierefreiheit: Hover-Effekte auch bei Fokus, Reduced Motion macht aus WebGL einen Crossfade, `<noscript>`-Fallback. |
| [Stas Bondar](https://stabondar.com) (GSAP-Showcase, Codrops 2025) | kein Awwwards-Beleg | GSAP Flip lässt das Vorschaubild zum Hero der Fallstudie werden. Dazu Dithering-Shader und Buchstaben, die nach Physik fallen. |

### Die zehn wiederkehrenden Muster (nach Häufigkeit)

1. **Zwei Farben, fast immer Off-Black/Off-White.** Wenn es einen Akzent gibt, dann genau einen, und der ist kräftig.
2. **GSAP als Motor:** SplitText für Zeilen und Wörter, ScrollTrigger für Pins und Scrubbing, Flip für geteilte Elemente.
3. **Übergänge mit geteiltem Element:** Das Vorschaubild wird zum Hero der Fallstudie.
4. **Smooth Scroll mit Lenis.**
5. **Intro oder Preloader**, kurz.
6. **Typografie als Hauptbild:** eine Grotesk plus eine kontrastierende Display-Serif oder eine Mono.
7. **WebGL nur in der Bildebene** (Verzerrung, Fluid, Dithering). Volle 3D-Welten sind die Ausnahme.
8. **Projektliste mit Vorschau beim Hover** oder eine Fokusansicht statt eines Kartenrasters.
9. **Video statt Screenshot.**
10. **Wenig Inhalt:** wenige Seiten, kurze About-Texte, auch 404- und Danke-Seiten sind gestaltet.

### Was die Jury belohnt und wo Punkte verloren gehen

Awwwards gewichtet Design mit 40 %, Usability mit 30 %, Creativity mit 20 % und Content mit 10 %. Unter den geprüften Gewinnern ist **Animation stets der höchste Entwickler-Teilwert (7,4–8,6) und Accessibility stets der niedrigste (6,2–7,2)**. Gewonnen wird also über Kreativität und Bewegung. Wer dazu sauberes HTML, Tastaturbedienung und Reduced Motion bietet, hebt sich dort ab, wo alle anderen schwach sind. Diese Basis haben wir schon.

Abzüge gibt es für Scroll-Hijacking, lange Preloader, Text, der nur im Canvas steht, fehlendes Reduced Motion, schwache Metadaten und Effekte ohne Bezug zum Inhalt. Den höchsten Creativity-Wert erreicht, wessen Effekt das eigene Handwerk zeigt: bei Pertant der Sound, bei Bruno Simon das Spiel. **Für einen Full-Stack-Entwickler heißt das: Die Bewegung muss zeigen, wie ein Produkt von der Oberfläche bis zur Infrastruktur entsteht.** Daraus folgt die Leitidee in Abschnitt 3.

### Was das für uns heißt

- Unser Fundament (View Transitions, Scroll-Reveals in CSS, Zugänglichkeit, Live-Vorschau) entspricht den Mustern 3, 8 und 10 und dem Vorteil bei Accessibility.
- Es fehlen eine Signatur (vgl. Pertant, Bruno Simon), Choreografie mit Pins und Scrubbing (Muster 2 und 4), ein kräftiger Akzent (Muster 1) und Bewegtbild der Projekte (Muster 9).
- Warme Papierpaletten kommen unter den Gewinnern kaum vor. Das kann ein Erkennungszeichen sein, wenn ein Akzent sie trägt. Ohne Akzent wirkt sie nur zurückhaltend.
- Die Gewinner nutzen fast nur kommerzielle Schriften (Pangram Pangram, Dinamo). Wir bleiben bei freien Lizenzen (OFL), weil ohne Auftrag nichts gekauft wird. Variable Achsen gleichen das aus.

---

## 2. Audit der aktuellen Seite (localhost:3100, dunkles Theme, Desktop, 17.12.2026)

Geprüft: Startseite von oben bis Footer, Fallstudie ViralSync, Wechsel ins helle Theme, Code von `apps/site/src/features/home/ui/*` und `apps/site/app/globals.css`.

### Was schon auf Award-Niveau ist (bleibt)

| Stärke | Warum sie zählt |
| --- | --- |
| Großer zweizeiliger Namens-Hero mit maskiertem Aufstieg, Rollen-Roll, decodierter Stack-Zeile | Ein starker Moment statt vieler; Text bleibt im DOM und lesbar |
| Projektindex mit Vorschau am Zeiger, Live-Auslieferung im Browserrahmen | Gehört zu den häufigsten Mustern ausgezeichneter Portfolios; die Live-Vorschau ist sogar ehrlicher als die meisten |
| Seitenwechsel mit `<ViewTransition>`, Titel und Bild morphen in die Fallstudie | Jury-Kriterium „Usability + Developer“: native, ohne Bibliothek |
| CSS-Scroll-Animationen (`animation-timeline: view()`), alles hinter `prefers-reduced-motion` | Null JavaScript für Reveals, Lighthouse mobil 97, CLS 0 (R3.6) |
| Barrierefreiheit: Skip-Link, Fokus, sr-only-Texte, Touch ohne Cursor-Effekte | Verlorene Punkte bei der Jury sind fast immer Performance und Zugänglichkeit – hier ist die Basis da |
| Echte Projekte, echte Auslieferungen | Glaubwürdigkeit; viele prämierte Seiten zeigen Konzeptarbeiten |

### Was die Seite heute vom Award trennt

| # | Befund | Wirkung | Schwere |
| --- | --- | --- | --- |
| A1 | **Keine Signatur.** Name + Rolle + Stack + zwei Buttons ist das Raster tausender Entwickler-Portfolios. Es gibt kein visuelles Motiv, das nur zu Ugur gehört. | Jury und Besucher erinnern sich nicht | hoch |
| A2 | **Keine Erzählung.** Die Abschnitte folgen dem Lebenslauf: Arbeit → Arbeitsbereiche → Profil → Ausbildung → Kontakt, nummeriert 02–06. Scrollen erzählt nichts, es blättert. | „Content“-Wertung und Verweildauer | hoch |
| A3 | **Generische Texte.** „Engineering ideas into working products“, „From interface to infrastructure“, „Start a conversation“, „A question about a project or a role…“ könnten auf jeder Seite stehen. | Kein Ton, keine Persönlichkeit | hoch |
| A4 | **Schrift-Trio ist der Standard.** Playfair Display + Inter + JetBrains Mono ist die häufigste „Editorial“-Kombination aus Templates. Playfair trägt den Namen gut, aber Inter im Fließtext ist neutral bis austauschbar. | „Design“-Wertung | mittel |
| A5 | **Keine Farbe.** Nur Schwarz/Weiß bzw. Papier/Tinte, kein Akzent. Das dunkle Theme wirkt dadurch wie jede Dark-Mode-Seite; die warme Papierfarbe, die das Briefing trägt, sieht man nur im hellen Theme. | Wiedererkennbarkeit | mittel |
| A6 | **Bewegung ist einförmig.** Fast alles „steigt beim Eintritt auf“. Es gibt keine Choreografie: nichts wird angepinnt, nichts gescrubbt, kein Abschnitt verwandelt sich in den nächsten, keine Szene. | Bei der Jury ist „alles fadet rein“ das Erkennungsmerkmal eines Templates | hoch |
| A7 | **Projekte doppelt.** Vier Karten und darunter der Index aller acht Projekte, in dem dieselben vier wieder stehen. Drei der vier Karten haben kein Bild und zeigen nur den Namen als Schrift auf der Bühne. | Viel Fläche, wenig Neues | mittel |
| A8 | **Profil und Ausbildung als Lebenslauf.** Lange Absätze, Zeitleiste mit Abiturnote. Für Recruiter nützlich, auf der Startseite verdrängt es die Arbeit. | Rhythmus und Gewichtung | mittel |
| A9 | **Fallstudie ist ein Artikel.** Titel, Bild, dann Textblöcke mit Seitenleiste. Keine Bildstrecke, kein „Vorher/Nachher“, kein Übergang zum nächsten Projekt am Ende. | Die wichtigste Seite für Auftraggeber ist die langweiligste | hoch |
| A10 | **Kein Abschluss.** Der Footer endet klein; keine Einladung, die nachhallt, kein „nächstes Projekt“. | Kontakt-Konversion | niedrig |
| A11 | **Mobil ist der Desktop in klein.** Der Projektindex wird auf Touch zur schlichten Liste (richtig), aber es gibt keine eigenen mobilen Momente (z. B. horizontal wischbare Projektstrecke). | Mehr als die Hälfte der Besuche | mittel |

---

## 3. Leitidee: „Vom Pixel bis zum Server“ – die Seite als Querschnitt eines Produkts

Ugur baut Produkte von der Oberfläche bis zur Infrastruktur. Das ist der einzige Satz, den ein Besucher mitnehmen soll – also wird er nicht behauptet, sondern **beim Scrollen gezeigt**: Die Seite schneidet ein echtes Projekt Schicht für Schicht auf.

```
 Oberfläche   →  ein echter Screen (ViralSync-Kalender)
 Komponenten  →  derselbe Screen zerfällt in seine Bausteine (Wireframe-Linien)
 API & Daten  →  die Bausteine werden zu Endpunkten und Tabellen (Mono-Schrift)
 Auslieferung →  daraus wird ein Deploy-Log, das auf „live“ endet
```

Das ist die **Signatur** (A1) und zugleich die **Erzählung** (A2). Sie ist wahr, weil sie nur Dinge zeigt, die es gibt: den freigegebenen Screenshot, den belegten Stack aus der MDX (`technologies`), die Rolle aus `contributions`. Kein erfundener Code, keine erfundenen Kennzahlen – die Schichten zeigen Namen und Struktur, keine Zahlen.

Das visuelle Motiv, das sich durch alle Seiten zieht, ist die **Schnittlinie**: eine Haarlinie in der Akzentfarbe, die Schichten trennt, über Projekten als Index-Marke auftaucht, beim Seitenwechsel durchs Bild fährt und im Kontakt als Unterstreichung endet.

### Neue Dramaturgie der Startseite

| Akt | Abschnitt | Was beim Scrollen passiert | Ersetzt |
| --- | --- | --- | --- |
| 1 | **Intro** | Name in großer Schrift; die Schnittlinie fährt einmal durch den Namen und teilt ihn. Darunter ein Satz mit Haltung (siehe Texte). | Hero |
| 2 | **Querschnitt** (angepinnt, ~250 vh) | Der Screen eines Projekts zerlegt sich in vier Schichten; links wechselt eine Zeile: *Interface → Components → API & Data → Delivery*. Am Ende steht „live“. | Capabilities (die drei Spalten werden zu den Schichten) |
| 3 | **Arbeit** | Eine Projektstrecke: je Projekt ein großes Bild bzw. die Live-Auslieferung, Titel in Display-Schrift, Rolle in einem Satz. Desktop: horizontal gescrubbt in einem angepinnten Abschnitt; mobil: wischbar. Danach der bestehende Index (nur Projekte, die oben nicht standen). | Karten + Index (A7) |
| 4 | **Arbeitsweise** | Drei kurze Grundsätze in großer Schrift, Wort für Wort beim Scrollen aufgedeckt (Text-Scrub). | Teil von Profil |
| 5 | **Gerade in Arbeit** | Die Agentenplattform als laufendes Projekt (belegt im Profil-Bio), mit Link auf das Office, falls freigegeben; sonst nur Text. | neu, klein |
| 6 | **Kontakt** | Volle Höhe, Hintergrund wechselt in die Akzentfarbe, die Headline wächst beim Hineinscrollen; Ortszeit, GitHub. | Kontakt + Footer (A10) |

Profil und Ausbildung wandern vollständig auf `/about` (dort bleibt der Lebenslauf, schöner gesetzt). Die Startseite bekommt nur einen Satz und einen Link dorthin (A8).

### Fallstudie neu (A9)

1. Vollbild-Titel, Bild morpht aus der Karte (bestehende View Transition bleibt).
2. „Auf einen Blick“: Rolle, Zeitraum, Stack, Live-Link als Mono-Leiste, angepinnt.
3. Herausforderung → Lösung → Ergebnis als großzügige Kapitel, Bilder nur, wenn freigegeben.
4. Der Querschnitt aus Akt 2 im Kleinen, mit den Schichten dieses Projekts.
5. Ende: „Nächstes Projekt“ in voller Breite; beim Weiterscrollen zieht es sich auf und wechselt per View Transition (Endlos-Lektüre wie bei vielen prämierten Seiten).

---

## 4. Gestaltungssystem

### Schrift (Entscheidung in Phase 0, drei Vorschläge, alle selbst gehostet unter freier Lizenz)

| Variante | Display | Text | Mono | Charakter |
| --- | --- | --- | --- | --- |
| **A – Editorial mit Kante** (Empfehlung) | **Fraunces** (variabel: `opsz`, `wght`, `SOFT`, `WONK`; OFL) | **Mona Sans** (variabel: `wght`, `wdth`; OFL) | **JetBrains Mono** (bleibt) | Serif mit Eigenheiten statt glatter Playfair; die Achsen erlauben kinetische Schrift ohne WebGL: beim Scrollen wird der Name breiter/schmaler, weicher/härter |
| B – Kontinuität | Playfair Display (bleibt) | Mona Sans | Geist Mono | Kleinster Eingriff: nur der Fließtext wird eigenständiger |
| C – Technisch-grotesk | Bricolage Grotesque (variabel, OFL) | Inter (bleibt) | Martian Mono (variabel `wdth`, OFL) | Weg vom Serif, eher Studio-/Engineering-Look |

Regeln: höchstens drei Familien, nur variable WOFF2, Teilmengen für Latin + Türkisch/Deutsch (Ö, Ş, ğ), Preload nur für den Hero-Schnitt, `adjustFontFallback` bleibt (CLS 0 halten).

### Farbe

Die Papier-/Tinte-Basis bleibt, bekommt aber **einen** Akzent und **ein** Dunkelblau als zweite Fläche. Werte in OKLCH, Kontrast gegen Papier und Tinte je ≥ 4.5:1 für Text, ≥ 3:1 für große Schrift und Linien.

| Token | Hell | Dunkel | Einsatz |
| --- | --- | --- | --- |
| `--paper` | #F4F1EB (bleibt) | #121212 (bleibt) | Grund |
| `--ink` | #121212 | #F2F2F2 | Text |
| `--accent` | Vorschlag Signal-Zinnober ≈ `oklch(0.62 0.2 35)` | etwas heller ≈ `oklch(0.7 0.18 35)` | Schnittlinie, Fokus, Hover, Kontakt-Fläche |
| `--deep` | ≈ `oklch(0.25 0.04 255)` (Tintenblau) | ≈ `oklch(0.2 0.03 255)` | Querschnitt-Bühne, statt reinem Schwarz |

Alternative Akzente zur Auswahl in Phase 0: Signalgrün (Terminal), Ultramarin (Blaupause).

Erweiterung nach dem Vorbild Arnaud Rocca: Jedes Projekt bekommt in seiner MDX ein optionales Feld `accent`, abgeleitet aus seiner echten Markenfarbe. In der Projektstrecke und in der Fallstudie ersetzt es den Seitenakzent, die Schnittlinie nimmt dann die Farbe des Projekts an. Das Schema wird um das Feld ergänzt, und ein Test prüft den Kontrast. Der Akzent wird sparsam eingesetzt – nie als Fläche hinter Fließtext außer im Kontakt-Finale.

### Raster und Rhythmus

12 Spalten bleiben. Neu: bewusste Asymmetrie (Titel springen in Spalte 3/5), ein fester vertikaler Takt (`--beat` = 8 px, Abschnitte in Vielfachen), Display-Größen über `clamp()` bis 18–22 vw für Akt 1 und 6.

### Texte (A3) – Richtung, Entwürfe zur Freigabe

Ton: kurz, konkret, in erster Person, ein Schuss Trockenheit. Keine Superlative, keine erfundenen Ergebnisse.

| Stelle | Heute | Entwurf EN | Entwurf DE |
| --- | --- | --- | --- |
| Intro | Hello, I'm / Full-Stack Engineer | „I build the whole thing — from the pixel to the server.“ | „Ich baue das Ganze – vom Pixel bis zum Server.“ |
| Querschnitt | From interface to infrastructure. | „Every product has layers. I work on all of them.“ | „Jedes Produkt hat Schichten. Ich arbeite an allen.“ |
| Arbeit | Engineering ideas into working products. | „Things I've built and shipped.“ | „Gebaut und ausgeliefert.“ |
| Arbeitsweise | – | „Structure first. Ship small. Keep it running.“ | „Erst Struktur. Klein ausliefern. Am Laufen halten.“ |
| Kontakt | Start a conversation | „Got something that needs building?“ | „Haben Sie etwas, das gebaut werden soll?“ |

Die freigegebene Headline „I build structured digital systems.“ (R2-A) bleibt als Option; der Owner entscheidet in Phase 0.

---

## 5. Technik: Bibliotheken und Architektur

| Bibliothek | Lizenz | Größe (ca., gzip) | Einsatz bei uns |
| --- | --- | --- | --- |
| **GSAP 3.13+** mit ScrollTrigger, SplitText, Flip | „Standard No Charge“ von Webflow seit 30.04.2025: alle Plugins kommerziell kostenlos. Nicht OSI-Open-Source, ausgenommen sind Produkte, die mit Webflow konkurrieren. | Kern ~25 KB, ScrollTrigger ~12 KB, SplitText ~5 KB | **Ja.** Pins, Scrubbing, Querschnitt, Text-Scrub. Nur in Client-Inseln mit `@gsap/react` (`useGSAP` räumt auf). |
| **Lenis** | MIT | ~4 KB | **Ja**, auf Desktop mit feinem Zeiger, gekoppelt an `gsap.ticker`. |
| Motion (motion.dev) | MIT | 3–30 KB | Nein. Er würde GSAP doppeln; für Mikrointeraktionen reichen CSS und GSAP. |
| **OGL** | Unlicense | 10–25 KB | **Optional in Phase 8**: ein Bild-Shader für die Projektstrecke (Verzerrung bei Scroll-Geschwindigkeit). Per `next/dynamic` nach dem LCP, nicht auf Touch-Geräten. |
| Three.js / R3F | MIT | 150 KB+ | Nein auf der Site. Das 3D-Büro bleibt im Office. |
| Barba / Taxi | MIT | 3–7 KB | Nein, kollidieren mit dem Next-Router. Wir behalten Reacts `<ViewTransition>`. |
| Splitting.js | MIT | 1,5 KB | Nein, SplitText deckt das ab. |

Größen sind Erfahrungswerte und werden in Phase 1 mit dem Build gemessen. Die neuen Bibliotheken brauchen nach AGENTS.md einen belegten Nutzen. Der Beleg ist die Choreografie aus Abschnitt 3, die sich mit reinem CSS nicht zuverlässig bauen lässt: Pins mit Scrubbing über mehrere Elemente, wortweises Aufdecken und horizontales Scrubbing zusammen mit View Transitions.

### Architekturregeln für die Bewegung

- **Server Components bleiben Standard.** Animation sitzt in wenigen, kleinen Client-Inseln (`"use client"`) unter `src/features/home/ui/motion/`, die serverseitig gerenderten Inhalt nur umhüllen. Inhalte stehen immer vollständig im HTML.
- **Zwei Ebenen:** einfache Reveals bleiben CSS (`animation-timeline: view()`, keine Kosten); nur Choreografien (Anpinnen, Scrubben, Querschnitt, horizontale Strecke, Text-Scrub) laufen über die Bibliothek.
- **Ein Motion-Provider** im Layout der Site: startet Smooth Scroll, registriert Plugins einmal, räumt bei Seitenwechsel auf (`useGSAP`-Kontext bzw. `revert()`), arbeitet mit `<ViewTransition>` zusammen.
- **Reduced Motion:** Provider schaltet Smooth Scroll ab, alle Timelines springen auf den Endzustand; angepinnte Abschnitte werden normale, gestapelte Abschnitte.
- **Touch/mobil:** kein Smooth Scroll (native Trägheit), Pins nur wo sie auf kleinen Höhen funktionieren, horizontale Strecke wird natives Scroll-Snap.
- **Styling-Regel:** Bibliotheken setzen zur Laufzeit `transform`/`opacity` – das ist kein Inline-Styling im Sinne von AGENTS.md. Startzustände und alles Statische kommen weiterhin aus Tailwind und Tokens.
- **Budgets:** JS für Bewegung ≤ 45 KB gzip auf der Startseite, Lighthouse mobil ≥ 95, CLS 0, LCP ≤ 2,5 s, INP ≤ 200 ms. Animiert werden nur `transform`, `opacity`, `clip-path`, `filter` und Font-Achsen.

---

## 6. Umsetzungsplan

Jede Phase endet sichtbar auf `localhost:3100` (Owner schaut live zu), mit Typecheck und betroffenen Tests; `pnpm check` einmal vor dem Push. Neue Gestaltung gilt erst nach visueller Freigabe des Owners.

| Phase | Inhalt | Ergebnis / Abnahme |
| --- | --- | --- |
| **0 – Richtung** | Drei Moodboards als Prototyp-Seite unter `/lab` (nur lokal): Schrift A/B/C × zwei Akzentfarben, mit echtem Hero und einer Projektkarte. Texte-Entwürfe vorlegen. ADR „Bewegung mit GSAP + Lenis, neue Schrift und Akzentfarbe“ schreiben; Brief und `design-system`-Skill entsprechend ändern. | Owner wählt Schrift, Akzent, Texte. ADR angenommen. |
| **1 – Fundament** | Fonts einbinden (`next/font/local`, Teilmengen), Tokens (`--accent`, `--deep`, `--beat`, Display-Skala) in `globals.css`, Motion-Provider mit Lenis + GSAP/ScrollTrigger, Reduced-Motion-Schalter, Aufräumen bei Seitenwechsel. Noch keine neue Choreografie. | Seite sieht aus wie heute mit neuer Schrift/Farbe; Lighthouse ≥ 95; Tests grün. |
| **2 – Intro** | Neuer Hero: Name mit Schnittlinie, Font-Achsen reagieren auf den ersten Scroll, Satz mit Haltung, Übergang in Akt 2. Bestehender Rollen-Roll und Decode-Zeile werden geprüft und ggf. vereinfacht. | Ein einziger starker Moment in < 1,5 s, ohne Layout-Verschiebung. |
| **3 – Querschnitt** | Angepinnte Szene mit vier Schichten aus echten Daten (Screenshot, `technologies`, `contributions`). Mobil: vier gestapelte Karten. | Die Kernaussage ist ohne Text verständlich; Reduced Motion zeigt die vier Schichten statisch. |
| **4 – Arbeit** | Projektstrecke (Desktop horizontal gescrubbt, mobil Scroll-Snap), Bildöffnung per `clip-path`, Index darunter ohne Dopplung, Vorschau am Zeiger bleibt. | Jedes Projekt hat einen eigenen Moment; keine Dopplung. |
| **5 – Arbeitsweise, Gerade in Arbeit, Kontakt** | Text-Scrub (SplitText, Wörter), Kontakt-Finale mit Akzentfläche, Footer neu. Profil/Ausbildung auf `/about` umziehen und dort neu setzen. | Startseite ≤ 6 Akte; Kontakt als Höhepunkt. |
| **6 – Fallstudien** | Neue Vorlage mit angepinnter Steckbrief-Leiste, Kapiteln, Mini-Querschnitt, „Nächstes Projekt“ mit Übergang. Gilt für EN und DE. | Alle veröffentlichten Fallstudien in der neuen Vorlage. |
| **7 – Unterseiten** | `/projects`, `/about`, `/blog`, `/contact`, Recht, 404 in derselben Grammatik; 404 mit kleinem eigenem Moment. | Keine Seite fällt aus dem System. |
| **8 – Feinschliff** | Cursor-Ring mit Kontextzuständen („View“, „Drag“), Mikrointeraktionen an Links, Seitenwechsel mit Schnittlinie, optional ein Preloader nur beim ersten Besuch (< 1 s, überspringbar). | Jede Interaktion hat Rückmeldung. |
| **9 – Qualität und Einreichung** | Axe, Tastatur, Screenreader, 320–1920 px, beide Themes, Reduced Motion; Lighthouse/Feldwerte; OG-Bilder neu; Einreichung bei Awwwards, CSSDA und FWA erst nach Produktionsfreigabe. | Budgets aus Abschnitt 5 erfüllt; Owner gibt Produktion frei. |

### Variante C (falls Phase 0 keine neue Richtung freigibt)

Schrift und Palette bleiben, keine neue Bibliothek. Dann: Texte erneuern (A3), Akt-Dramaturgie mit reinem CSS (`animation-timeline: scroll()`/`view()` mit `position: sticky` für einfache Pins), Projekt-Dopplung entfernen, Fallstudien-Vorlage erneuern. Spürbar besser, aber ohne Querschnitt-Szene und Text-Scrub auf Award-Niveau.

---

## 7. Risiken

| Risiko | Gegenmaßnahme |
| --- | --- |
| Smooth Scroll stört Barrierefreiheit, Anker-Sprünge, Browser-Suche | Nur Desktop/Fine-Pointer, aus bei Reduced Motion, Anker über Lenis `scrollTo`, Tests für Skip-Link |
| Angepinnte Abschnitte + View Transitions + Next-Navigation erzeugen Geister-Trigger | Ein Provider, `ScrollTrigger.refresh()` nach Übergang, alle Kontexte beim Verlassen zurücksetzen |
| Performance sinkt durch JS und Fonts | Budgets in CI (Smoke + Lighthouse), Bibliothek nur dynamisch auf Seiten mit Choreografie |
| Gimmick statt Inhalt | Jede Bewegung muss eine Aussage tragen (Schichten, Reihenfolge, Fokus); Rest bleibt CSS-Reveal |
| Zu wenig Bildmaterial (nur ViralSync hat ein Cover) | Live-Auslieferungen als Vorschau nutzen (Spotlees, La Barberia, Atiye, CarXperts, Fluffy Strays laufen auf workers.dev); neue Screenshots nur nach Freigabe je Asset |
