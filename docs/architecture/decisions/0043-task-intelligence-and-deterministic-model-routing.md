# ADR 0043: Task Intelligence und deterministisches Model Routing

- Status: accepted
- Datum: 2026-11-27
- Beteiligte: Projektverantwortlicher
- Ergänzt: [ADR 0040](0040-platform-core-and-providers.md), [ADR 0041](0041-initiatives-and-planning-lifecycle.md)

## Kontext

Der bestehende Agent-Runtime verwendet feste Rollen-Aliase und einen zentralen Model-Router. Damit kann das System zwar Anbieter, Privatsphäre und Fallbacks verwalten, aber die konkrete Komplexität eines Tickets steuert noch nicht die Modell- und Qualitätsanforderungen.

## Entscheidung

1. Die Klassifizierung wird deterministisch bei der Erstellung oder Verfeinerung eines Tickets erzeugt.
2. Das Ticket speichert die geplante Task-Intelligence: Typ, Komplexität, Risiko, Unsicherheit, Skills, Modellklasse T0 bis T4, Reasoning, Ausführungsmodus und Review-Level.
3. Ein manueller Override ist möglich, wird als solcher markiert und erhöht die Klassifizierungsversion.
4. Der bestehende `ModelRouter` bleibt zuständig für konkrete Anbieter und Modelle. Die Task-Intelligence bestimmt nur das effektive Rollen-Alias (`T0/T1 -> worker-cheap`, `T2 -> coder`, `T3/T4 -> chef-smart`).
5. Datenschutz-, Agenten-, Privatsphäre- und Budgetregeln des bestehenden Runtimes bleiben höherwertige Grenzen. Task-Routing umgeht keine dieser Policies.
6. Der Usage Ledger speichert geplante Modellklasse, effektives Alias und Eskalationszustand je Modellaufruf.
7. Abgeschlossene Tasks speichern eine kurze Outcome-Auswertung. Adaptives Lernen bleibt deaktiviert, bis genügend echte Qualitäts- und Wiederholungsdaten vorliegen.

## Konsequenzen

- Mehrere Agentenrollen können dieselbe Modellklasse erhalten, ohne ihre organisatorische Rolle zu verlieren.
- Die Modellentscheidung bleibt Provider-neutral und ändert sich nicht bei jedem einzelnen Modellaufruf.
- Planner und Owner können die Klassifizierung nachvollziehen und gezielt überschreiben.
- Lokale Nodes und Cloud-Provider bleiben orthogonale Ausführungsadapter.
- Teure adaptive Router oder zusätzliche Modellaufrufe zur Selbstklassifikation werden nicht eingeführt.

## Verifikation

- D1-Migration `0030_task_intelligence.sql` wird in lokalen und Dev-Migrationen angewendet.
- Unit-Test deckt mechanische und kritische Aufgabenklassen ab.
- API- und Portal-Typen zeigen die Intelligenzfelder.
- Runtime-Routing verwendet das effektive Alias des Tasks.
- Usage Ledger zeichnet geplante und effektive Routingdaten auf.
