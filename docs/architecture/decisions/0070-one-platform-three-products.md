# ADR 0070: Eine Agentenplattform, drei Produkte

- **Status:** angenommen am 06.12.2026 (Richtung und Reihenfolge); einzelne Schritte bekommen eigene ADRs, wo sie Daten, Schnittstellen oder Grenzen ändern
- **Datum:** 06.12.2026
- **Bezug:** [ADR 0040](0040-platform-core-and-providers.md) (Kern mit Ports), [ADR 0045](0045-agent-runtime-independent-of-durable-objects.md) (Node-Host), [ADR 0056](0056-agent-building-blocks-like-mastra.md) (Bausteine), [ADR 0058](0058-agent-operating-model.md) (Betriebsmodell), [ADR 0067](0067-autopilot.md) (Autopilot), [ADR 0068](0068-installed-skills.md) (Skills), [Masterplan Agentenplattform](../../product/platform-masterplan.md)
- **Ändert:** ADR 0040 wird mit den Ergänzungen unten angenommen (bisher „proposed“). Der [Masterplan Office](../../product/office-master-plan.md) ist ab heute Verlauf und Stand der Bausteine, nicht mehr der Fahrplan; Abschnitt 1 („persönlicher Arbeitsraum eines Entwicklers“, „Softwareprojekte“) und Abschnitt 3 („Open Source ruht“) gelten in der Fassung dieser ADR.

## Anlass

Der Owner hat am 06.12.2026 eine Empfehlung übernommen und den ganzen Plan neu ordnen lassen. Ihr Kern:

1. Aus dem Office und seinem Backend wird eine **universelle Agentenplattform**, die später als Open Source selbst hostbar ist. Sie ist nicht auf Softwareentwicklung beschränkt: Recherche, Videoproduktion, Marketing, QA, Publishing und Projektmanagement laufen auf derselben Infrastruktur.
2. **Nicht jedes Projekt bekommt eine eigene Agenten-Infrastruktur. Jedes Projekt bekommt eine eigene Konfiguration und ein eigenes Team auf derselben Infrastruktur.**
3. Das wichtigste technische Problem ist nicht fehlende Technik, sondern dass die Agenten **untätig sind**, obwohl Projekte verbunden sind. Arbeit wird automatisiert, nicht Animation.

Die Bestandsaufnahme vom selben Tag (Masterplan, Abschnitt 3) bestätigt den dritten Punkt mit Zahlen von `api-dev`: Am 06.12.2026 lief kein einziges Ticket, keiner der drei Arbeitsplätze hatte einen Auftrag, und der Tagesverbrauch war 0 $.

## Entscheidung

### 1. Drei Produkte, eine Infrastruktur

| Produkt | Verantwortung | Heute im Repository |
| --- | --- | --- |
| **Agent Infrastructure** (Open Source, später eigenes Repository) | Laufzeit, Agenten, Skills, Abläufe, Anbieter und Plugins, Projektkonfiguration, Ereignisse, Rechte, Verbrauch | `apps/api` (Kern hinter Ports), `apps/node-host`, die Rechner-Teile von `tooling/cli` |
| **Agent Office** (Management und Kontrolle) | Organisation, 3D-Welt, Projekte, Aufgaben, Gespräche, Freigaben, Monitoring | `apps/office`, die Verwaltung in `apps/portal` |
| **Anwendungen** (je Fachgebiet) | eigenes Team, eigene Abläufe, Skills und Arbeitsbereiche; erste ist **Video Studio** | Projekte auf der Plattform (`video-studio` ist schon verbunden), noch ohne eigene Abläufe |

Die Verbindung zwischen den Produkten sind **versionierte Schnittstellen**: die HTTP-API und ihre Ereignisse, das Projektmanifest, die Formate für Agenten, Skills und Abläufe (`AGENT.md`, `SKILL.md`, `FLOW.md`) und die Plugin-Verträge. Das Office implementiert keine Fachlogik einer Anwendung; es zeigt an, was die Plattform meldet.

`apps/site` und das Portfolio gehören zu keinem der drei Produkte.

### 2. Fünf Schichten

| Schicht | Inhalt | Ort heute |
| --- | --- | --- |
| 5 Application Workspaces | Teams, Abläufe und Oberflächen-Module je Fachgebiet | `apps/api/definitions/` (nur Software) |
| 4 Visual Control Center | Office: Welt, Inspector, Tafel, Gespräche, Verbrauch | `apps/office` |
| 3 Agent & Workflow Engine | Rollen, Skills, Planung, Delegation, Ausführung, Review, Trigger, Scheduler, Gedächtnis | `apps/api/src/{agents,workflow,work,runtime,skills,knowledge}` |
| 2 Provider & Plugin System | Modelle, Rechenleistung, Speicher, Browser, Git, Medien, externe Werkzeuge | `apps/api/src/{models,mcp,github,nodes}`, Ports in `platform/ports.ts` |
| 1 Platform Runtime | Host, Ereignisse, Persistenz, Rechte, Secrets, Schlange, Isolation | `apps/api/src/{platform,cloudflare,node,policy}`, `apps/node-host` |

