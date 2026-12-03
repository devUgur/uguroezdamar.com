import type { OfficeDelivery, OfficeInitiative } from "../../types";

/**
 * An initiative whose design waits for Ugur (orchestration plan O4), for the lab: text and two wireframes as the
 * Designer would answer, with the project's tokens as CSS variables.
 */
const NOW = 1_780_000_000;
const STYLE = "<style>:root{--bg:#faf7f2;--ink:#1f1b16;--line:#d9d2c5;--accent:#8a4b2a}body{margin:0;font:16px/1.5 system-ui;background:var(--bg);color:var(--ink)}main{max-width:40rem;margin:0 auto;padding:1.5rem}h1{font-family:Georgia,serif}.slot{border:1px dashed var(--line);border-radius:8px;padding:1rem;margin:.75rem 0}button{background:var(--accent);color:#fff;border:0;border-radius:6px;padding:.6rem 1rem}</style>";
const screen = (body: string) => `<!doctype html><html lang="de"><head><meta charset="utf-8">${STYLE}</head><body><main>${body}</main></body></html>`;

const START = screen('<h1>Termin wählen</h1><p>Freie Zeiten der nächsten zwei Wochen.</p><div class="slot">Kalender (Platzhalter: freie Tage)</div><div class="slot">Uhrzeiten des gewählten Tags</div><button>Weiter zu deinen Daten</button>');
const DONE = screen('<h1>Gebucht</h1><p>Dein Termin steht. Eine Bestätigung kommt per E-Mail.</p><div class="slot">Zusammenfassung: Tag, Uhrzeit, Ort</div><button>In den Kalender</button>');

const planning: OfficeDelivery = {
  id: "run-i2",
  taskId: "i2",
  status: "awaiting_acceptance",
  step: "design",
  rework: 0,
  note: "Entwurf wartet auf deine Freigabe",
  steps: [
    { step: "intake", label: "Eingang", agentId: "chef", threadId: "t-i2-intake", attempt: 1, status: "done", summary: "Buchung ohne Anruf." },
    { step: "design", label: "Entwurf", agentId: "designer", threadId: "t-i2-design", attempt: 1, status: "done", summary: "Zwei Bildschirme." },
  ],
};

export const LAB_DESIGN_INITIATIVE: OfficeInitiative = {
  id: "i2",
  projectId: "beispiel-b",
  title: "Termine online buchen",
  brief: "Kunden sollen einen Termin online buchen können, ohne anzurufen.",
  createdAt: NOW,
  planning,
  questions: [],
  artifacts: [
    { kind: "intake", version: 1, content: "Ziel: Buchung in drei Schritten, ohne Anruf.", agentId: "chef", createdAt: NOW },
    { kind: "design", version: 1, content: "", agentId: "designer", createdAt: NOW },
  ],
  backlog: {},
  design: {
    wanted: true,
    chosen: false,
    version: 1,
    text: "# Entwurf: Termine online buchen\n\nKunden buchen in drei Schritten: Termin wählen, Daten eingeben, Bestätigung.\n\n[Wireframe: start]\nKalender mit freien Tagen; leer: „Keine freien Termine in den nächsten zwei Wochen“.\n\n[Wireframe: bestaetigung]\nZusammenfassung und Kalender-Link.",
    screens: [
      { name: "start", html: START },
      { name: "bestaetigung", html: DONE },
    ],
    problems: [],
    path: "docs/design/termine-online-buchen.md",
    pullRequest: null,
  },
};
