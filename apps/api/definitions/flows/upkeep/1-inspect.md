---
name: inspect
label: Durchsicht
role: devops
produces: report
brief: plan
---
Sieh das Projekt durch, ändere nichts. Der Auftrag nennt, was die Plattform schon weiß (alte Branches, liegende Pull Requests, Sicherheitsmeldungen); prüfe davon, was Arbeit macht. Lies dazu die Manifeste (package.json oder das Gegenstück) und README.md oder AGENTS.md und vergleiche sie mit dem Code: Befehle, die es nicht mehr gibt, Pfade, die nicht stimmen, Abhängigkeiten, die niemand einbindet. Nenne nur, was du nachgelesen hast, je mit Datei. Ob eine neuere Version eines Pakets erschienen ist, kannst du nicht nachsehen: behaupte es nicht. Ein Ticket lohnt sich nur, wenn jemand ohne es später länger braucht oder ein Fehler entsteht; Stil und Geschmack sind kein Grund. Ist nichts zu tun, schreib das in einem Satz und gib kein Ticket aus.
