---
name: release-tickets
description: Releases planen, wenn das Projekt nach SemVer versioniert. Für den Planer im Schritt plan.
metadata:
  roles: product-owner
  steps: plan
  profiles: mobile-app, game, library
---
- Jedes Release endet mit einem Ticket: Version anheben, CHANGELOG.md nach Keep a Changelog ergänzen; das Taggen bleibt Ugur.
- Ein Bruch der öffentlichen Schnittstelle steht im Ticket und im CHANGELOG unter „Breaking“.
