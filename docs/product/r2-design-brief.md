# R2-A — Editorial Engineering

> **Stand 21.10.2026:** Der Owner hat A1 (originales Logo, Header, dreizeilige Serif-Hero, Footer und lokal draft-markierte ViralSync-Beispielkarte) visuell freigegeben. Die Nachweise liegen unter [R2-A1](evidence/r2-a1/README.md). A2.1 schlägt für Review ein konsistentes, rechteckiges Editorial-System auf Startseite, Projekten, Blog, Profil, Ausbildung und Recht vor; diese Implementierung ist noch nicht visuell freigegeben. Die Freigabe gilt nicht für eine Veröffentlichung von ViralSync oder für einen Produktions-Promote.

## Zweck und Zielgruppen

Die Startseite soll Recruiter, technische Kolleginnen und Kollegen sowie mögliche Auftraggeber schnell zu veröffentlichten Projekten und Kontakt führen. Diese Gruppen beschreiben Zielgruppen, keine bestätigten Anfragen, Kunden oder Verfügbarkeiten.

## Bestätigte Fakten und öffentliche Copy

Bestätigte Fakten für diese Iteration: Ugur Özdamar, Software-/Full-Stack-Entwickler, Dortmund. Karriere-, Profil- und Bildungsangaben erscheinen nur, wenn sie im CMS veröffentlicht sind. Es werden keine Abschlüsse, Kunden, Erfolge, Verfügbarkeiten, Kennzahlen oder Projektdetails ergänzt, die nicht belegt und freigegeben sind.

Die Startseite verwendet seit R2-A.1 (A1) diese Copy:

- Headline: “I build structured digital systems.” (aus der ursprünglichen Website übernommen)
- Metazeile: “Full-stack developer — Dortmund, Germany”
- Beschreibung: “I design and build web applications end to end: React and TypeScript interfaces, the APIs and data models behind them, and the deployment that keeps them running.”
- Aktionen: “View projects” und “Get in touch”

Die R2-A-Headline “From interface to infrastructure.” wurde vom Owner nicht freigegeben und ist ersetzt.

Der Auftritt ist in dieser Iteration englischsprachig. Eine Übersetzung wird nicht zugesagt.

## Informationsarchitektur

| Route / Abschnitt | Aufgabe |
| --- | --- |
| `/` | Positionierung, bis zu drei veröffentlichte ausgewählte Projekte, Profil/Karriere, Ausbildung, Kontakt |
| `#work` | kurze, textbasierte Auswahl veröffentlichter, hervorgehobener CMS-Projekte |
| `/projects` | kanonischer Katalog aller öffentlichen Projekte |
| `/projects/[slug]` | Projektdetail |
| `/work` | dauerhafte Weiterleitung auf `/projects` |
| `/work/[slug]` | dauerhafte Weiterleitung auf `/projects/[slug]` |
| `/about`, `/education`, `/blog`, `/contact` | bestehende Inhalts- und Kontaktseiten |
| `/imprint`, `/privacy` | rechtliche Seiten; Inhalte bleiben Release-Blocker bis Betreiberangaben bestätigt sind |

## Gestaltung und Tokens

