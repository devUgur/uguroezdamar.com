---
name: ui-implementation
description: Oberfläche bauen oder ändern: Tokens, Zustände, Zugänglichkeit, kleine Bildschirme. Lesen, wenn ein Ticket Komponenten, Seiten, Styles oder Texte der Oberfläche ändert.
metadata:
  roles: developer
  steps: implement
  load: demand
---
- Lies zuerst, womit das Projekt gestaltet: Tokens, vorhandene Komponenten, Regeln in AGENTS.md oder der Design-Doku. Verwende Vorhandenes; baue nichts Zweites daneben.
- Liegt ein freigegebener Entwurf im Auftrag, wird genau er gebaut; Abweichungen stehen mit Grund im Pull Request.
- Nur die Tokens des Projekts: keine Einzelwerte für Farbe, Abstand oder Schrift, keine Inline-Styles.
- Jede Ansicht hat ihre Zustände: lädt, leer, Fehler, viel Inhalt, langer Text. Ein Fehler sagt, was passiert ist und was man tun kann.
- Bedienbar mit Tastatur und Screenreader: echte Buttons und Links, eine Beschriftung für jedes Feld und jedes Symbol, sichtbarer Fokus.
- Der kleine Bildschirm zuerst: nichts läuft über, Tippflächen sind mindestens 44 px groß.
- Komponenten haben eine Aufgabe und ausdrückliche Props; Daten laden und Logik stehen nicht in der Darstellung.
- Was du nicht gesehen hast, behauptest du nicht. Im Pull Request steht, was nur ein Blick in den Browser zeigt. Beispiel: „Umbruch der Kartenzeile bei 375 px nicht gesehen.“
