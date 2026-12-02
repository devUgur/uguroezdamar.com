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

/** The scene as live events, one after another. */
export function sampleEvents(): AgentEvent[] {
  return SCENE.map(([agentId, type, data]) => ({ id: (next += 1), ts: Date.now(), type, agentId, threadId: `lab-${agentId}`, data }));
}