- Bestehende neutrale Farben bleiben erhalten: Hintergrund `#F4F1EB`, Oberfläche `#EAE6DF`, Ink `#121212`; im dunklen Theme Hintergrund `#121212`, Oberfläche `#1A1A1A`, Text `#F2F2F2`.
- Seit R4 Phase 1 ([ADR 0084](../architecture/decisions/0084-portfolio-r4-type-accent-and-motion.md), 18.12.2026): **Fraunces** prägt Überschriften, **Mona Sans** den Fließtext, JetBrains Mono kleine Metadaten. Beide neuen Familien stehen unter OFL, sind variabel und auf die Zeichen der Site zugeschnitten. Fraunces mit `wght` 300–900, `SOFT` und `WONK`, die optische Größe ist auf 96 festgelegt (61 KB). Mona Sans hat `wght` 400–700 (31 KB). Die Dateien liegen unter `apps/site/app/fonts/` und werden über `next/font/local` geladen, ohne externe Font-Verbindung. Die Ersatzschriften sind metrisch angepasst (`adjustFontFallback`), damit der Wechsel keinen Text verschiebt. Davor galten Playfair Display und Inter.
- Akzent: genau einer, Signal-Zinnober (`--signal`, hell `oklch(0.6 0.21 33)`, dunkel `oklch(0.7 0.19 35)`, Tailwind `text-signal`, `bg-signal`, `border-signal`). Er ist für Linien, Fokus, große Schrift und die Kontaktfläche gedacht, nie für Fließtext auf Papier.
- Fluid Typografie mit `clamp()`, ein responsives 12-Spalten-Raster ab Desktop, Seitenränder über `.site-container`, Abschnitte über `.site-section` und feine Token-Rahmen strukturieren den Inhalt.
- Keine Stock-Fotos, dekorativen Verläufe oder erfundenen Produkt-Screens. Echte Produkt-Screenshots bzw. Outputs aus dokumentierten synthetischen Demo-Szenarien sind möglich, wenn Herkunft und Preview-/Veröffentlichungsfreigabe pro Asset dokumentiert sind. Ohne freigegebene Medien bleiben Projektteaser textbasiert.
- Projekt-Cover deklarieren in ihrer validierten MDX-Metadatenstruktur `frame: browser | mobile | none`. Die Quelle des Assets entscheidet: `browser` zeigt eine schlichte Browser-Chrome mit neutralen Fensterpunkten und ohne erfundene URL, `mobile` eine responsive Hochformat-Gerätesilhouette, `none` das unveränderte Bild. Das gemeinsame `ProjectCover` rendert diese Auswahl in Projektkarten, Featured-Karten und englischen/deutschen Detailseiten; Alt-Text, Caption, Next-Image-Ladeverhalten und reduzierte Bewegung bleiben erhalten. ViralSyncs 16:9-Kalender ist `browser`; Video Labs synthetisches Storyboard bleibt `none`. `mobile` ist für künftig freigegebene Portrait-Screenshots vorgesehen und darf keine Desktop-Medien umetikettieren.
- Bewegung ist dekorativ; `prefers-reduced-motion` reduziert Animationen und Übergänge.
- Der R3-Mausring ist rein dekorativ, lässt den nativen Cursor sichtbar und nutzt `mix-blend-mode: difference`, damit seine Fläche die Farben darunter invertiert. Für Browser ohne diese Unterstützung bleibt die dezente Outline erhalten. Bei Touch sowie `prefers-reduced-motion` wird der Ring nicht angezeigt.

### Bewegung (Stand 17.12.2026, noch nicht visuell freigegeben)

Einfache Bewegung entsteht ohne Bibliothek: CSS mit scrollgesteuerten Animationen (`animation-timeline: view()`, seit Firefox 159 Baseline) und Reacts `<ViewTransition>` (stabil seit React 19.3, in Next 16.4 ohne Flag). Alles läuft nur bei `prefers-reduced-motion: no-preference`; animiert werden nur `transform`, `opacity`, `filter`, `clip-path` und Font-Achsen. Seit ADR 0084 übernehmen GSAP (ScrollTrigger, SplitText, Flip) und Lenis die Choreografien: Pins, Scrubbing und wortweises Aufdecken. Sie laufen über einen einzigen `MotionProvider` (`apps/site/src/components/public/motion/`) und werden erst nach der Hydration geladen (`load-motion.ts`). Auf der Startseite bewegt `KineticName` beim Scrollen und mit dem Zeiger die Achsen von Fraunces im Namen. Smooth Scroll gibt es nur bei feinem Zeiger und ohne Reduced Motion.

