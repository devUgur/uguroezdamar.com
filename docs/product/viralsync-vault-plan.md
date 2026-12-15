# ViralSync in den Tresor der Plattform

- **Stand:** Entwurf vom 14.12.2026, am selben Tag vom Owner entschieden (Abschnitt 8): ViralSync bleibt vorerst in Infisical. Gebaut wird zuerst, was die Plattform unabhängig macht (Abschnitt 9). Gebaut sind davon B1 bis B6, seit 14.12.2026 auf Dev ausgeliefert.
- **Bezug:** [ADR 0065](../architecture/decisions/0065-project-variables-vault.md) (Tresor), [ADR 0074](../architecture/decisions/0074-environment-profile-per-project.md) (Umgebungsprofil), [ADR 0023](../architecture/decisions/0023-cloudflare-dns-and-account-boundaries.md) (Kontogrenzen), [ADR 0072](../architecture/decisions/0072-project-factory-and-state-after-deployment.md) (Variablen per OIDC)
- **Ziel:** Eine Schicht für Variablen und Zugänge aller Projekte. ViralSync wechselt von `mode: own` mit eigenem Infisical-Projekt zu Variablen im Tresor der Plattform. Infisical bleibt nur für die Startgeheimnisse der Plattform selbst.

## 1. Ausgangslage

**ViralSync heute** (gelesen am 14.12.2026 aus dem Repository, Branch `dev`; Namen, keine Werte):

- Eine Quelle: ein Infisical-Projekt auf `eu.infisical.com`, je Stufe (`dev`, `prod`) eine flache Liste.
- Eine Liste der erlaubten Namen: `tooling/cli/src/secrets-manifest.ts`, rund 75 Namen, davon 29 Einträge als Laufzeit-Secret des API-Workers gekennzeichnet. Sechs Einträge gelten nur für `dev`, zwei nur für `prod`.
- Ein einziger Zugang im Code: `tooling/cli/src/lib/infisical.ts` (sieben Funktionen: Namen lesen, Werte lesen, setzen, löschen, Befehl mit Variablen starten). Alles andere ruft dieses Modul.
- Fünf Abnehmer:

| Abnehmer | Weg heute |
| --- | --- |
| Lokale Entwicklung (`pnpm vs dev`, `secrets run`) | `infisical run` mit persönlicher Anmeldung |
| Vercel (App `apps/web`) | Secret Sync von Infisical, automatisch |
| API-Worker (Laufzeit-Secrets) | `pnpm vs deploy api`: liest aus Infisical, lädt als Worker-Secrets hoch |
| Cloudflare Pages (Marketing, Doku) | Build mit Variablen aus Infisical; `INTERNAL_SECRET` als Bindung im Pages-Projekt |
| GitHub Actions (`deploy.yml`) | Anmeldung bei Infisical per OIDC, dann wie lokal |

- Ein Wert verweist auf einen anderen (`CLOUDFLARE_HYPERDRIVE_LOCAL_CONNECTION_STRING_HYPERDRIVE` auf `DATABASE_URL_DIRECT`).

**Der Tresor der Plattform heute** (ADR 0065, gebaut 06.12.2026):

- Variablen je Projekt und Stufe (`all`, `development`, `preview`, `production`), geteilte Gruppen, zehn Fassungen je Variable, Protokoll ohne Werte.
- Verschlüsselt mit AES-GCM-256 je Mandant; kein Modell und kein Agent liest je einen Wert.
- Zugänge: Owner über Office und `pnpm ugur vars`; Lese-Tokens je Projekt und Stufe; GitHub Actions per OIDC (`/api/variables/workflow`, findet das Projekt über jedes zugeordnete Repository).
- Grenzen: 500 Variablen je Projekt, 32 KB je Wert. ViralSync passt hinein.

## 2. Was dem Tresor für ViralSync fehlt

