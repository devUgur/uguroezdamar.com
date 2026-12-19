---
name: ci-failure
order: 6
label: CI rot
on: ticket
start: check_failed
switch: autopilot
max-per-day: 2
finish: report
tickets: 1
ticket-status: ready
ticket-priority: urgent
---
