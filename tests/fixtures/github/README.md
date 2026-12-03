# Echte GitHub-Daten für die Tests

Antworten der GitHub-API und gespeicherte Zustellungen von api-dev (ADR 0062, H2). Die Tests in `tests/github-fixtures.test.ts` und `tests/git-ci.test.ts` spielen sie ab statt handgebauter Objekte. Eine Form, die GitHub sendet und der Code nicht erwartet, fällt so im Test auf und nicht erst auf dev.

| Datei | Herkunft |
| --- | --- |
| `pull-request-60-merged.json` | `GET /repos/devUgur/uguroezdamar.com/pulls/60` und `/pulls/60/commits`, so geformt, wie der Webhook `pull_request.closed` sie trägt |
| `check-suites-7b88818.json` | `GET …/commits/7b88818…/check-suites`: Vercel und Actions grün, drei installierte Apps (claude, cursor, northflank) mit Suite ohne Lauf |
| `rules-branches-main.json`, `branch-main.json` | `GET …/rules/branches/main` und `GET …/branches/main`: Das Ruleset von `main` verlangt `validate` von GitHub Actions (App 15368), der klassische Schutz nichts (H3) |
| `check-runs-c314bd7.json`, `status-c314bd7.json` | Check-Runs und Commit-Status eines Commits auf dev, gekürzt auf die gelesenen Felder (H3) |
| `<ereignis>-<aktion>-<id>.json` | Zustellungen aus dem Eingang von api-dev, gelesen mit `GET /api/github/inbox/:delivery` (nur der Owner): Push auf `dev` mit Check-Suite (uguroezdamar.com), Push und PR eines Agenten (mein-neues-projekt, `MNP-17`) |

Regeln:
- Alles läuft durch `trimPayload` und `withoutAddresses`, wie im Eingang: nur die Felder, die die Handler lesen, keine E-Mail-Adressen, keine Diffs (NV7). Ein Test prüft, dass keine Adresse im Spiegel landet.
- Nur Daten aus eigenen Repositories des Owners. Private Repositories anderer Personen gehören nicht hierher.
- Neue Fixtures entstehen aus echten Antworten, nicht von Hand. `source` in jeder Datei sagt, woher sie stammt.
