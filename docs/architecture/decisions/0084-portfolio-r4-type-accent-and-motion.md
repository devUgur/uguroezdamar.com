# ADR 0084: Portfolio R4 – neue Schrift, ein Akzent und Bewegung mit GSAP und Lenis

- **Status:** angenommen am 18.12.2026 (Owner wählte auf `/lab` Variante A mit Signal-Zinnober); Phase 1 gebaut
- **Datum:** 18.12.2026
- **Beteiligte:** Projektverantwortlicher
- **Ändert:** [R2-Designbrief](../../product/r2-design-brief.md) (Schriften, Palette, „Bewegung ohne Animationsbibliothek“) und den Skill `.claude/skills/design-system`
- **Anlass:** [R4-Plan](../../product/portfolio-r4-award-plan.md), Audit-Befunde A1, A4, A5 und A6

## Anlass

Die Site soll ein Portfolio auf Award-Niveau werden. Der R4-Plan zeigt drei Lücken, die das geltende System nicht schließen kann:

- Das Schrift-Trio Playfair, Inter und JetBrains Mono ist die verbreitetste „Editorial“-Kombination.
- Es gibt keine Akzentfarbe.
- Mit reinem CSS lassen sich angepinnte, gescrubbte Szenen über mehrere Elemente nicht zuverlässig bauen, und auch kein wortweises Aufdecken.

Das sind aber die Muster, die bei den ausgezeichneten Portfolios 2023–2026 fast immer vorkommen.

## Entscheidung

1. **Schrift:** Fraunces (variabel mit `wght`, `SOFT` und `WONK`) für Display, Mona Sans für Text, JetBrains Mono bleibt. Alle drei stehen unter SIL OFL 1.1 und werden selbst gehostet. Die Achsen tragen die kinetische Schrift ohne WebGL. Verglichen wurde das auf `/lab` mit Playfair/Mona/Geist Mono und Bricolage/Inter/Martian Mono.
2. **Farbe:** Papier `#F4F1EB` und Tinte `#121212` bleiben. Dazu kommt genau ein Akzent, Signal-Zinnober, als Token `--signal`; Ultramarin wurde verworfen. Er ist für Linien, Fokus, große Schrift und die Kontaktfläche gedacht, nicht für Fließtext. Optional bekommt jedes Projekt später seinen eigenen Akzent in der MDX.
3. **Bewegung:** GSAP 3.13+ (ScrollTrigger, SplitText, Flip) und Lenis kommen als Abhängigkeiten der Site dazu. Sie laufen nur in kleinen Client-Inseln, dahinter steht ein einziger Motion-Provider. Einfache Reveals bleiben CSS, Seitenübergänge bleiben Reacts `<ViewTransition>`.
4. **Grenzen:** im ersten Laden höchstens 45 KB gzip JavaScript für Bewegung (die Bibliotheken kommen nachgeladen), Lighthouse mobil ≥ 95, CLS 0, LCP ≤ 2,5 s. Bei Reduced Motion gibt es kein Smooth Scroll und keine Pins, der Endzustand steht sofort. Auf Touch-Geräten bleibt der native Scroll.

## Abwägung

- **GSAP-Lizenz:** Seit 30.04.2025 gilt Webflows „Standard No Charge“-Lizenz, alle Plugins sind kommerziell kostenlos. Sie ist keine OSI-Open-Source-Lizenz und schließt Produkte aus, die mit Webflow konkurrieren. Ein persönliches Portfolio fällt nicht darunter.
- **Motion (motion.dev, MIT)** wäre die React-nähere Wahl. Es hat aber kein SplitText und schwächere Pins. Beide parallel einzusetzen wäre doppelt.
- **Reines CSS (Variante C im Plan):** keine neue Abhängigkeit, aber ohne die Querschnitt-Szene und ohne wortweises Aufdecken.
- **Dateigröße:** Fraunces mit allen Achsen hat 121 KB (Latin), Mona Sans 98 KB. Vor Phase 1 werden die Schriften auf die genutzten Achsen und Zeichen reduziert, sonst ist das LCP-Budget nicht zu halten.

## Folgen

- Brief, Skill `design-system` und `apps/site/app/fonts/README.md` werden im selben Commit angepasst.
- `/lab` und `src/features/lab` werden nach Phase 1 entfernt.
- In Phase 1 wird nur das Fundament gebaut: Fonts, Tokens und der Motion-Provider. Die neue Choreografie kommt ab Phase 2.

## Umsetzung (Phase 1, 18.12.2026)

- Fraunces wird mit `wght` 300–900, `SOFT` und `WONK` ausgeliefert, die optische Größe ist auf 96 festgelegt (61 KB statt 121 KB). Mona Sans hat nur `wght` 400–700 (31 KB statt 98 KB). Beide wurden mit fontTools auf Latin, Deutsch und die Satzzeichen der Site zugeschnitten.
- Der Akzent heißt `--signal` und ist in Tailwind als `signal` verfügbar. Das bestehende `--accent` bleibt das neutrale Grau von shadcn.
- `MotionProvider` in beiden Marketing-Layouts: Lenis am Ticker von GSAP, ScrollTrigger registriert, `refresh()` nach jedem Routenwechsel.
- GSAP 3.15.1 und Lenis 1.3.31. Gemessen ergeben gsap, ScrollTrigger und lenis zusammen 53 KB gzip, mehr als das Budget von 45 KB. Deshalb lädt `load-motion.ts` sie erst nach der Hydration und nur einmal; der erste Ladevorgang und der LCP tragen sie nicht. `@gsap/react` wird dafür nicht gebraucht.

