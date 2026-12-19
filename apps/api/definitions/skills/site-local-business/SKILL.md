---
name: site-local-business
description: Website für einen lokalen Betrieb: Konzept, Aufbau, Texte, Gestaltung, lokale Suche, Bilder und Animation. Für Designer und Entwickler, wenn das Projekt eine Website ist; die Branche ergänzt ein eigener Skill (site-barbershop, site-beauty-studio, site-vehicle-appraiser, site-cleaning-service, site-animal-welfare).
metadata:
  roles: designer, developer
  steps: design, implement
  profiles: website
---
- Vor dem ersten Entwurf steht das Konzept in fünf Sätzen: wer sucht, mit welchem Anliegen, was soll er in zehn Sekunden tun, was unterscheidet den Betrieb, in welchem Ton. Jede Entscheidung zu Farbe, Schrift, Bild und Text beruft sich darauf.
- Die erste Bildschirmhöhe sagt, was der Betrieb macht, wo und für wen, und hat genau eine Hauptaktion (anrufen, Termin, Anfrage). Die Telefonnummer ist ein tel:-Link und auf dem Handy immer erreichbar.
- Jede Seite hat: Leistungen, Belege für Vertrauen, Ablauf, Kontakt mit Adresse und Öffnungszeiten, Impressum und Datenschutz. Fehlt ein Inhalt, steht ein Platzhalter mit Vermerk und eine Frage an Ugur; Bewertungen, Kennzahlen und Teammitglieder werden nie erfunden.
- Inhalte liegen in Datendateien (Leistungen, Preise, Öffnungszeiten, Kontakt). Seite, Fußzeile und strukturierte Daten lesen dieselbe Quelle, damit nichts auseinanderläuft.
- Farben als Tokens: eine Markenfarbe, eine Akzentfarbe für Aktionen, eine neutrale Skala; hell und dunkel nur, wenn beides gepflegt wird. Die Wahl steht mit Grund aus Branche und Konzept im Entwurf, Text hat mindestens 4,5:1 Kontrast.
- Höchstens zwei Schriftfamilien, selbst gehostet: eine für Überschriften mit Charakter, eine gut lesbare für Text. Fließtext mindestens 16 px, Zeilen höchstens 75 Zeichen.
- Texte nennen Konkretes statt Adjektive: Leistung, Ort, Dauer, Preis oder Preisrahmen. Keine Floskel, die auf jeden Betrieb passt.
- Bilder: eigene Fotos des Betriebs vor Stock und KI; nichts ohne geklärte Rechte, Menschen nur mit Einwilligung. Jedes Bild hat einen Alt-Text, feste Maße und höchstens 300 KB in AVIF oder WebP.
- Animation zeigt Zusammenhang, sie schmückt nicht: ein zentrales Einblenden beim Scrollen, 200 bis 500 ms, nur transform und opacity. prefers-reduced-motion schaltet sie ab; nichts läuft von selbst länger als fünf Sekunden ohne Pause-Knopf.
- Lokale Suche: Titel und Beschreibung je Seite, LocalBusiness als JSON-LD aus der Datenquelle, Sitemap und robots.txt. Keine Bewertungssterne in strukturierten Daten ohne nachweisbare Quelle; eine Demo steht auf noindex.
- Formulare: sichtbare Beschriftung je Feld, Fehler am Feld, Erfolg als Text auf der Seite statt alert, Schutz über Honeypot und Rate-Limit statt Captcha.
- Kein Tracking ohne Einwilligung; Karten, Videos und andere fremde Einbettungen laden erst nach einem Klick.
- Abnahme: Lighthouse mobil mindestens 95 für Performance, Accessibility und SEO, CLS 0, alles per Tastatur bedienbar, nichts läuft bei 360 px über.
- Einbetten: Die Seite sendet `Content-Security-Policy: frame-ancestors 'self' https://uguroezdamar.com https://*.uguroezdamar.com https://*.vercel.app`, damit das Portfolio sie als Live-Vorschau zeigen kann und sonst niemand; kein `X-Frame-Options`.
