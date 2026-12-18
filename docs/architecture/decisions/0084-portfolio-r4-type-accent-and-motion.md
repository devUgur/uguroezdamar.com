# ADR 0084: Portfolio R4 – neue Schrift, ein Akzent und Bewegung mit GSAP und Lenis

- **Status:** vorgeschlagen am 18.12.2026, wartet auf die Wahl des Owners auf `/lab`
- **Datum:** 18.12.2026
- **Beteiligte:** Projektverantwortlicher
- **Ändert nach Annahme:** [R2-Designbrief](../../product/r2-design-brief.md) (Schriften, Palette, „Bewegung ohne Animationsbibliothek“) und den Skill `.claude/skills/design-system`
- **Anlass:** [R4-Plan](../../product/portfolio-r4-award-plan.md), Audit-Befunde A1, A4, A5 und A6

## Anlass

Die Site soll ein Portfolio auf Award-Niveau werden. Der R4-Plan zeigt drei Lücken, die das geltende System nicht schließen kann:

- Das Schrift-Trio Playfair, Inter und JetBrains Mono ist die verbreitetste „Editorial“-Kombination.
- Es gibt keine Akzentfarbe.
- Mit reinem CSS lassen sich angepinnte, gescrubbte Szenen über mehrere Elemente nicht zuverlässig bauen, und auch kein wortweises Aufdecken.

Das sind aber die Muster, die bei den ausgezeichneten Portfolios 2023–2026 fast immer vorkommen.

## Entscheidung (Vorschlag)

1. **Schrift:** Der Owner wählt auf `/lab` (nur lokal) eine von drei freien Kombinationen. Alle stehen unter SIL OFL 1.1 und werden selbst gehostet. Empfohlen ist A: Fraunces (variabel mit `opsz`, `wght`, `SOFT` und `WONK`) für Display, Mona Sans (`wght`, `wdth`) für Text, JetBrains Mono bleibt. Die Achsen tragen die kinetische Schrift ohne WebGL.
2. **Farbe:** Papier `#F4F1EB` und Tinte `#121212` bleiben. Dazu kommt genau ein Akzent als Token `--accent-signal`; die Wahl fällt zwischen Signal-Zinnober und Ultramarin. Er ist für Linien, Fokus, große Schrift und die Kontaktfläche gedacht, nicht für Fließtext. Optional bekommt jedes Projekt seinen eigenen Akzent in der MDX.
3. **Bewegung:** GSAP 3.13+ (ScrollTrigger, SplitText, Flip) und Lenis kommen als Abhängigkeiten der Site dazu. Sie laufen nur in kleinen Client-Inseln, dahinter steht ein einziger Motion-Provider. Einfache Reveals bleiben CSS, Seitenübergänge bleiben Reacts `<ViewTransition>`.
4. **Grenzen:** höchstens 45 KB gzip JavaScript für Bewegung auf der Startseite, Lighthouse mobil ≥ 95, CLS 0, LCP ≤ 2,5 s. Bei Reduced Motion gibt es kein Smooth Scroll und keine Pins, der Endzustand steht sofort. Auf Touch-Geräten bleibt der native Scroll.

## Abwägung

- **GSAP-Lizenz:** Seit 30.04.2025 gilt Webflows „Standard No Charge“-Lizenz, alle Plugins sind kommerziell kostenlos. Sie ist keine OSI-Open-Source-Lizenz und schließt Produkte aus, die mit Webflow konkurrieren. Ein persönliches Portfolio fällt nicht darunter.
- **Motion (motion.dev, MIT)** wäre die React-nähere Wahl. Es hat aber kein SplitText und schwächere Pins. Beide parallel einzusetzen wäre doppelt.
- **Reines CSS (Variante C im Plan):** keine neue Abhängigkeit, aber ohne die Querschnitt-Szene und ohne wortweises Aufdecken.
- **Dateigröße:** Fraunces mit allen Achsen hat 121 KB (Latin), Mona Sans 98 KB. Vor Phase 1 werden die Schriften auf die genutzten Achsen und Zeichen reduziert, sonst ist das LCP-Budget nicht zu halten.

## Folgen nach Annahme

- Brief, Skill `design-system` und `apps/site/app/fonts/README.md` werden im selben Commit angepasst.
- `/lab` und `src/features/lab` werden nach Phase 1 entfernt.
- In Phase 1 wird nur das Fundament gebaut: Fonts, Tokens und der Motion-Provider. Die neue Choreografie kommt ab Phase 2.
