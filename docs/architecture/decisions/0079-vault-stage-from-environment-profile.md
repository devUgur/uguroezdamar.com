# ADR 0079: Die Stufe des Tresors aus dem Umgebungsprofil

- **Status:** gebaut am 15.12.2026 (Profil, Stufen-Erkennung der API, Anzeige in `pnpm ugur env check`, Tests mit nachgebauter GitHub-Signatur); seit 14.12.2026 auf Dev ausgeliefert, Produktion folgt mit dem Release und noch von keinem echten Lauf benutzt
- **Datum:** 15.12.2026
- **Beteiligte:** Projektverantwortlicher
- **Ergänzt:** [ADR 0065](0065-project-variables-vault.md) und [ADR 0072](0072-project-factory-and-state-after-deployment.md) (der Workflow liest den Tresor mit GitHubs Signatur), [ADR 0074](0074-environment-profile-per-project.md) (Umgebungsprofil)
- **Umsetzung:** Baustein B5 in [ViralSync in den Tresor der Plattform](../../product/viralsync-vault-plan.md), Abschnitt 9; dort auch L3 und Schritt V2

## Anlass

Ein Lauf in GitHub Actions liest den Tresor ohne hinterlegtes Geheimnis: GitHub unterschreibt, welches Repository, welcher Branch und welche Umgebung läuft, und die API entscheidet daraus Projekt und Stufe. Bisher galt dafür genau ein Muster: der Deploy-Ablauf der Plattform und Umgebungen mit den Endungen `-dev` und `-production`. Ein Projekt wie ViralSync nennt seine Umgebungen `dev` und `prod` und liefert mit einer eigenen Workflow-Datei aus. Es bekäme nichts.

## Entscheidung

Das Umgebungsprofil bekommt einen Block `github`. Er steht wie das ganze Profil nur im primären Repository des Projekts:

```json
"environment": {
  "mode": "own",
  "secrets": { "store": "vault" },
  "deploy": "project",
  "github": {
    "workflow": ".github/workflows/deploy.yml",
    "development": { "environment": "dev", "branch": "dev" },
    "production": { "environment": "prod" }
  }
}
```

1. **Die Namen des Projekts sind dann die Regel.** Nennt das Profil Umgebungen, zählen nur diese, genau und ohne Rücksicht auf Groß- und Kleinschreibung. Die Endungen der Plattform gelten für dieses Projekt nicht mehr.
2. **Die Branch-Regeln bleiben fest und sind nicht einstellbar:**
   - Produktion liest nur der Standard-Branch des Repositories. Das Profil kann dafür keinen Branch nennen.
   - Dev liest nur sein Branch (Vorgabe `dev`, im Profil änderbar) und nie der Standard-Branch.
   - Dev und Produktion brauchen verschiedene Umgebungen.
3. **Eine eigene Workflow-Datei darf lesen, wenn das Profil sie nennt** (`workflow`, nur mit `deploy: project`). GitHub unterschreibt Datei und Stand; verlangt ist die Datei dieses Repositories am selben Branch, auf dem der Lauf läuft. Ohne `workflow` liest weiter nur der Ablauf der Plattform an einem freigegebenen Stand.
4. **Keine Vorschau über die eigene Datei.** Ein Pull Request kann die Workflow-Datei ändern; er bekommt über sie nichts. Vorschau-Variablen gibt es nur über den Ablauf der Plattform.
5. **Nur für den Tresor der Plattform.** Mit einem eigenen Tresor (`secrets.store: infisical`) ist der Block ein Fehler: Dort regelt der eigene Tresor den Zugang.
6. **Ein kaputtes gespeichertes Profil öffnet nichts.** Lässt es sich nicht lesen, gilt die Regel der Plattform.

## Was das bedeutet

Wer auf einen Branch schreiben darf, konnte schon bisher den Code ändern, der mit den Variablen dieser Stufe gebaut wird. Die eigene Workflow-Datei erweitert das nicht: Dev-Variablen bekommt, wer auf den Dev-Branch schreiben darf; Produktions-Variablen, wer auf den Standard-Branch schreiben darf. Der Schutz der Produktion ist deshalb der Schutz des Standard-Branches (Branch-Regeln, Pflicht-Reviews) und der GitHub-Umgebung (Freigabe).

## Alternativen

- **Die Endungen allgemein lockern** (jede Umgebung, die `dev` oder `prod` heißt): verworfen. Eine Regel, die für alle Projekte weiter wird, ist schwerer zu überblicken als eine Angabe je Projekt.
- **Jede Workflow-Datei des Repositories lesen lassen:** verworfen. Das Profil nennt genau eine.
- **Den Branch der Produktion einstellbar machen:** verworfen. Der Standard-Branch ist die eine Stelle, an der ein Repository seine Freigabe regelt.

## Folgen

- `apps/api/src/environments/profile.ts` prüft den Block, das Schema für Editoren kennt ihn; gespeichert wird er mit dem Profil in `project_manifests.environment`, ohne Migration.
- `apps/api/src/variables/workflow.ts` liest das Profil des Projekts und entscheidet danach.
- `pnpm ugur env check` zeigt die Zuordnung als Zeile.

## Schritte

| Schritt | Inhalt | Stand |
| --- | --- | --- |
| P1 | Block `github` im Profil, mit Prüfung und Schema | gebaut |
| P2 | Stufen-Erkennung und eigene Workflow-Datei in der API | gebaut |
| P3 | Anzeige in `pnpm ugur env check` | gebaut |
| P4 | Ausliefern | Dev: 14.12.2026; Produktion offen (Release) |
| P5 | Erster echter Lauf aus einem Repository mit eigenen Namen | offen; für ViralSync erst, wenn es in den Tresor umzieht |
| P6 | Anzeige im Office | offen |

## Rückprüfung

Neu entscheiden, wenn ein Projekt mehr als eine eigene Workflow-Datei braucht oder eine dritte Stufe über GitHub lesen soll.