## Phase 2 (18.12.2026)

`KineticName` (Startseite) bewegt die Achsen von Fraunces: Scrollt das Intro aus dem Bild, gehen Stärke 400 → 300, SOFT 0 → 100 und WONK 0 → 1. Der Zeiger allein schiebt bis zu 35 % davon. Alle drei Kopien des Namens (Hälften und Konstruktionszeichnung) bekommen dieselben Werte. Die Insel startet erst nach dem Einstieg (2,4 s), nur bei feinem Zeiger und ohne Reduced Motion.

## Phase 4 (18.12.2026)

Die Arbeitsstrecke (`Work`, `WorkPanel`, `WorkStripMotion`) zeigt die hervorgehobenen Projekte, danach eine Karte zu allen Projekten. Breite Bildschirme ohne Reduced Motion: Die Insel misst, wie weit die Strecke über den Bildschirm reicht, setzt daraus die Höhe des Abschnitts (`--work-run`) und schiebt die Strecke im per CSS angehefteten Bühnenbereich seitwärts. Bild und Text jedes Projekts öffnen sich beim Ankommen (`containerAnimation`), Zähler und Haarlinie folgen. Kein Pin und kein Snap von ScrollTrigger: Das Anheften übernimmt `position: sticky`, damit Übergänge mit `transform` nichts verschieben und Lenis nicht gegen ein Einrasten arbeitet. Ohne die Insel ist die Strecke auf Touch eine wischbare Reihe mit Scroll-Snap und auf breiten Bildschirmen eine Liste. Der Index darunter zeigt nur noch Projekte, die oben nicht stehen.

## Phase 5, Footer und Profil (18.12.2026)

Der Footer (`SiteFooter`) endet jede Seite mit drei Linkspalten und dem Namen in Fraunces über die volle Breite; die Schnittlinie in `signal` zieht sich beim Hineinscrollen per CSS (`animation-timeline: view()`) hindurch, ohne JavaScript. `/about` und `/education` setzen Stationen als Zeilen mit den Jahren in Fraunces; die Arbeitsbereiche (`Capabilities`) stehen jetzt auf `/about` statt auf der Startseite, und jede dieser Seiten endet mit einem großen Weiterlesen-Link (`NextPage`).

## Phase 6, Fallstudien (18.12.2026)

Die Vorlage liegt im Feature `case-study` und gilt für EN und DE: Titel in Fraunces über die Seitenbreite, Bild bzw. Live-Auslieferung, daneben die Steckbrief-Leiste (Rolle, Zeitraum, Status, Stack, Links), die auf breiten Bildschirmen beim Lesen stehen bleibt und die Kapitel verlinkt. Kapitel sind die `##`-Überschriften der MDX; `MdxHeading2` gibt ihnen Anker, `chapters()` liest dieselben Anker aus dem Quelltext, `ChapterNav` markiert das gelesene Kapitel (IntersectionObserver, ohne Bibliothek). Der Querschnitt im Kleinen ordnet nur die im Frontmatter genannten Technologien Schichten zu (`src/content/layers.ts`). Am Ende steht das nächste Projekt der Liste; Titel und Bild tragen dieselben View-Transition-Namen wie auf seiner Seite.

## Phase 7, Unterseiten (18.12.2026)

`PageIntro` setzt den Titel jeder Unterseite groß in Fraunces, darunter die Schnittlinie in `signal`, die beim Laden einmal durchläuft (nur ohne Reduced Motion), und den Einleitungssatz eingerückt. `/projects` nutzt dieselben Panels wie die Projektstrecke (`ProjectPanel`, aus `home` nach `src/components/public` verschoben), Artikel stehen als Zeilen, `/contact` zeigt die Angaben in der Faktenspalte der Fallstudien. Die 404-Seite (beide Sprachen und das globale Not-found-Dokument) zeigt die Zahl oben gebaut und unten nur als Konstruktionszeichnung, getrennt durch die Schnittlinie. Impressum und Datenschutz übernehmen den neuen Seitenkopf, ihr Text bleibt unverändert.

## Phase 8, Feinschliff (19.12.2026)

Der Cursor-Ring (`CursorHalo`) kennt vier Zustände: in Ruhe eine kleine Scheibe, über Links und Knöpfen ein offener, größerer Ring, über Flächen mit `data-cursor="<Beschriftung>"` eine Scheibe in `signal` mit Beschriftung („Ansehen“ über Projekt-Panels, „Öffnen“ über dem nächsten Projekt), über Textfeldern verschwindet er. Ein Druck staucht ihn kurz. Er bleibt eine Zugabe: nur mit Maus und ohne Reduced Motion, der System-Zeiger bleibt sichtbar. Ein Zustand „Ziehen“ entfällt, weil die Site nichts zum Ziehen hat.

Unterstreichungen (`.link-underline`) zeichnen sich von links ein und laufen nach rechts aus, auch bei Tastaturfokus. Jede Seite steckt jetzt in `PageTransition`. Links in Kopf, Fuß und Logo tragen den neuen Typ `nav-lateral`: Die alte Seite blendet aus, die neue steigt leicht auf. Bei jedem typisierten Wechsel läuft die Schnittlinie einmal unter dem Kopf durch. Sie ist die untere Kante der View-Transition-Gruppe `site-header` und braucht kein eigenes Element. Browser ohne `:active-view-transition-type()` wechseln ohne Linie. Mit Reduced Motion bleibt nur das Überblenden.

Auf den Preloader wird verzichtet. Die Startseite hat mit dem Namen schon ihren Auftakt, und ein Preloader kostet Zeit bis zum ersten Inhalt.
