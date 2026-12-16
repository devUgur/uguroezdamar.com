---
name: investigate
label: Untersuchung
role: devops
produces: report
brief: implement
---
Die CI des Zielbranches ist rot. Finde die Ursache, ändere nichts. Lies mit ci_logs (ref = der Commit aus dem Ticket) die erste Fehlermeldung, dann mit repo_search_code und repo_read_file die Stelle, die sie auslöst. Der Bericht nennt: den gescheiterten Job, die Fehlermeldung im Wortlaut, die Ursache mit Datei und Zeile und was zu tun ist. Was du nicht belegen kannst, heißt Vermutung. Liegt die Ursache im Code, in einem Test oder in der Konfiguration des Repositorys, gib genau ein Ticket für die Reparatur aus. Liegt sie nicht dort (Konto gesperrt, Kontingent leer, Zugang fehlt, GitHub gestört), gib kein Ticket aus und schreib, was Ugur tun muss.