- Hero (Intro, R4 Phase 3, 18.12.2026): Leitidee „was hinter der Oberfläche steckt“. Beim Laden entsteht der Name zuerst als Konstruktionszeichnung (Versal-, x-Höhe, Grundlinie, Maßlinien mit live gemessenen Werten), dann druckt ein Druckkopf in der Akzentfarbe den fertigen Namen darüber; danach folgen Satz und Aktionen (ca. 2,3 s). Beim Weiterscrollen wird der Name wieder zur Kontur. Mit der Maus zeigt eine Lupe die Zeichnung deckungsgleich unter dem Namen, das 12-Spalten-Raster und die echten Komponenten der Seite mit Namen und gemessener Größe (`data-spec`). Der Schalter „Blaupause“ und die Taste B legen das für die ganze Startseite offen, auch für Touch und Tastatur. Danach zerlegt ein angepinnter Querschnitt (ab md, sonst stehend) das erste ausgewählte Projekt mit Cover als Explosionszeichnung in Oberfläche, Komponenten, API & Daten und Auslieferung: Montageachsen, Datenpakete für Anfrage und Antwort, eine Pipeline (commit, test, build, deploy, run), eine Tiefenanzeige, je Schicht die Technologien aus der MDX. Reines CSS (scroll-driven animations, sticky) plus eine kleine Client-Insel für Lupe und Maße; Screenreader lesen eine normale Überschrift, Zeichnung und Beschriftungen sind Dekoration; ohne Bewegung erscheint sofort der Endzustand.
- Abschnitte, Karten und Listen steigen beim Eintritt in den Viewport auf; Projektbilder öffnen sich dabei aus einem leicht eingerückten Rahmen. Die drei Spalten der Arbeitsbereiche folgen einander.
- Seitenwechsel: Titel und Bild eines Projekts wandern von der Karte in die Fallstudie (`share="morph"`). Links in die Tiefe tragen `nav-forward`, der Rückweg `nav-back`; der Inhalt gleitet 48 px in Richtung der Navigation, der Header bleibt stehen. Zurück-Taste und Neuladen wechseln ohne Animation. Bei reduzierter Bewegung bleibt nur eine Überblendung.
- Projektindex auf der Startseite: unter den ausgewählten Karten jedes Projekt als eine Zeile (Nummer, Titel, Kategorie, Zeitraum), ohne Linien dazwischen; unter der Zeile am Zeiger zeichnet sich eine Haarlinie. Mit der Maus treten die anderen Zeilen zurück und eine Vorschau folgt dem Zeiger: die laufende Auslieferung des Projekts im Browserrahmen (geladen erst, wenn die Maus die Liste erreicht, eingeblendet über dem Cover), sonst das Cover-Bild, sonst der Name als Schrift, nie ein erfundenes Bild. Touch und Tastatur bekommen die schlichte Liste.
- Abschnitte und Seiteneinleitungen haben keine Trennlinie mehr; sie gliedern sich über Abstand und das dunkle Band der Arbeitsbereiche.
- Reihenfolge der Projekte (17.12.2026): ViralSync, Product Placement Platform, Spotlees, La Barberia, Atiye, CarXperts, Fluffy Strays, Video Lab. Hervorgehoben sind die ersten vier (Entwürfe nur lokal und in Vorschauen). Video Lab hat kein Cover mehr, weil das Storyboard nicht die App zeigt.
- Kontakt: Die große Headline ist selbst der Link; ihre Unterstreichung zeichnet sich bei Hover und Fokus von links, auf Touch-Geräten ist sie immer sichtbar. Darunter Standort, Ortszeit in Dortmund (clientseitig, nach der Hydration) und GitHub.

## Komponenten- und Inhaltsregeln

- Das Logo ist das SVG aus `apps/site/app/icon.svg` (zugleich Favicon); `BrandMark` bildet es inline ab und wird per Test gegen die Datei geprüft. Ein Text-Monogramm ist kein Ersatz.
- Hauptnavigation: Projects, About, Contact — identisch auf Desktop und mobil. Footer: Contact, Imprint, Privacy.
- Marken- und Seitennavigation leben unter `apps/site/src/features/navigation`; `packages/ui` enthält app-neutrale UI-Primitives und Theme-Bausteine.
- Seiten, CMS-Abfragen und redaktionelle Homepage-Abschnitte sind Server Components. Nur Navigation, Theme-Wechsel und tatsächlich interaktive Formulare benötigen Client Components.
- Die Homepage liest ausschließlich öffentliche CMS-Projekte. Gezeigt werden Titel, veröffentlichte Kurzbeschreibung, vorhandene Jahresangaben und eingetragene Technologien. Das Datenmodell enthält kein belastbares Rollenfeld; Tags werden deshalb nicht als persönliche Rolle ausgegeben.
- Ein fehlender veröffentlichter Featured-Eintrag ergibt einen klaren leeren Zustand. Ein Platzhalterprojekt, Favicon oder erfundener Screenshot ist kein Fallback.
- Interaktive Ziele brauchen Tastaturfokus, Touch-Flächen und sinnvolle Linktexte. Skip-Link, mobiles Menü, Escape-Verhalten, Routenabschluss und Theme-Umschaltung bleiben erhalten.

## R2-A-Abnahme

Die responsive Prüfung umfasst 320, 375, 768, 1024, 1440 und 1920 px in hellem und dunklem Theme. Browser-Smoke, Screenshots, Axe und Tastaturprüfung sind vor Merge zu dokumentieren; ein Axe-Ergebnis allein ersetzt keine manuelle Prüfung. Die rechtliche und betriebliche Produktionsfreigabe bleibt von R2-A getrennt.

