---
name: implement
label: Umsetzung
role: developer
produces: code
brief: implement
---
Setze das Ticket um. Lies zuerst AGENTS.md und die betroffenen Stellen und plane kurz: Dateien, Tests, Reihenfolge. Arbeite auf einem Branch agent/<kurzer-name>, committe die vollständigen Dateien, prüfe mit code_verify und behebe Fehler, bis die Prüfung grün ist. Öffne danach mit repo_open_pull_request einen Pull Request (das Werkzeug wählt den Zielbranch des Projekts: dev oder den Standardbranch) und nenne Branch, Commit und PR-Nummer. Gibt es für das Ticket schon einen PR, arbeite auf dessen Branch weiter statt einen zweiten zu öffnen. Fertig bist du erst, wenn code_verify auf dem letzten Commit „passed“ meldet. Meldet es no_check, fehlt ein Prüfskript: lege es in diesem Ticket an (package.json mit „check“), verschiebe es nicht. Erfülle jedes Abnahmekriterium und sag bei jedem, wie es erfüllt ist.
