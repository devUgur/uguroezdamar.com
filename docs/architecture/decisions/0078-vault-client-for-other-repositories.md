# ADR 0078: Ein Client des Tresors für andere Repositories

- **Status:** gebaut am 14.12.2026 (Client, Namen-Abfrage der API, CLI, Tests gegen eine nachgebaute API); seit 14.12.2026 auf Dev ausgeliefert, Produktion folgt mit dem Release und noch in keinem anderen Repository im Einsatz
- **Datum:** 14.12.2026
- **Beteiligte:** Projektverantwortlicher
- **Ergänzt:** [ADR 0065](0065-project-variables-vault.md) (Lese-Tokens, Punkt 2), [ADR 0074](0074-environment-profile-per-project.md) (`project` im Manifest)
- **Umsetzung:** Baustein B4 in [ViralSync in den Tresor der Plattform](../../product/viralsync-vault-plan.md), Abschnitt 9

## Anlass

Der Tresor liefert die Variablen einer Stufe an ein Lese-Token (`GET /api/variables/export`). Benutzen ließ sich das bisher nur in GitHub Actions oder mit `pnpm ugur vars run`, und der Befehl läuft nur in diesem Repository. Ein Projekt in einem anderen Repository hatte lokal keinen Weg an seine Variablen.

## Entscheidung

1. **Eine Datei ohne Abhängigkeiten:** `tooling/vars-client/ugur-vars.mjs`, Node ab 20. Sie holt mit einem Lese-Token die Variablen einer Stufe und startet einen Befehl damit: `node tooling/ugur-vars.mjs run development -- pnpm dev`. Dasselbe als Funktionen (`readVariables`, `readNames`, `runWith`) für das eigene Werkzeug eines Projekts.
2. **Ein anderes Repository trägt eine Kopie** unter `tooling/ugur-vars.mjs`. `pnpm ugur vars client install <ordner> --apply` legt sie an und ersetzt sie, `… client check <ordner>` sagt, ob sie aktuell ist. Kein veröffentlichtes Paket: Es gäbe einen Ort mehr, der gepflegt und abgesichert werden muss, für eine Datei.
3. **Die Werte gibt es nur im gestarteten Prozess.** Der Client schreibt sie in keine Datei und gibt sie nicht aus. Das Token wird dem gestarteten Befehl nicht mitgegeben.
4. **Woher das Token kommt**, in dieser Reihenfolge:
   - aus der Umgebung: `UGUR_VARS_TOKEN_<STUFE>`, sonst `UGUR_VARS_TOKEN` (CI),
   - aus der eigenen Token-Datei des Benutzers, `~/.ugur/vars-tokens.json`, außerhalb jedes Repositories, je API, Projekt und Stufe. Hinein kommt es mit `pnpm ugur vars token create <projekt> <stufe> <name> --local --apply` (von der API direkt in die Datei, nie angezeigt) oder mit `node tooling/ugur-vars.mjs login <stufe>` von der Standardeingabe.
5. **Welches Projekt:** `--project`, sonst `UGUR_PROJECT`, sonst `project` aus `.github/platform.json` des Repositories. Es wählt nur das Token aus der Datei; was geliefert wird, bestimmt allein das Token.
6. **Schutz vor Verwechslung:** Antwortet die API für eine andere Stufe als verlangt, startet nichts. Ein Produktions-Token kann so keinen Dev-Befehl mit Produktionswerten füllen.
7. **Nur verschlüsselt:** Die Adresse der API muss `https` sein; `http` nur zu diesem Rechner.
8. **Namen ohne Werte:** `GET /api/variables/export?names=1` nennt, welche Namen die Stufe liefert. Dafür wird kein Wert geöffnet und nichts als Auslieferung protokolliert. Der Client zeigt sie mit `names <stufe>`.

## Was es nicht ist

- **Kein Schreibzugang.** Ein Lese-Token liest ein Projekt auf einer Stufe; anlegen und ändern bleibt beim Owner in diesem Repository und im Office.
- **Kein Ersatz für Infisical in ViralSync.** Der Client ist die Voraussetzung dafür (Schritt V3 im Plan); ob ViralSync umzieht, ist weiter offen.

## Alternativen

- **Paket auf npm:** verworfen, siehe Punkt 2.
- **`.env`-Datei erzeugen:** verworfen. Werte auf der Platte sind genau das, was der Tresor vermeidet.
- **Token im Schlüsselbund des Betriebssystems:** verworfen für jetzt. Es bräuchte je System ein eigenes Werkzeug oder eine Abhängigkeit; die Datei im Benutzerordner ist derselbe Schutz, den `gh` und andere Werkzeuge für ihre Anmeldung nutzen. Ein Lese-Token läuft ab und ist widerrufbar.

## Folgen

- Ein Lese-Token auf einem Rechner ist ein Zugang zu einer Stufe eines Projekts. Für Produktion nur dort hinterlegen, wo von Hand ausgeliefert wird; die Vorgabe für lokale Arbeit ist `development`.
- Ändert sich der Client, sind die Kopien veraltet; `client check` zeigt es, automatisch nachgezogen wird nichts.

## Schritte

| Schritt | Inhalt | Stand |
| --- | --- | --- |
| C1 | Client: holen, Befehl starten, Token-Datei, Namen | gebaut |
| C2 | `?names=1` an der API | gebaut |
| C3 | CLI: `vars client install|check`, `vars token create --local` | gebaut |
| C4 | Ausliefern | Dev: 14.12.2026; Produktion offen (Release) |
| C5 | Erster echter Lauf: Kopie in spotlees.de, ein Dev-Token, `names development` | offen, braucht die ausgelieferte API |
| C6 | Prüfung der Kopie in `pnpm ugur env check` | offen |

## Rückprüfung

Neu entscheiden, wenn mehr als eine Handvoll Repositories die Kopie tragen (dann lohnt ein Paket) oder wenn Maschinen-Zugänge (B6) die Lese-Tokens ablösen.
