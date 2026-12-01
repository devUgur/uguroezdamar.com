# Die Plattform als MCP-Server

> ADR 0058, B6. Für Claude Code und Claude Desktop auf deinen Geräten.

Mit dem MCP-Server redest du auf deinem Gerät mit Claude, und auf der Plattform entstehen daraus Vorhaben, Antworten und Pläne.

## Einrichten

1. Im Office unter **Rechner → Claude Code und Claude Desktop** ein Gerät anlegen, zum Beispiel „Laptop · Claude Code“.
2. Den angezeigten Befehl im Terminal des Geräts ausführen:

   ```bash
   claude mcp add --transport http --scope user ugur https://api-dev.uguroezdamar.com/api/mcp --header "Authorization: Bearer ugmcp_…"
   ```

   Das Token steht nur dieses eine Mal da. Geht es verloren, widerrufst du das Gerät und legst es neu an.
3. In Claude Code prüfen: `/mcp` zeigt den Server `ugur` mit seinen Werkzeugen.

## Werkzeuge

| Werkzeug | Was es tut | Schreibt |
| --- | --- | --- |
| `projects_list` | aktive Projekte mit Repository und Profil | nein |
| `initiative_start` | startet ein Vorhaben: Eingang, dann Planung im Hintergrund | ja |
| `initiatives_status` | Stand der Planung, offene Rückfragen mit ID und Vorschlag, Umfang des Backlogs | nein |
| `plan_get` | Sprints mit Ziel und Tickets, Tickets ohne Sprint, Änderungswünsche | nein |
| `questions_answer` | beantwortet Rückfragen; sind alle beantwortet, läuft der Schritt weiter | ja |
| `plan_revise` | schickt einen wartenden Plan mit Änderungswünschen zurück in die Planung | ja |
| `skill_get` | Regeln der Agenten als SKILL.md | nein |

Jedes Werkzeug ruft denselben Handler auf wie das Office. Deshalb gelten dieselben Prüfungen und Ereignisse.

**Bewusst nicht dabei:** Freigeben, Abbrechen und Veröffentlichen eines Plans. Das entscheidest du im Office.

## Sicherheit

- **Ein Token je Gerät:** 256 Bit, gespeichert nur als SHA-256 (`mcp_tokens`). Widerrufen sperrt sofort nur dieses Gerät. Höchstens 20 Geräte.
- **Rechte:** Ein Gerät hat keine Scopes. Es erreicht nur die Werkzeuge oben, keine Route des Portals. Der Service-Token des Portals gilt am MCP-Server nicht.
- **Schutz vor fremden Seiten:** Anfragen mit fremdem `Origin` werden abgelehnt (DNS-Rebinding).
- **Rate-Limit:** Falsche Tokens zählen gegen dasselbe Limit wie die Kopplung von Rechnern, zehn je Minute und Adresse.
- **Protokoll:** MCP 2025-11-25 über Streamable HTTP, nur `POST`, jede Antwort ein JSON. Es gibt keinen Stream und keine Sitzung.
- **Fehler:** Eingabefehler kommen als Ergebnis mit `isError` zurück (SEP-1303), damit das Modell sie selbst behebt.

## Claude Desktop

Claude Desktop verbindet entfernte Server nur mit OAuth. Das folgt als eigener Schritt. Bis dahin nutzt du den MCP-Server aus Claude Code.
