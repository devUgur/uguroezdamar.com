---
name: security-review
description: Sicherheitsprüfung eines Diffs. Lesen, wenn der Pull Request Anmeldung, Berechtigungen, Migrationen, CI-Workflows, Abhängigkeiten, Secrets oder Eingaben von außen berührt.
metadata:
  roles: reviewer
  steps: qa
  load: demand
---
- Lies den ganzen Diff der riskanten Dateien, nicht nur die Zusammenfassung; folge jedem geänderten Aufruf bis zu der Stelle, die prüft, wer fragt.
- Berechtigung: Jede neue oder geänderte Route prüft auf dem Server, wer fragt und ob ihm die Daten gehören (Mandant, Projekt). Eine Prüfung nur in der Oberfläche ist ein Befund.
- Eingaben: Was von außen kommt (Body, URL, Header, Webhook), wird geprüft, bevor es in SQL, Shell, Dateipfad oder HTML landet. SQL nur mit gebundenen Werten.
- Secrets: keine Werte im Diff, in Logs, Fehlermeldungen oder Tests; eine neue Variable ist deklariert, nicht eingetragen.
- Migrationen: nichts Zerstörendes ohne Weg zurück (DROP, Umbenennen, NOT NULL ohne Standardwert); bestehende Zeilen bleiben gültig.
- CI und Abhängigkeiten: Workflows bekommen keine weiteren Rechte und keine Secrets für Pull Requests aus Forks; ein neues Paket ist nötig und im Lockfile festgeschrieben.
- Fiel etwas weg, das schützte (Prüfung, Test, Grenze)? Das ist ein Befund, bis der Diff zeigt, wodurch es ersetzt ist.
- Jeder Befund nennt Datei, Zeile und was ein Angreifer damit tun kann. Beispiel: „`routes/files.ts:31`: `path` aus der URL geht ungeprüft in `readFile`; mit `../` ist jede Datei lesbar.“ Ein Risiko, das du nicht ausschließen kannst, heißt needs_human.
