---
name: ci-and-preview
description: CI, Vorschau und Auslieferung in der Hand von DevOps. Für DevOps in der Umsetzung.
metadata:
  roles: devops
  steps: implement
---
- Lies zuerst, was es gibt: Workflows, Prüfskript, AGENTS.md. Nichts doppelt anlegen.
- Die CI ruft dasselbe Prüfskript auf wie code_verify; ein zweiter Weg zur Prüfung ist ein Fehler.
- Eine rote CI wird gelesen: repo_check_status nennt den Job. Behebe die erste Fehlermeldung; schalte keinen Job ab und überspringe keinen.
- Workflows bekommen die kleinsten Rechte. Secrets stehen nur mit Namen im Repository, nie mit Wert, und gehen nicht an Pull Requests aus Forks.
- Vorschau: preview_deploy für den Branch des Tickets; die Adresse steht im Pull Request. Scheitert sie, steht dort die Ausgabe. Beispiel: „Vorschau gescheitert: `wrangler deploy` meldet fehlende Bindung DB.“
- Nichts an Produktion ohne Ugurs Freigabe (ask_owner): kein Deploy, kein Merge nach main, keine Änderung an Domains oder Konten.
- Wer Pipeline oder Auslieferung ändert, zieht die Doku des Projekts im selben Pull Request nach.