| Nr. | Lücke | Warum sie zählt |
| --- | --- | --- |
| L1 | Keine Weitergabe an Hoster. Vercel bekommt seine Variablen heute per Secret Sync. | Ohne Ersatz müssten Werte von Hand in Vercel gepflegt werden. ADR 0065 nennt genau das als Anlass, neu zu entscheiden. |
| L2 | Kein Befehl zum Neuverschlüsseln bei Wechsel von `PROVIDER_KEYS_SECRET`. | Mit Produktionswerten eines Produkts im Tresor muss der Schlüssel wechselbar sein. |
| L3 | Die Stufe aus OIDC verlangt GitHub-Umgebungen mit Endung `-dev` und `-production`. ViralSync nennt sie `dev` und `prod`. | Der Workflow bekäme keine Variablen. |
| L4 | Keine Verweise zwischen Werten. | Ein Wert von ViralSync verweist auf einen anderen. |
| L5 | Kein Client außerhalb dieses Repositories. `pnpm ugur vars` läuft nur hier. | Die CLI von ViralSync (`pnpm vs`) braucht einen Weg, Variablen zu lesen. |
| L6 | Verfügbarkeit: Fällt die Agenten-API aus, liefert niemand aus und lokal startet nichts. | Heute hängt ViralSync nur an Infisical. |
| L7 | Kein geprüfter Weg zur Wiederherstellung (Export des Tresors, Probe). | Verlust von `PROVIDER_KEYS_SECRET` macht alle Werte unlesbar. |

## 3. Zielbild

```text
Projekt VRL (Kürzel) ── Repositories: viralsync.io (primär), später weitere
   │
   ├─ Tresor der Plattform: development · production (Gruppen für geteilte Anbieter-Zugänge)
   │      ├─ lokal:          pnpm vs …  →  Lese-Token der Stufe development (im Schlüsselbund des Rechners)
   │      ├─ GitHub Actions: OIDC → Variablen der Stufe, die GitHub signiert hat
   │      ├─ API-Worker:     pnpm vs deploy api lädt die Laufzeit-Secrets hoch (wie heute, andere Quelle)
   │      └─ Vercel:         Abgleich aus dem Tresor (L1)
   │
   └─ Umgebungsprofil in .github/platform.json: mode platform, secrets vault, accounts viralsync
```

- Die Liste der erlaubten Namen bleibt in ViralSync (`secrets-manifest.ts`); der Tresor ist die Quelle der Werte, nicht der Namen.
- Die Konten bleiben getrennt (ADR 0023): eigenes Cloudflare-Konto, eigene Zone, eigenes Vercel-Projekt. Nur der Ort der Werte wechselt.
- Infisical: nach dem Umzug nur noch das Projekt der Plattform.

## 4. Schritte

Jeder Schritt ist für sich nützlich und einzeln rückholbar. Bis einschließlich V5 bleibt Infisical die gültige Quelle; ViralSync läuft die ganze Zeit weiter.

| Schritt | Inhalt | Fertig, wenn | Wer |
| --- | --- | --- | --- |
| V0 | Voraussetzungen: GitHub-Sperre gelöst, API mit ADR 0074 ausgeliefert, ViralSync als Projekt `VRL` mit Repository zugeordnet, Infisical-Anmeldung auf dem Rechner | `pnpm ugur env check C:/Projects/viralsync.io` ohne ✗ | Owner, dann Agent |
| V1 | Tresor härten: Befehl zum Neuverschlüsseln (L2), Export und Wiederherstellung mit Probe (L7), Verweise auflösen oder ablehnen (L4) | Rotation und Wiederherstellung in Tests und einmal auf Dev durchgeführt | Agent |
| V2 | Stufe aus OIDC auch für Umgebungen `dev` und `prod` (L3), je Projekt im Profil erklärt statt allgemein gelockert | Test: ein Lauf von `viralsync.io` auf `dev` bekommt `development`, auf `main` unter `prod` bekommt `production`, alles andere nichts | Agent |
| V3 | Client für fremde Repositories (L5): ein kleines Modul, das mit einem Lese-Token `GET /api/variables/export` ruft; in ViralSync als zweiter Adapter neben `lib/infisical.ts`, Auswahl über das Umgebungsprofil | `pnpm vs secrets audit --stage dev` liefert aus beiden Quellen dieselben Namen | Agent |
| V4 | Import Stufe `development`: `infisical export` in `pnpm ugur vars import VRL development`, Werte gehen durch keinen Bildschirm; danach Vergleich der Namen und Stichprobe der Fassungen | Namen in Tresor und Infisical gleich, `pnpm vs dev` startet mit dem Tresor | Owner startet, Agent prüft |
| V5 | Dev umstellen: lokale Entwicklung, `deploy.yml` für `dev` (OIDC am Tresor statt Infisical), Worker-Secrets und Pages-Build aus dem Tresor | Ein Dev-Deployment aller vier Apps aus dem Tresor, Smoke-Test grün; Infisical `dev` bleibt eine Woche unverändert als Rückweg | Agent, Freigabe Owner |
| V6 | Vercel (L1): Abgleich aus dem Tresor in das Vercel-Projekt, erst `Preview`/`dev`, dann Produktion | Variablen in Vercel stimmen nach Namen und Fassung mit dem Tresor überein; Secret Sync in Infisical abgeschaltet | Agent, Owner schaltet ab |
| V7 | Produktion: Import `production`, Produktions-Release aus dem Tresor, Profil auf `mode: platform` | Ein Produktions-Release aller Apps aus dem Tresor; Rückweg eine Woche offen | Owner gibt jeden Teil frei |
| V8 | Aufräumen: Infisical-Projekt von ViralSync schreibgeschützt, nach 30 Tagen gelöscht; `lib/infisical.ts` in ViralSync entfernt; Doku (`docs/SECRETS.md`) neu | Kein Aufruf von Infisical mehr im Repository von ViralSync | Owner löscht, Agent räumt Code |

