# ADR 0083: Billig zuerst, und neue Projekte starten „Begleitet“

- **Status:** gebaut am 16.12.2026 (API, Office, Migration 0100, Tests); auf Dev nach dem Deploy der API, nach Produktion mit dem nächsten Release
- **Datum:** 16.12.2026
- **Beteiligte:** Projektverantwortlicher
- **Ergänzt:** [ADR 0066](0066-automatic-and-free-model-routing.md) (Modellwahl), [ADR 0071](0071-account-project-app-connection.md) (Betriebsart)
- **Anlass:** [Audit vom 16.12.2026](../../audits/2026-12-16-plattform-und-portfolio-audit.md), Empfehlungen A1 und B1

## Anlass

Seit dem 07.12. läuft die Modellwahl im Modus „Auto-Free“ ohne bezahlten Ersatz. Die Stillstände der Wochen danach (Masterplan U12 bis U18) hingen fast alle an schwachen oder gesperrten Gratis-Modellen. Der Haken „bezahlter Ersatz“ half dagegen wenig: Im Modus Auto-Free kam ein bezahltes Modell erst, wenn alle kostenlosen ausgefallen waren. Bei höchstens sechs Versuchen je Schritt und mehr als sechs kostenlosen Modellen kam es nie dran.

Die Betriebsart je Projekt (Aus, Begleitet, Selbstständig; `policy/mode.ts`) gibt es seit ADR 0071. Ein neu registriertes Projekt stand aber auf „Aus“, und niemand arbeitete daran, bis der Owner es umstellte.

## Entscheidung

1. **Billig zuerst.** Im Modus Auto-Free mit erlaubtem bezahltem Ersatz versucht ein Schritt höchstens drei kostenlose Modelle. Danach antwortet ein bezahltes über der Qualitätsschwelle der Rolle (`models/router.ts`, `cheapFirst`). Das ist dieselbe Regel, die einfache Schritte (T0, T1, Nebenaufrufe) schon in jedem Modus hatten. Kostenlose Modelle bleiben die erste Wahl.
2. **Die Grenzen bleiben.** Tagesbudget und Budget je Ticket gelten unverändert. Ist eines erschöpft, antworten nur kostenlose Modelle (`freeOnly`), wie bisher.
3. **Migration 0100** setzt den bezahlten Ersatz für jeden Mandanten, der Auto-Free ohne ihn nutzt. Der Owner kann den Haken unter „Modelle“ im Office wieder entfernen.
4. **Neue Projekte starten „Begleitet“.** `registerProject` legt für ein neu angelegtes Projekt die Stufe „Hoch“ und den eingeschalteten Autopiloten an (`work/start-guided.ts`). Das Team arbeitet bis zum Pull Request, der Owner merged. Ein Projekt, das schon eine Stufe oder einen Autopiloten-Eintrag hat, behält beides. Die harten Grenzen gelten in jeder Betriebsart.

## Nicht entschieden

- Eine eigene Platzierung „cloud-first“ für „Selbstständig“ (Audit, A1) gibt es nicht. `local-first` geht schon in die Cloud, wenn kein Rechner bereit ist; mit Ersatzmodell findet sich dort jetzt eines über der Schwelle.
- Ein Abschluss ohne Owner für Planung und Quick (Audit, A2) ist nicht nötig, solange der Autopilot Pläne in jeder eingeschalteten Betriebsart abnimmt (`autopilot-plan.ts`, Zug `accept`) und Rückfragen nach der Frist selbst beantwortet.
- Getrennte Abos für Owner und Projekte (Audit, B2) bleiben eine Entscheidung des Owners.

## Folgen

- Ein Schritt, dessen kostenlose Modelle ausfallen, kostet jetzt Cent-Beträge, statt nach sechs Fehlversuchen zu scheitern.
- Die Kosten zeigt `pnpm ugur report <projekt>`; die Grenzen stehen in `work/limits.ts`.
- Ein neues Projekt erzeugt nach der Registrierung sofort Arbeit, beginnend mit dem Ziel (`PRODUCT.md`, Zug `start_goal`) im Betriebsfenster. Wer das nicht will, stellt es im Office auf „Aus“.
