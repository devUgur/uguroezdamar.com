import type { AgentEvent } from "../../types";

/** A short scene for the world lab: an order to several agents, and what they say and do about it. */
const SCENE: [string, string, Record<string, unknown>][] = [
  ["chef", "user_message", { text: "Bitte bereitet das Release für Freitag vor." }],
  ["developer", "user_message", { text: "Bitte bereitet das Release für Freitag vor." }],
  ["chef", "model_result", { text: "Ich schaue zuerst, welche Tickets für Freitag noch offen sind, und frage dann den Tech Lead." }],
  ["chef", "tool_call", { tool: "list_tasks", args: "{\"status\":\"in_progress\"}" }],
  ["developer", "coder_step", { kind: "text", text: "Ich lese zuerst die README und das Changelog, damit die Versionsnummer stimmt." }],
  ["developer", "coder_step", { kind: "tool_call", tool: "Read", args: "{\"file_path\":\"CHANGELOG.md\"}" }],
  ["developer", "coder_step", { kind: "tool_call", tool: "Edit", args: "{\"file_path\":\"package.json\"}" }],
  ["tech-lead", "tool_call", { tool: "repo_read_file", args: "{\"path\":\"docs/architecture/README.md\"}" }],
  ["chef", "message", { text: "Zwei Tickets sind noch offen. Der Entwickler kümmert sich um die Version, der Tech Lead prüft die Architektur-Doku.\n\nEin langer Text wird nicht mehr abgeschnitten: Er kommt in mehreren Blasen nacheinander, jede schiebt die älteren nach oben. So bleibt lesbar, was gesagt wurde, bis es oben aus dem Bild geht." }],
  ["chef", "agent_handoff", { phase: "workflow", step: "plan", from: "chef", to: "product-owner" }],
  ["product-owner", "tool_call", { tool: "ask_owner", args: "{\"questions\":[{\"question\":\"Soll das Release auch die neue Startseite enthalten?\"},{\"question\":\"Reicht ein Changelog auf Englisch?\"}]}" }],
  ["devops", "approval_requested", { tool: "deploy", summary: "Deploy nach office-dev" }],
  ["reviewer", "error", { message: "Tests konnten nicht starten" }],
];

let next = 1_000_000;

/** An answer as a model writes it, in the bursts the API sends: about one a second. */
const WRITTEN = [
  "Ich habe mir das Release angesehen. Drei Dinge sind noch offen, bevor wir am Freitag ausliefern können:\n\n",
  "1. Das Changelog nennt die neue Startseite noch nicht. Ich ergänze den Abschnitt und verlinke die beiden Tickets, damit jeder sieht, was sich für Besucher ändert.\n2. Die Versionsnummer in der package.json steht noch auf der letzten Vorabversion. ",
  "Die hebe ich an, sobald die Tests grün sind.\n3. Der Smoke-Test gegen die Vorschau läuft, braucht aber noch die neue Route.\n\nWenn du einverstanden bist, fange ich mit dem Changelog an und melde mich, ",
  "sobald alles bereit für deinen Blick ist. Das dauert ungefähr eine halbe Stunde.",
];
const BURST_MS = 1_000;

export interface SampleStep {
  /** When it happens, counted from the start (ms). */
  after: number;
  event?: AgentEvent;
  /** Text written live, as one burst. */
  text?: string;
}

/** An order, the answer written live in bursts, and then the events that store it: what a real run sends. */
export function sampleStream(agentId = "chef"): { agentId: string; steps: SampleStep[] } {
  const event = (type: string, data: Record<string, unknown>): AgentEvent => ({ id: (next += 1), ts: Date.now(), type, agentId, threadId: `lab-${agentId}`, data });
  const end = (WRITTEN.length + 1) * BURST_MS;
  return {
    agentId,
    steps: [
      { after: 0, event: event("user_message", { text: "Was fehlt noch für das Release am Freitag?" }) },
      { after: 300, event: event("thinking", { step: 1 }) },
      ...WRITTEN.map((text, index): SampleStep => ({ after: (index + 1) * BURST_MS, text })),
      { after: end, event: event("model_result", { step: 1 }) },
      { after: end + 150, event: event("message", { step: 1, text: WRITTEN.join("") }) },
    ],
  };
}

/** The scene as live events, one after another. */
export function sampleEvents(): AgentEvent[] {
  return SCENE.map(([agentId, type, data]) => ({ id: (next += 1), ts: Date.now(), type, agentId, threadId: `lab-${agentId}`, data }));
}