## 5. Sicherheit und Rückweg

- **Kein Wert auf einem Bildschirm, in einer Datei oder in einem Protokoll.** Import nur über Pipe von Prozess zu Prozess; geprüft wird über Namen, Anzahl und Fassung.
- **Zwei Quellen gleichzeitig nur lesend.** Zwischen V4 und V8 wird in genau einer Quelle geschrieben: bis zur Umstellung einer Stufe in Infisical, danach im Tresor. Die andere ist eingefroren.
- **Rückweg je Stufe:** das Umgebungsprofil zurück auf `own`; der Adapter aus V3 wählt wieder Infisical. Kein Wert muss dafür bewegt werden, solange die Frist aus V5 und V7 läuft.
- **Zugänge:** lokal ein Lese-Token nur für `development`, höchstens 90 Tage. Produktion liest nur GitHub Actions per OIDC; kein Token für Produktion auf einem Rechner.
- **Was sich verschlechtert:** ViralSync hängt danach an der Verfügbarkeit der Agenten-API (L6) und an einem Schlüssel, `PROVIDER_KEYS_SECRET`. V1 ist deshalb Bedingung für V7, nicht Kür.

## 6. Aufwand und Reihenfolge

- V1 bis V3 sind Arbeit an der Plattform und an der CLI von ViralSync, ohne einen Wert zu bewegen. Sie können beginnen, sobald V0 erfüllt ist.
- V4 und V5 sind an einem Tag machbar und betreffen nur Dev.
- V6 ist der größte offene Punkt: die Weitergabe an Vercel gibt es noch nicht.
- V7 erst, wenn Dev mindestens eine Woche aus dem Tresor lief.

## 7. Entscheidungen des Owners

| Nr. | Frage | Empfehlung |
| --- | --- | --- |
| E1 | Produktionswerte von ViralSync in den Tresor der Plattform, oder nur Dev? | Erst nur Dev (V0 bis V5). Produktion nach V1 und einer Woche Betrieb. ADR 0023 bekommt dann einen Nachtrag: Konten bleiben getrennt, Werte liegen zentral. |
| E2 | Vercel: Abgleich aus dem Tresor bauen (L1), oder die Web-App von Vercel auf Cloudflare Workers ziehen, wo `pnpm vs deploy` die Werte ohnehin setzt? | Abgleich bauen. Ein Umzug des Hosters ist eine eigene Entscheidung und gehört nicht in diesen Plan. |
| E3 | Lokaler Zugang: Lese-Token im Schlüsselbund des Rechners, oder weiter die CLI der Plattform im Nachbar-Checkout? | Lese-Token im Schlüsselbund; so braucht ViralSync kein Checkout der Plattform. |
| E4 | Ausfall der Agenten-API (L6): hinnehmen, oder eine zweite Lesequelle (verschlüsselter Export im Konto von ViralSync)? | Für Dev hinnehmen. Vor V7 einen verschlüsselten Export je Release ablegen, der ohne die API lesbar ist. |
| E5 | Geteilte Anbieter-Zugänge (Stripe-Test, Sentry) als Gruppen im Tresor, damit andere Projekte sie mitnutzen? | Ja, aber erst nach V7; vorher eins zu eins übernehmen. |

## 8. Entschieden am 14.12.2026