Regel: Eine Schicht spricht nur mit der darunter, über deren Schnittstelle. Der bestehende Wächter (kein `cloudflare:workers` außerhalb von `src/cloudflare/`, ADR 0040) bleibt; weitere Wächter kommen mit den Schritten, die eine Grenze ziehen, nicht vorab.

### 3. Begriffe

| Begriff | Bedeutung |
| --- | --- |
| **Agent (Rolle)** | Identität mit Zielen, Grenzen und Verantwortung. Datei `AGENT.md` |
| **Mitarbeiter** | Eine Besetzung einer Rolle in einem Projekt oder der ganzen Organisation, mit Modell, Budget und Platz im Office |
| **Skill** | Wiederverwendbare Fähigkeit: Anweisungen, benötigte Werkzeuge und Fähigkeiten, Ein- und Ausgabeschema, Prüfungen, Rechte, Herkunft. Ordner mit `SKILL.md` |
| **Werkzeug** | Ein einzelner Aufruf mit Schema, der durch die Policy läuft (`defineTool`, MCP) |
| **Fähigkeit (Capability)** | Was ein Agent anfordert, ohne den Anbieter zu kennen: `model.chat`, `code.execute`, `media.render`, `media.transcribe`, `browser.session`, `storage.blob`, `publish.youtube` |
| **Provider (Plugin)** | Erfüllt eine Fähigkeit: Modellanbieter, Rechner, Container, Modal, Speicher, Browser, FFmpeg, Remotion. Versionierte Schnittstelle, Rechte, Gesundheitsprüfung, Kosten |
| **Ablauf (Flow)** | Feste Folge von Schritten mit Rolle, Ergebnisart und Ende. Datei `FLOW.md` |
| **Ergebnis (Artifact)** | Was ein Schritt liefert: heute Code, Plan oder Urteil; künftig auch Mediendatei, Bericht, Entwurf zum Veröffentlichen |
| **Projektmanifest** | Eine versionierte Datei im Repository des Projekts, die Team, Skills, Provider, Abläufe, Speicher, Autonomie, Rechte und Oberflächen-Module beschreibt. Arbeitsname `agent-office.yaml`; sie wächst aus `.github/platform.json` (ADR 0063) |

Ein Agent fordert eine **Fähigkeit** an. Welcher Provider sie erfüllt, entscheidet die Plattform aus dem Projektmanifest und den Grenzen. Eine Fähigkeit hängt nie an einem einzigen Anbieter.

### 4. Die drei Grundsatzfragen der Empfehlung

| # | Frage | Entscheidung | Grund |
| --- | --- | --- | --- |
| G1 | Was soll das Open-Source-Projekt sein? | **Eine universelle Agentenplattform mit Laufzeit, Plugins, SDK und Office.** Nicht nur ein Office über fremden Frameworks, nicht eine fertige KI-Firma mit vorgefertigten Abteilungen | Die eigene Laufzeit mit Policy, Verbrauch, Rechnern und Abläufen ist gebaut und getestet; sie wegzuwerfen bringt nur Umbau |
| G2 | Wie autonom arbeiten die Agenten? | **Hoch, innerhalb fester Grenzen**: Routine, Planung, Rückfragen nach Frist und Lieferung laufen ohne den Owner; jedes Tor hat einen Autopilot-Weg (ADR 0067). Beim Owner bleiben nur kritische und irreversible Schritte: Release nach `main`, Produktion, CI/CD, Secrets, neue Repositories, Veröffentlichen nach außen, Geld | Wunsch des Owners vom 04.12.2026: „Meine Aufgabe ist es nur, meinen Wunsch zu übermitteln“ |
| G3 | Wie veröffentlicht Video Studio? | **Je Kanal einstellbar; Vorgabe: Produktion automatisch, Veröffentlichung erst nach Freigabe des Owners.** Ein Redaktionsplan, den der Owner freigibt, kann je Kanal die Einzelfreigabe ersetzen | YouTube verlangt für Uploads über die API die ausdrückliche Zustimmung des Kontoinhabers; ein Fehler ist öffentlich und schwer zurückzunehmen |

Der Owner kann jede dieser Vorgaben ändern; sie stehen im Masterplan, Abschnitt 4.

### 5. Ergänzungen zu ADR 0040

ADR 0040 wird angenommen, mit diesen Änderungen:

