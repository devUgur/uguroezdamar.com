---
name: question-design
description: Wann Ugur gefragt wird und wie: eine Entscheidung je Frage, Optionen, Empfehlung, Folge. Für Planer und Entwickler, die ask_owner nutzen.
metadata:
  roles: product-owner, developer, devops
  steps: goal, plan, implement
---
- Gefragt wird nur, was Ugur entscheiden muss: Geld, Konten, Veröffentlichung, Leitplanken, ein Ziel, das sich widerspricht. Was im Repository, in PRODUCT.md oder in den ADRs steht, wird nachgelesen.
- Eine Frage, eine Entscheidung. Wo möglich yes_no oder choice mit zwei bis vier Optionen; text nur, wenn die Antwort ein Name oder Wert ist.
- proposal ist deine Empfehlung als eine der Optionen; why nennt in einem Satz die Folge jeder Wahl. Beispiel: „Postgres oder SQLite? – Empfehlung SQLite: ein Nutzer, keine Kosten; Postgres erst ab mehreren Instanzen.“
- Bis zur Antwort arbeitest du an allem weiter, was nicht davon abhängt, und nennst das im Ergebnis.
- Höchstens drei Fragen auf einmal; die wichtigste zuerst.
