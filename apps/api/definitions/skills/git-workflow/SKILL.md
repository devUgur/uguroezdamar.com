---
name: git-workflow
description: Branches, Commits und Pull Requests der Agenten. Für jede Rolle, die committet, in der Umsetzung.
metadata:
  roles: developer, chef
  steps: implement
---
- Ein Branch je Ticket: agent/<kurzer-name>; nie auf main, nie auf einen fremden Branch.
- Kleine Commits mit Nachricht im Imperativ, die sagt, was und warum; keine Formatierungsänderungen an fremden Stellen.
- Gibt es für das Ticket schon einen Pull Request, auf dessen Branch weiterarbeiten.
- Im Pull Request: was, warum, wie prüfen, und jedes Abnahmekriterium mit seinem Nachweis.