## Einheitliche öffentliche Seiten (A2)

Alle öffentlichen Routen verwenden dieselbe Seiten-Grammatik: konsistenter `.site-container`, ein sichtbarer H1-Titel, ein optionaler kurzer Vorspann, eine zurückhaltende Mono-Eyebrow, Token-Rahmen und eine gemeinsame vertikale Rhythmik. Die warme Neutralpalette bleibt, Schrift und Akzent folgen ADR 0084. A2.1 nutzt fein gerahmte, rechteckige Flächen für Projekt-/Blogkarten und Legal-Hinweise; erfundene Medien und dekorative Verläufe bleiben ausgeschlossen.

- Startseite und `/projects` verwenden `ProjectCard` als gemeinsame Projektpräsentation. Die Startseite stapelt die ausgewählten Projekte auf schmalen und mittleren Viewports und wechselt erst bei ausreichender Breite zur Zweispaltenansicht. Aktionen bleiben am Kartenende ausgerichtet; Kartentitel folgen der jeweiligen Überschriftenebene. Optionale Daten und freigegebene Medien erscheinen nur, wenn sie vorhanden sind.
- Projektkarten (Stand 17.12.2026, noch nicht visuell freigegeben): kein Kasten um die Karte. Jedes Bild steht auf einer gleich proportionierten Bühne (3:2, Oberflächenton, feiner Rahmen) wie ein Abzug auf einem Passepartout: ganz, in eigenen Proportionen, nie beschnitten. Ohne freigegebenes Bild zeigt die Bühne den Projektnamen als Serif-Schrift auf dem Linienraster, kein Ersatzbild. Bildunterschriften stehen nur in der Fallstudie; in der Liste markiert ein kleines „Live“ eine laufende Auslieferung. Darunter Metazeile (Nummer, Kategorie, Zeitraum, Entwurf) über einer Haarlinie, Titel, höchstens drei Zeilen Beschreibung, Stack in Mono. Der Titel-Link deckt die ganze Karte ab; externe Links bleiben eigene Ziele, der Fokus umrahmt die Karte.
- Projekt- und Blogdetails nutzen die gemeinsame `ArticleShell`-Typografie. MDX-Prosa, Listen, Links, Blockzitate und Code orientieren sich an den Theme-Tokens und bleiben in Dark Mode lesbar.
- About, Education, Contact, Blog und Legal teilen dieselbe Seiteneinleitung und Inhaltsbreite, behalten aber ihre notwendigen Routenspezifika und Interaktionen.
- Leere Kataloge bleiben kompakt und ehrlich. Legal-Platzhalter werden sichtbar nicht als gültiger Rechtstext ausgegeben; vor Release sind die Tatsachen durch den Betreiber zu bestätigen.
- Drafts sind lokal und in Deployment-Protected Vercel-Previews sichtbar, werden nicht indexiert und geben keine externen Links aus. A1-Visuelfreigabe ändert diese Inhaltsgrenze nicht.
- Die lokalen und geschützten Vercel-Previews sollen für die Drafts ViralSync und Video Lab source-reviewed 16:9-Cover zeigen. In Produktion werden ihre Seiten und Karten weiterhin durch den Draft-Filter ausgeschlossen. Die Cover-Dateien liegen unter `public/` und sind deshalb selbst öffentlich abrufbare statische Assets; es dürfen dort ausschließlich die im Import-/Live-Plan dokumentierten, synthetischen und für Preview freigegebenen Bilder liegen. Sie sind keine Freigabe, das jeweilige Projekt oder dessen private Repository-URL zu veröffentlichen.

Die app-spezifischen, featureübergreifend genutzten Präsentationsbausteine `PageIntro`, `ArticleShell` und `ProjectCard` liegen in `apps/site/src/components/public/`. Feature-Ordner bleiben voneinander unabhängig; Home und Projektkatalog konsumieren dieselbe öffentliche Projektkarte.

Rollout: A1 visuell freigegeben; A2 Basis umgesetzt; A2.1 ist der aktuelle Design-PR-Stand. Vor Merge steht die Browserprüfung bei 375/768/1440 px in beiden Themes sowie Fokus, mobiles Menü und Reduced Motion aus. Die Rechtsseiten sind technische Entwürfe mit Betreiber-Gates und keine final freigegebenen Rechtstexte. Die Implementierung allein bestätigt weder Browser-QA noch Produktionsfreigabe.
