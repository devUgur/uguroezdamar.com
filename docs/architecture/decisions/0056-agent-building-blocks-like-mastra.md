# ADR 0056: Bausteine der Agenten nach dem Muster von Mastra

- **Status:** angenommen (Owner, 01.12.2026: „baue bitte alles gründlich“, Empfehlungen D1–D5 übernommen)
- **Datum:** 01.12.2026
- **Bezug:** [ADR 0037](0037-agent-memory-and-knowledge.md) (Gedächtnis, Mastra geprüft), [ADR 0040](0040-platform-core-and-providers.md) (Ports), [Masterplan](../../product/office-master-plan.md) Abschnitt 4 und Entscheidung E4
- **Audit:** „Audit: Agenten-Architektur und Zielbild“ (Claude Doc vom 01.12.2026, Stand `dev` 07c286f)

## Anlass

Der Owner will die Agenten auf eine Grundstruktur bringen, die so stabil und modular ist wie Mastra oder besser, und den Wissensgraphen im Office strukturiert sehen.

Das Audit fand eine tragfähige Laufzeit (Ports, plattformfreie Schleife, Policy, SQL-Abläufe, hybride Suche), aber keine einheitliche Form der Bausteine:

- Werkzeuge mit handgeschriebenem JSON-Schema und ungetypten Argumenten.
- 411 direkte `env.DB`-Aufrufe in 52 Dateien.
- `ThreadRuntime` mit 912 Zeilen.
- Abläufe als feste Listen; die Übergabe zwischen Rollen ist Freitext, den ein Regex liest.
- Rolle und Mitarbeiter in einer Zeile.
- Der Wissensgraph wurde am 30.11.2026 entfernt (E4), weil er leer war und keinen Aufrufer hatte.

## Entscheidung

1. **Mastras Verträge nachbauen, Mastra nicht einbinden (D2).** Die Gründe aus ADR 0037 gelten weiter. Unsere Bausteine bekommen dieselbe Form wie in Mastra, damit ein späterer Wechsel offen bleibt.
2. **Zod ist die Schema-Bibliothek von `apps/api` (D1).** Aus einem Schema entstehen das JSON-Schema für das Modell, die Prüfung jedes Aufrufs und die Typen der Argumente.
3. **Ein Baustein, eine Fabrik**, in `apps/api/src/core/`:
   - `defineTool` (umgesetzt, A1)
   - `defineAgent` (A2)
   - `defineWorkflow` (A5)
4. **Wissensgraph aus Bestandsdaten (D3).** Knoten und Kanten entstehen aus Tickets, Vorhaben, Läufen, Plätzen, Pull Requests und Wissensquellen, ohne Modellaufruf. Jede Kante nennt ihren Beleg. Eine Extraktion durch ein Modell folgt erst, wenn eine Messung zeigt, dass Kontext fehlt.
5. **React Flow nur für die Nachbarschaftsansicht des Graphen im Office (D4).**
6. **Reihenfolge (D5):**
   1. A1 `defineTool`
   2. G1 Graph
   3. G2 Graph im Office
   4. A2 Rolle und Mitarbeiter
   5. A3 Speicher-Bereiche
   6. A4 Laufzeit zerlegen
   7. A5 typisierte Abläufe
   8. E1 Scorer

   Jede Phase ist ein eigener Pull Request gegen `dev`.

## A1: Werkzeugvertrag (umgesetzt)

`defineTool({ name, description, input, requiresApproval?, requiresProject?, previewChars?, check?, already?, run })`:

- **`input` ist ein Zod-Objekt.** Das Modell sieht davon ein kompaktes JSON-Schema. `$schema`, `additionalProperties` und Grenzen, die nur die Prüfung braucht (nicht leer, sichere Ganzzahl), gehen nicht mit, denn jede Werkzeugbeschreibung steht in jedem Schritt.
- **Prüfung vor Policy und Freigabe:** `check` prüft zuerst das Schema, dann die eigene Regel des Werkzeugs. Ein unvollständiger Aufruf wird so nie zur Freigabe. Die Meldung ist deutsch und nennt das Argument (`Argument "path" fehlt.`).
- **Ausgelassene Argumente:** `null` und `""` auf oberster Ebene gelten als ausgelassen. Zahlen, die das Modell als Text schickt, werden umgewandelt.
- **`run` bekommt die geprüften, getypten Argumente.** Wer ein Werkzeug direkt aufruft (Tests, Rechner), läuft durch dieselbe Prüfung.
- **`previewChars`:** Das Werkzeug legt seine Vorschaulänge im Protokoll selbst fest. Die Schleife prüft keine Werkzeugnamen mehr.
- **Wächter:** `tests/api-tool-contract.test.ts` prüft:
  - Jedes Werkzeug hat ein Schema und einen eindeutigen Namen.
  - Jedes Werkzeug, das ein Agent nennt, existiert.
  - Alle Werkzeugbeschreibungen zusammen bleiben unter 10.400 Zeichen. Vor A1 waren es 10.386.

Die Risikoklasse einer Aktion bleibt im Katalog der Policy (`policy/catalog.ts`). Sie hängt von den Argumenten ab, etwa vom Branch und den Pfaden eines Commits. Als Sicherheitsregel steht sie an einer Stelle, nicht verteilt auf die Werkzeuge.

## Folgen

- `apps/api` hängt von `zod` ab (Version aus dem Katalog in `pnpm-workspace.yaml`, wie `packages/server`).
- **Strengere Prüfung:** Einige Meldungen an das Modell sind neu formuliert, und ein Werkzeug lehnt jetzt ab, was es früher still verworfen hat, etwa eine Rückfrage ohne Text. Bisher verlangte die Beschreibung für das Modell diese Argumente schon, nur der Code prüfte sie nicht.
- Diese ADR wird mit jeder Phase um einen Abschnitt ergänzt.