Der Owner:
- **ViralSync bleibt vorerst in Infisical.** Kein Wert wird bewegt; die Schritte V4 bis V8 ruhen. Das Umgebungsprofil von ViralSync bleibt `mode: own`.
- **Die Plattform wird trotzdem so ausgebaut, dass sie unabhängig ist und mit mehr Projekten mitwächst.** Die Bausteine stehen in Abschnitt 9.
- **E2:** Der Abgleich nach Vercel wird gebaut.
- **E5:** Geteilte Gruppen ja, aber erst nach einem Umzug.
- **E1, E3, E4** sind nicht entschieden und werden erst mit einem Umzug wieder gestellt.

## 9. Bausteine für die Unabhängigkeit

Jeder Baustein nützt allen Projekten der Plattform, nicht nur ViralSync. Reihenfolge nach Risiko, das er abbaut.

| Nr. | Baustein | Was er löst | Braucht vom Owner |
| --- | --- | --- | --- |
| B1 | **Sicherung des Tresors** (gebaut am 14.12.2026, [ADR 0075](../architecture/decisions/0075-vault-backups.md); Ausliefern, Einrichten und Probe offen): verschlüsselter Export aller Variablen eines Mandanten und Wiederherstellung daraus, mit Probe | Heute gibt es keine Sicherung. Geht `PROVIDER_KEYS_SECRET` oder die Datenbank verloren, sind alle Werte weg (L7). | Ort entschieden: R2. Einmal `pnpm ugur vars backup init` mit einem Kennwort |
| B2 | **Schlüsselwechsel** (gebaut am 14.12.2026, [ADR 0076](../architecture/decisions/0076-key-store-rotation.md); auf Dev ausgeliefert; Probe offen): ein zweiter Schlüssel neben dem alten, Neuverschlüsseln aller Zeilen, dann der alte weg | `PROVIDER_KEYS_SECRET` schützt nicht nur den Tresor, sondern auch die Schlüssel der Modellanbieter, die GitHub App, Werkzeug-Server, Push und Rechner-Zugänge. Er lässt sich heute nicht wechseln, ohne alles unlesbar zu machen (L2). | nichts zum Bauen; ein echter Wechsel ist seine Entscheidung (`pnpm ugur api keys begin`) |
| B3 | **Abgleich zu Hostern** (gebaut am 14.12.2026, [ADR 0077](../architecture/decisions/0077-variables-to-hosters.md); auf Dev ausgeliefert; erster echter Lauf offen): Variablen einer Stufe aus dem Tresor in ein Vercel-Projekt schreiben, mit Trockenlauf und Protokoll | Projekte auf Vercel pflegen ihre Variablen sonst von Hand an zwei Orten (L1). | ein Vercel-Token je Team, im Tresor abgelegt |
| B4 | **Lese-Zugang für andere Repositories** (gebaut am 14.12.2026, [ADR 0078](../architecture/decisions/0078-vault-client-for-other-repositories.md); auf Dev ausgeliefert; erster echter Lauf offen): kleines Modul, das mit einem Lese-Token die Variablen einer Stufe holt und einen Befehl damit startet | Projekte außerhalb dieses Repositories können den Tresor heute nur über GitHub Actions nutzen (L5). | nichts |
| B5 | **Stufe aus dem Umgebungsprofil** (gebaut am 15.12.2026, [ADR 0079](../architecture/decisions/0079-vault-stage-from-environment-profile.md); auf Dev ausgeliefert; erster echter Lauf offen): Projekte, deren GitHub-Umgebungen anders heißen, erklären die Zuordnung im Profil | Der Tresor erkennt die Stufe nur an festen Namen (L3). | nichts |
| B6 | **Maschinen-Zugänge** (gebaut am 15.12.2026, [ADR 0080](../architecture/decisions/0080-machine-access-to-the-vault.md); auf Dev ausgeliefert; Bedienung im Office offen): je Projekt und Stufe ein Zugang für Agenten und lokale Auslieferung, mit Ablauf | Heute hängt jede Auslieferung von Hand an einer persönlichen Anmeldung, die abläuft. | Zugänge im jeweiligen Tresor anlegen |
| B7 | **Server liest alle Repositories eines Projekts** (ADR 0074, U6) und das Office zeigt das Profil (U5) | Die Plattform kennt die Zuordnung, liest aber nur das primäre Repository. | nichts |

Empfohlene Reihenfolge: B1, B2, B3, dann B4 bis B7. B1 und B2 zuerst, weil ohne sie jeder weitere Wert im Tresor ein Wert ohne Sicherung ist.

Ein Umzug von ViralSync (Abschnitt 4) wird erst wieder Thema, wenn B1 bis B5 gebaut sind und der Owner es will.