- **Ziel** ist nicht mehr „KI-Entwicklungsorganisation“, sondern eine Plattform für beliebige Fachgebiete (Abschnitt 1).
- **Provider in Kategorien:** KI und Inferenz, Infrastruktur und Hosting, Entwicklung (Git, CI, Ausführung), Browser und Automatisierung, Medien und Produktion, Daten und Gedächtnis. Modell-, Rechen-, Speicher-, Browser- und Ablauf-Provider sind getrennte Verträge.
- **Plugin-Verträge** haben eine Version, deklarierte Rechte, eine Gesundheitsprüfung und eine Kostenmeldung an das Verbrauchsbuch. Kein Plugin liest Secrets oder Daten eines anderen Projekts; Werte kommen nur aus dem Tresor des Projekts (ADR 0065) und nur für die deklarierten Fähigkeiten.
- **O1 Lizenz:** Apache-2.0, festgelegt mit der Veröffentlichung (Phase 6). Bis dahin bleibt der Code im privaten Monorepo.
- **O5 Eigenes Repository:** erst, wenn die Schnittstellen aus Abschnitt 1 mit einer zweiten Anwendung (Video Studio) wirklich benutzt werden, nicht vorher.
- O2 bis O4 gelten wie in ADR 0040 empfohlen, O4 in der Fassung von G2.

### 6. Reihenfolge

Die Phasen stehen im [Masterplan Agentenplattform](../../product/platform-masterplan.md). Verbindlich ist ihre Reihenfolge:

0. Bestandsaufnahme (erledigt 06.12.2026)
1. **Laufzeit, die von selbst arbeitet**: Schlange, Weckruf nach Ereignis, kein Tor ohne Autopilot-Weg, Wiederaufnahme, toter Briefkasten, sichtbarer Grund für jedes Warten
2. Agenten, Skills und Abläufe als universelle Definitionen (Fachgebiete, Ergebnisarten, Skill-Pakete mit Schema und Prüfung)
3. Provider- und Plugin-System mit Fähigkeiten und Projektmanifest
4. Office als universelle Managementoberfläche (Organisationen, Abteilungen, Produktionsräume, Module)
5. Video Studio als erste Anwendung
6. Open-Source-Veröffentlichung

Keine Phase beginnt, bevor die vorige ihre Abnahme auf `dev` hat. Ausnahme: Kleine Teile einer späteren Phase, die eine frühere Abnahme brauchen (etwa die Ergebnisart „Mediendatei“ für einen Beweislauf), dürfen vorgezogen werden und stehen dann dort.

## Was bewusst nicht passiert

- Keine neue Laufzeit, kein Temporal, kein Kubernetes, kein zweites Agenten-Framework. LangGraph, Microsoft Agent Framework und Mastra sind Ideenquellen für Begriffe, keine Abhängigkeiten.
- Keine zehn neuen Pakete auf Vorrat. Die Zielstruktur des späteren Open-Source-Repositories (Masterplan, Abschnitt 9) ist ein Bild, kein Auftrag.
- Kein Skill-Marktplatz und keine neue 3D-Oberfläche vor Phase 1.
- Keine Aktivität im Office ohne Ereignis aus dem Backend; keine Agenten, die nur laufen, damit das Office beschäftigt aussieht.
- Kein Herunterladen fremder Videos zur Wiederveröffentlichung, keine künstlichen Aufrufe, Likes oder Kommentare, kein Hochladen über Browser-Automatisierung an der offiziellen API vorbei.

## Folgen

- Neue Dokumente und Schritte richten sich nach dem Masterplan Agentenplattform. Die Teilpläne (Flow, Orchestrierung, Wissen, Nachverfolgbarkeit, Umgebungen, Projekte, Projektfabrik, Stimme) bleiben Detailquellen; welcher ihrer Schritte in welcher Phase weiterläuft oder ruht, steht im Masterplan, Abschnitt 8.
- Software ist die erste Anwendung, nicht die einzige. Was heute nur für Code gilt (Pull Request, `code_verify`, Merge), wird in Phase 2 zur Ergebnisart „Code“ neben anderen.
- Risiko: Die Verallgemeinerung kann die laufende Softwarearbeit verlangsamen. Dagegen steht die Reihenfolge: Phase 1 macht zuerst die heutige Arbeit selbstständig, und jede spätere Phase muss die Regressionsrunde (ADR 0059, Audit-Schritt 1) ohne Verschlechterung bestehen.

## Rückprüfung

Neu entscheiden, wenn:
- nach Phase 1 die Agenten weiter mehr als die Hälfte der Tage ohne Arbeit sind, obwohl Projekte mit Autopilot offene Ziele haben;
- Video Studio in Phase 5 eine Fähigkeit braucht, die sich nicht als Provider hinter dem Vertrag aus Phase 3 bauen lässt;
- ein fremdes Framework (etwa LangGraph oder Microsoft Agent Framework) die Phasen 1 bis 3 nachweislich mit weniger eigenem Code trägt, ohne Policy, Verbrauch und Rechner aufzugeben.
