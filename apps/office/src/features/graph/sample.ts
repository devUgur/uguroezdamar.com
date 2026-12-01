import type { GraphNode, GraphView, Neighbor } from "./types";

/** A small made-up graph for /lab/graph: to look at the page while building it, without API and sign-in. */
const node = (id: string, type: GraphNode["type"], label: string, status?: string): GraphNode => ({ id, type, label, ...(status ? { status } : {}) });

const tasks = [
  node("task:t1", "task", "Login-Formular mit Validierung", "done"),
  node("task:t2", "task", "Login mit Passkey", "backlog"),
  node("task:t3", "task", "Sitzung nach 30 Tagen beenden", "in_progress"),
  node("task:t4", "task", "Fehlermeldungen übersetzen", "ready"),
];

const neighbors: Neighbor[] = [
  { direction: "out", edge: "part_of", node: node("task:epic", "epic", "Anmeldung", "in_progress"), evidence: "tasks" },
  { direction: "out", edge: "in_sprint", node: node("sprint:s1", "sprint", "Sprint 1: Login prüfbar", "active"), evidence: "tasks" },
  { direction: "out", edge: "assigned_to", node: node("agent:developer", "agent", "Entwickler"), evidence: "tasks" },
  { direction: "in", edge: "depends_on", node: tasks[1]!, evidence: "task_dependencies" },
  { direction: "in", edge: "worked_on", node: node("run:r1", "run", "Entwickler, task, 2026-11-30 14:02", "done"), evidence: "runs" },
  { direction: "in", edge: "worked_on", node: node("run:r2", "run", "Entwickler, task, 2026-11-30 15:40", "done"), evidence: "runs" },
  { direction: "in", edge: "reviewed", node: node("review:q1", "review", "QA: pass", "completed"), evidence: "task_reviews" },
  { direction: "out", edge: "committed", node: node("commit:a1b2c3d", "commit", "a1b2c3d Login-Formular mit Validierung"), evidence: "https://github.com/devUgur/example/commit/a1b2c3d" },
  { direction: "out", edge: "opened", node: node("pr:12", "pr", "#12 Login-Formular"), evidence: "https://github.com/devUgur/example/pull/12" },
];

export const SAMPLE_GRAPH: GraphView = {
  projectId: "beispiel",
  projectName: "Beispiel",
  query: { type: "task", node: "task:t1", depth: 1 },
  summary: {
    nodeTypes: ["project", "initiative", "epic", "story", "task", "sprint", "agent", "seat", "run", "review", "pr", "commit", "file", "doc"],
    edgeTypes: [],
    nodes: { project: 1, epic: 1, task: 4, sprint: 1, agent: 2, seat: 2, run: 9, review: 1, pr: 1, commit: 3, file: 14, doc: 23 },
    edges: { part_of: 30, depends_on: 2, in_sprint: 4, committed: 3, touches: 14, links: 41, mentions: 18 },
  },
  nodes: tasks,
  selected: { node: tasks[0]!, neighbors },
  error: null,
};
