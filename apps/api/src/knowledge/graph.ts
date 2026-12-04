import type { SqlPort } from "../platform/ports.ts";

/**
 * The knowledge graph of a project (ADR 0056, G1): who and what belongs together, with evidence, and without a single
 * model call. Most of it is read from the tables that already hold it; `graph_edges` adds what no table records
 * (pull requests, commits, touched files, links between documents). Built per request and project, so it is never
 * stale and needs no second copy of the work data.
 */
export const NODE_TYPES = ["project", "initiative", "epic", "story", "task", "sprint", "agent", "seat", "run", "review", "pr", "commit", "file", "doc", "decision"] as const;
export type NodeType = (typeof NODE_TYPES)[number];

export const EDGE_TYPES = [
  "part_of",
  "depends_on",
  "in_sprint",
  "assigned_to",
  "placed_on",
  "worked_on",
  "ran_by",
  "ran_on",
  "reviewed",
  "opened",
  "committed",
  "touches",
  "links",
  "mentions",
  // Between decisions (ADRs, W2): the newer one replaces, partly replaces or amends the older one.
  "supersedes",
  "partly_supersedes",
  "amends",
] as const;
export type EdgeType = (typeof EDGE_TYPES)[number];

export interface GraphNode {
  id: string;
  type: NodeType;
  label: string;
  status?: string;
}

export interface GraphEdge {
  from: string;
  type: EdgeType;
  to: string;
  /** Where the edge comes from: a URL, a document, or the table it was read from. */
  evidence?: string;
}

export interface Neighbor {
  direction: "out" | "in";
  edge: EdgeType;
  node: GraphNode;
  evidence?: string;
  /** For depth 2: the node between this one and the start. */
  via?: string;
}

/** Runs older than these are not part of the graph: the board and the usage pages hold the full history. */
const RUN_LIMIT = 200;
const EDGE_LIMIT = 5_000;

export class ProjectGraph {
  private readonly nodes = new Map<string, GraphNode>();
  private readonly out = new Map<string, GraphEdge[]>();
  private readonly into = new Map<string, GraphEdge[]>();

  constructor(nodes: GraphNode[], edges: GraphEdge[]) {
    for (const node of nodes) this.nodes.set(node.id, node);
    for (const edge of edges) {
      // An edge to a node nobody describes still counts: its id says what it is (a file, a commit).
      for (const id of [edge.from, edge.to]) if (!this.nodes.has(id)) this.nodes.set(id, implicitNode(id));
      push(this.out, edge.from, edge);
      push(this.into, edge.to, edge);
    }
  }

  node(id: string): GraphNode | undefined {
    return this.nodes.get(id);
  }

  /** Counts per node type and per edge type, for the overview. */
  summary(): { nodes: Partial<Record<NodeType, number>>; edges: Partial<Record<EdgeType, number>> } {
    const nodes: Partial<Record<NodeType, number>> = {};
    for (const node of this.nodes.values()) nodes[node.type] = (nodes[node.type] ?? 0) + 1;
    const edges: Partial<Record<EdgeType, number>> = {};
    for (const list of this.out.values()) for (const edge of list) edges[edge.type] = (edges[edge.type] ?? 0) + 1;
    return { nodes, edges };
  }

  /** Nodes of a type, or whose label or id contains the query; at most `limit`, sorted by label. */
  list(options: { type?: NodeType; query?: string; limit?: number } = {}): GraphNode[] {
    const query = options.query?.trim().toLowerCase();
    return [...this.nodes.values()]
      .filter((node) => (!options.type || node.type === options.type) && (!query || node.label.toLowerCase().includes(query) || node.id.toLowerCase().includes(query)))
      .sort((a, b) => a.label.localeCompare(b.label))
      .slice(0, options.limit ?? 200);
  }

  /**
   * The node a reference means: an id ("task:…", "file:…"), a path, or the best label match. Agents and people name
   * things the way they see them; this keeps them from having to know the id scheme.
   */
  resolve(reference: string): GraphNode | undefined {
    const ref = reference.trim();
    if (!ref) return undefined;
    const direct = this.nodes.get(ref) ?? this.nodes.get(`file:${ref.replace(/^\/+/, "")}`) ?? this.nodes.get(`doc:${ref.replace(/^\/+/, "")}`);
    if (direct) return direct;
    const lower = ref.toLowerCase();
    const matches = [...this.nodes.values()].filter((node) => node.label.toLowerCase().includes(lower));
    // The shortest label is the closest match: "Login" finds the ticket "Login" before "Login mit Passkey".
    return matches.sort((a, b) => a.label.length - b.label.length)[0];
  }

  /** Neighbours up to depth 2, optionally only along some edge types; at most `limit`. */
  neighbors(id: string, options: { depth?: number; edges?: readonly EdgeType[]; limit?: number } = {}): Neighbor[] {
    const depth = Math.min(Math.max(options.depth ?? 1, 1), 2);
    const limit = options.limit ?? 60;
    const allowed = options.edges?.length ? new Set(options.edges) : null;
    const seen = new Set([id]);
    const found: Neighbor[] = [];
    let frontier = [id];
    for (let level = 1; level <= depth && found.length < limit; level += 1) {
      const next: string[] = [];
      for (const from of frontier) {
        for (const neighbor of this.adjacent(from, allowed)) {
          if (seen.has(neighbor.node.id)) continue;
          seen.add(neighbor.node.id);
          found.push(level > 1 ? { ...neighbor, via: from } : neighbor);
          next.push(neighbor.node.id);
          if (found.length >= limit) break;
        }
        if (found.length >= limit) break;
      }
      frontier = next;
    }
    return found;
  }

  private adjacent(id: string, allowed: Set<EdgeType> | null): Neighbor[] {
    const outgoing = (this.out.get(id) ?? []).filter((edge) => !allowed || allowed.has(edge.type)).map((edge) => ({ direction: "out" as const, edge: edge.type, node: this.nodes.get(edge.to)!, evidence: edge.evidence }));
    const incoming = (this.into.get(id) ?? []).filter((edge) => !allowed || allowed.has(edge.type)).map((edge) => ({ direction: "in" as const, edge: edge.type, node: this.nodes.get(edge.from)!, evidence: edge.evidence }));
    return [...outgoing, ...incoming];
  }
}

function push(map: Map<string, GraphEdge[]>, key: string, edge: GraphEdge): void {
  const list = map.get(key);
  if (list) list.push(edge);
  else map.set(key, [edge]);
}

/** A node known only from its id: files, commits and documents mentioned by an edge. */
export function implicitNode(id: string): GraphNode {
  const colon = id.indexOf(":");
  const prefix = id.slice(0, colon);
  const rest = id.slice(colon + 1);
  if (prefix === "doc" && isDecisionPath(rest)) return { id, type: "decision", label: decisionLabel(rest) };
  const type: NodeType = (NODE_TYPES as readonly string[]).includes(prefix) ? (prefix as NodeType) : "file";
  return { id, type, label: type === "commit" ? rest.slice(0, 7) : rest };
}

/** The id of a seat: a machine's seat id as runs and tasks hold it ("node:<id>"), or the cloud. */
export const seatNode = (seatId: string | null | undefined) => `seat:${seatId || "cloud"}`;

interface TaskRow {
  id: string;
  kind: string | null;
  title: string;
  status: string;
  parent_id: string | null;
  sprint_id: string | null;
  agent_id: string | null;
  seat_id: string | null;
}

/** Reads the graph of one project. */
export async function loadProjectGraph(db: SqlPort, tenantId: string, projectId: string): Promise<ProjectGraph> {
  const [project, tasks, dependencies, sprints, runs, reviews, recorded, docs, agents, machines] = await Promise.all([
    db.prepare("SELECT id, name, repo FROM projects WHERE tenant_id = ? AND id = ?").bind(tenantId, projectId).first<{ id: string; name: string; repo: string | null }>(),
    db.prepare("SELECT id, kind, title, status, parent_id, sprint_id, agent_id, seat_id FROM tasks WHERE tenant_id = ? AND project_id = ?").bind(tenantId, projectId).all<TaskRow>(),
    db.prepare(
      "SELECT d.task_id, d.depends_on FROM task_dependencies d JOIN tasks t ON t.tenant_id = d.tenant_id AND t.id = d.task_id WHERE d.tenant_id = ? AND t.project_id = ?",
    ).bind(tenantId, projectId).all<{ task_id: string; depends_on: string }>(),
    db.prepare("SELECT id, name, goal, status FROM sprints WHERE tenant_id = ? AND project_id = ?").bind(tenantId, projectId).all<{ id: string; name: string; goal: string | null; status: string }>(),
    db.prepare(
      "SELECT id, agent_id, task_id, kind, status, seat_id, started_at FROM runs WHERE tenant_id = ? AND project_id = ? ORDER BY started_at DESC LIMIT ?",
    ).bind(tenantId, projectId, RUN_LIMIT).all<{ id: string; agent_id: string; task_id: string | null; kind: string; status: string; seat_id: string | null; started_at: number }>(),
    db.prepare(
      "SELECT r.id, r.task_id, r.reviewer_agent_id, r.verdict, r.status FROM task_reviews r JOIN tasks t ON t.tenant_id = r.tenant_id AND t.id = r.task_id WHERE r.tenant_id = ? AND t.project_id = ?",
    ).bind(tenantId, projectId).all<{ id: string; task_id: string; reviewer_agent_id: string; verdict: string | null; status: string }>(),
    db.prepare("SELECT from_id, type, to_id, to_label, evidence FROM graph_edges WHERE tenant_id = ? AND project_id = ? ORDER BY created_at DESC LIMIT ?")
      .bind(tenantId, projectId, EDGE_LIMIT)
      .all<{ from_id: string; type: string; to_id: string; to_label: string | null; evidence: string | null }>(),
    db.prepare("SELECT source FROM knowledge_sources WHERE tenant_id = ? AND project_id = ? AND source LIKE 'file:%'").bind(tenantId, projectId).all<{ source: string }>(),
    db.prepare("SELECT id, name FROM agents").all<{ id: string; name: string }>(),
    db.prepare("SELECT id, name FROM execution_nodes WHERE tenant_id = ?").bind(tenantId).all<{ id: string; name: string }>(),
  ]);

  const nodes: GraphNode[] = [];
  const edges: GraphEdge[] = [];
  const projectNode = `project:${projectId}`;
  nodes.push({ id: projectNode, type: "project", label: project?.name ?? projectId });

  const agentNames = new Map(agents.results.map((row) => [row.id, row.name]));
  const machineNames = new Map(machines.results.map((row) => [`node:${row.id}`, row.name]));
  const agentIds = new Set<string>();
  const seatIds = new Set<string>();
  const useAgent = (id: string) => (agentIds.add(id), `agent:${id}`);
  const useSeat = (id: string | null) => (seatIds.add(id || "cloud"), seatNode(id));

  const taskIds = new Set(tasks.results.map((row) => row.id));
  for (const task of tasks.results) {
    const type: NodeType = task.kind === "initiative" || task.kind === "epic" || task.kind === "story" ? task.kind : "task";
    const id = `task:${task.id}`;
    nodes.push({ id, type, label: task.title, status: task.status });
    const parent = task.parent_id && taskIds.has(task.parent_id) ? `task:${task.parent_id}` : projectNode;
    edges.push({ from: id, type: "part_of", to: parent, evidence: "tasks" });
    if (task.sprint_id) edges.push({ from: id, type: "in_sprint", to: `sprint:${task.sprint_id}`, evidence: "tasks" });
    if (task.agent_id) edges.push({ from: id, type: "assigned_to", to: useAgent(task.agent_id), evidence: "tasks" });
    if (task.seat_id) edges.push({ from: id, type: "placed_on", to: useSeat(task.seat_id), evidence: "tasks" });
  }
  for (const row of dependencies.results) edges.push({ from: `task:${row.task_id}`, type: "depends_on", to: `task:${row.depends_on}`, evidence: "task_dependencies" });
  for (const sprint of sprints.results) {
    nodes.push({ id: `sprint:${sprint.id}`, type: "sprint", label: sprint.goal ? `${sprint.name}: ${sprint.goal}` : sprint.name, status: sprint.status });
    edges.push({ from: `sprint:${sprint.id}`, type: "part_of", to: projectNode, evidence: "sprints" });
  }
  for (const run of runs.results) {
    const id = `run:${run.id}`;
    const day = new Date(run.started_at).toISOString().slice(0, 16).replace("T", " ");
    nodes.push({ id, type: "run", label: `${agentNames.get(run.agent_id) ?? run.agent_id}, ${run.kind}, ${day}`, status: run.status });
    edges.push({ from: id, type: "ran_by", to: useAgent(run.agent_id), evidence: "runs" });
    edges.push({ from: id, type: "ran_on", to: useSeat(run.seat_id), evidence: "runs" });
    if (run.task_id && taskIds.has(run.task_id)) edges.push({ from: id, type: "worked_on", to: `task:${run.task_id}`, evidence: "runs" });
  }
  for (const review of reviews.results) {
    const id = `review:${review.id}`;
    nodes.push({ id, type: "review", label: `QA: ${review.verdict ?? review.status}`, status: review.status });
    edges.push({ from: id, type: "reviewed", to: `task:${review.task_id}`, evidence: "task_reviews" });
    edges.push({ from: id, type: "ran_by", to: useAgent(review.reviewer_agent_id), evidence: "task_reviews" });
  }
  for (const source of docs.results) {
    const path = source.source.slice("file:".length);
    nodes.push(implicitNode(`doc:${path}`));
    edges.push({ from: `doc:${path}`, type: "part_of", to: projectNode, evidence: "knowledge_sources" });
  }
  const replaced = new Map<string, string>();
  for (const row of recorded.results) {
    if (!(EDGE_TYPES as readonly string[]).includes(row.type)) continue;
    if (row.to_label) nodes.push({ ...implicitNode(row.to_id), label: row.to_label });
    edges.push({ from: row.from_id, type: row.type as EdgeType, to: row.to_id, evidence: row.evidence ?? undefined });
    if (row.type === "supersedes") replaced.set(row.to_id, "ersetzt");
    else if (row.type === "partly_supersedes" && !replaced.has(row.to_id)) replaced.set(row.to_id, "teilweise ersetzt");
  }
  // A decision another one replaces carries it as its status, so a list of ADRs shows which still hold.
  for (const node of nodes) if (node.type === "decision" && replaced.has(node.id)) node.status = replaced.get(node.id);
  for (const id of agentIds) nodes.push({ id: `agent:${id}`, type: "agent", label: agentNames.get(id) ?? id });
  for (const id of seatIds) nodes.push({ id: seatNode(id), type: "seat", label: id === "cloud" ? "Cloud" : (machineNames.get(id) ?? id) });
  return new ProjectGraph(dedupe(nodes), edges);
}

/** The last description of a node wins; a recorded label (a PR's title) replaces an implicit one. */
function dedupe(nodes: GraphNode[]): GraphNode[] {
  const byId = new Map<string, GraphNode>();
  for (const node of nodes) byId.set(node.id, node);
  return [...byId.values()];
}

// Recorded edges -------------------------------------------------------------------------------------------------

export interface RecordedEdge {
  from: string;
  type: EdgeType;
  to: string;
  toLabel?: string;
  evidence?: string;
}

/** Stores edges no table records. Repeating them changes nothing but label and evidence. Never throws: the graph is a view. */
export async function recordEdges(db: SqlPort, input: { tenantId: string; projectId: string; origin: string; edges: RecordedEdge[] }): Promise<void> {
  if (!input.projectId || !input.edges.length) return;
  try {
    const statements = input.edges.map((edge) =>
      db
        .prepare(
          `INSERT INTO graph_edges (tenant_id, project_id, from_id, type, to_id, to_label, origin, evidence) VALUES (?, ?, ?, ?, ?, ?, ?, ?)
           ON CONFLICT (tenant_id, project_id, from_id, type, to_id) DO UPDATE SET to_label = excluded.to_label, evidence = excluded.evidence`,
        )
        .bind(input.tenantId, input.projectId, edge.from, edge.type, edge.to, edge.toLabel ?? null, input.origin, edge.evidence ?? null),
    );
    for (let start = 0; start < statements.length; start += 90) await db.batch(statements.slice(start, start + 90));
  } catch (error) {
    console.error("graph edges not recorded", input.origin, error instanceof Error ? error.message : error);
  }
}

/** Removes the edges one origin wrote, e.g. a document before it is indexed again or after it was deleted. */
export async function removeEdges(db: SqlPort, tenantId: string, projectId: string, origin: string): Promise<void> {
  await db.prepare("DELETE FROM graph_edges WHERE tenant_id = ? AND project_id = ? AND origin = ?").bind(tenantId, projectId, origin).run();
}

/** Where a tool's edges start: the ticket of the run, or the agent when it works outside one. */
export const actorNode = (context: { taskId?: string; agentId: string }) => (context.taskId ? `task:${context.taskId}` : `agent:${context.agentId}`);

// Documents ------------------------------------------------------------------------------------------------------

const MARKDOWN_LINK = /\]\(([^)\s#]+\.mdx?)(?:#[^)]*)?\)/g;
const CODE_PATH = /`((?:apps|packages|tooling|tests|docs|src|scripts|\.github)\/[\w./@[\]-]+\.[a-z0-9]{1,5})`/g;
const DOC_EDGES_PER_FILE = 80;

/** Joins a relative link to the directory of the document it stands in. */
export function resolvePath(fromFile: string, link: string): string | null {
  if (/^[a-z]+:/i.test(link)) return null;
  const parts = link.startsWith("/") ? [] : fromFile.split("/").slice(0, -1);
  for (const part of link.replace(/^\/+/, "").split("/")) {
    if (part === "..") {
      if (!parts.length) return null;
      parts.pop();
    } else if (part && part !== ".") parts.push(part);
  }
  return parts.join("/");
}

/**
 * The edges a document gives: links to other documents and code paths it names in backticks, and for an ADR what it
 * replaces or amends. Plain text only, so a repository's documentation becomes part of the graph without a model
 * reading it. `decisions` are the ADR paths of the repository, to find an ADR its header names only by number.
 */
export function documentEdges(path: string, text: string, decisions: readonly string[] = []): RecordedEdge[] {
  const from = `doc:${path}`;
  const edges = new Map<string, RecordedEdge>();
  // Decisions first: the cap on edges per document must never cut what says an ADR no longer holds.
  for (const edge of decisionEdges(path, text, decisions)) edges.set(`${edge.type} ${edge.from} ${edge.to}`, edge);
  for (const match of text.matchAll(MARKDOWN_LINK)) {
    const target = resolvePath(path, match[1] ?? "");
    if (target && target !== path) edges.set(`links ${target}`, { from, type: "links", to: `doc:${target}`, evidence: path });
  }
  for (const match of text.matchAll(CODE_PATH)) {
    const target = match[1] ?? "";
    if (/\.mdx?$/.test(target)) edges.set(`links ${target}`, { from, type: "links", to: `doc:${target}`, evidence: path });
    else edges.set(`mentions ${target}`, { from, type: "mentions", to: `file:${target}`, evidence: path });
  }
  return [...edges.values()].slice(0, DOC_EDGES_PER_FILE);
}

/** Replaces the edges of one document: what it no longer links to is gone after the next indexing. */
export async function replaceDocumentEdges(db: SqlPort, tenantId: string, projectId: string, path: string, text: string, decisions: readonly string[] = []): Promise<void> {
  const origin = `doc:${path}`;
  try {
    await removeEdges(db, tenantId, projectId, origin);
  } catch (error) {
    console.error("graph edges not removed", origin, error instanceof Error ? error.message : error);
  }
  await recordEdges(db, { tenantId, projectId, origin, edges: documentEdges(path, text, decisions) });
}

// Decisions ------------------------------------------------------------------------------------------------------

const DECISION_PATH = /(^|\/)(decisions|adrs?)\/(\d{3,4})-[^/]+\.mdx?$/i;

/** An ADR: a numbered Markdown file in a folder named decisions or adr. */
export const isDecisionPath = (path: string) => DECISION_PATH.test(path);

export const decisionNumber = (path: string) => path.match(DECISION_PATH)?.[3] ?? null;

/** "ADR 0069 · knowledge-system-stage-3" from the file name. */
export function decisionLabel(path: string): string {
  const file = path.split("/").pop() ?? path;
  const number = decisionNumber(path);
  const slug = file.replace(/\.mdx?$/i, "").replace(/^\d{3,4}-/, "");
  return number ? `ADR ${number} · ${slug}` : file;
}

/** The ADR with this number, preferring the folder of the one that names it. */
function decisionPath(number: string, near: string, decisions: readonly string[]): string | null {
  const folder = near.split("/").slice(0, -1).join("/");
  const candidates = decisions.filter((path) => decisionNumber(path) === number.padStart(4, "0") || decisionNumber(path) === number);
  return candidates.find((path) => path.split("/").slice(0, -1).join("/") === folder) ?? candidates[0] ?? null;
}

/** The ADRs a header line names: by link where it has one, else by number. */
function referencedDecisions(path: string, line: string, decisions: readonly string[]): string[] {
  const found = new Set<string>();
  const linked = new Set<string>();
  for (const match of line.matchAll(/\[[^\]]*?ADR\s+(\d{3,4})[^\]]*\]\(([^)\s#]+\.mdx?)(?:#[^)]*)?\)/gi)) {
    const target = resolvePath(path, match[2] ?? "");
    if (target && isDecisionPath(target)) found.add(target);
    linked.add(match[1] ?? "");
  }
  for (const match of line.matchAll(/ADR\s+(\d{3,4})/gi)) {
    const number = match[1] ?? "";
    if (linked.has(number)) continue;
    const target = decisionPath(number, path, decisions);
    if (target) found.add(target);
  }
  found.delete(path);
  return [...found];
}

/** A replacement that names a part (a point, a section, "teilweise") replaces only that part. */
const PARTIAL = /teilweise|punkte?\s|abschnitt|entscheidungen?\s+\d|\baus\s+\[?adr|\bin\s+adr\b|geändert/i;

/** A status that replaces only parts: "ersetzt — Inhaltsmodell durch ADR 0019, …", but not "superseded — ersetzt durch". */
const partialStatus = (line: string) => PARTIAL.test(line) || (/[—–]/.test(line) && !/[—–]\s*(ersetzt|superseded)\s+durch/i.test(line));

/**
 * What an ADR's header says about other ADRs. Two places hold it: its own key lines ("Ersetzt: ADR 0036",
 * "Ergänzt: ADR 0037") and the status of the older one ("ersetzt durch ADR 0064", "ergänzt durch ADR 0030"). Both
 * give the same edge, from the newer to the older decision. "Bezug" names related ADRs and gives none.
 */
export function decisionEdges(path: string, text: string, decisions: readonly string[] = []): RecordedEdge[] {
  if (!isDecisionPath(path)) return [];
  const edges: RecordedEdge[] = [];
  const self = `doc:${path}`;
  const add = (from: string, type: EdgeType, to: string, line: string) => edges.push({ from: `doc:${from}`, type, to: `doc:${to}`, evidence: `${path}: ${line.slice(0, 200)}` });
  let inStatus = false;
  for (const raw of header(text)) {
    const heading = raw.match(/^#{2,}\s+(.+)/);
    if (heading) {
      inStatus = /^status\b/i.test(heading[1]!.trim());
      continue;
    }
    const line = raw.replace(/\*\*/g, "").trim();
    if (!line) continue;
    const key = line.match(/^[-*]\s*([^:]{1,40}):/)?.[1]?.trim().toLowerCase() ?? null;
    if (key?.startsWith("bezug")) continue;
    const refs = referencedDecisions(path, line, decisions);
    if (!refs.length) continue;
    if (key === "status" || (inStatus && !key)) {
      // The status of this ADR says what replaced or amended it.
      const type: EdgeType | null = /(superseded|ersetzt)/i.test(line) ? (partialStatus(line) ? "partly_supersedes" : "supersedes") : /geändert/i.test(line) ? "partly_supersedes" : /ergänzt durch/i.test(line) ? "amends" : null;
      if (type) for (const ref of refs) add(ref, type, path, line);
    } else if (key?.startsWith("ersetzt")) {
      for (const ref of refs) add(path, PARTIAL.test(line) ? "partly_supersedes" : "supersedes", ref, line);
    } else if (key?.startsWith("teilweise geändert")) {
      // "Teilweise geändert: Punkt 2 durch ADR 0062": the named one changed this one.
      for (const ref of refs) add(ref, "partly_supersedes", path, line);
    } else if (key?.startsWith("ergänzt")) {
      for (const ref of refs) add(path, "amends", ref, line);
    }
  }
  return edges.filter((edge) => edge.from !== edge.to && (edge.from === self || edge.to === self));
}

/** The lines before the first section that is not the status: title, key lines and a "## Status" section. */
function header(text: string): string[] {
  const lines = text.replace(/\r\n/g, "\n").split("\n").slice(0, 60);
  const end = lines.findIndex((line, index) => index > 0 && /^#{2,}\s+/.test(line) && !/^#{2,}\s+status\b/i.test(line));
  return (end === -1 ? lines : lines.slice(0, end)).slice(1);
}

const RELATION: Partial<Record<EdgeType, string>> = { supersedes: "ersetzt durch", partly_supersedes: "teilweise ersetzt durch", amends: "ergänzt durch" };

/**
 * For each of these documents, what the graph says about it as a decision: "ersetzt durch ADR 0064 (path)". Goes
 * with search hits so an agent does not follow a rule that no longer holds.
 */
export async function decisionNotes(db: SqlPort, tenantId: string, projectId: string, paths: readonly string[]): Promise<Map<string, string[]>> {
  const decisionPaths = paths.filter(isDecisionPath);
  const notes = new Map<string, string[]>();
  if (!decisionPaths.length) return notes;
  const { results } = await db
    .prepare(
      `SELECT from_id, type, to_id FROM graph_edges WHERE tenant_id = ? AND project_id = ? AND type IN ('supersedes', 'partly_supersedes', 'amends')
         AND to_id IN (${decisionPaths.map(() => "?").join(",")}) ORDER BY from_id`,
    )
    .bind(tenantId, projectId, ...decisionPaths.map((path) => `doc:${path}`))
    .all<{ from_id: string; type: EdgeType; to_id: string }>();
  // Replacement before amendment: it is what an agent must not miss.
  const order: EdgeType[] = ["supersedes", "partly_supersedes", "amends"];
  const said = new Set<string>();
  for (const row of [...results].sort((a, b) => order.indexOf(a.type) - order.indexOf(b.type))) {
    // Both ADRs may state the relation, in different words: one line per pair, the strongest.
    if (said.has(`${row.from_id} ${row.to_id}`)) continue;
    said.add(`${row.from_id} ${row.to_id}`);
    const path = row.to_id.slice("doc:".length);
    const by = row.from_id.slice("doc:".length);
    const number = decisionNumber(by);
    const line = `${RELATION[row.type] ?? row.type} ${number ? `ADR ${number} ` : ""}(${by})`;
    notes.set(path, [...(notes.get(path) ?? []), line]);
  }
  return notes;
}

// For agents -----------------------------------------------------------------------------------------------------

/** One neighbour as a line: compact, because it goes into the model's context. */
export function neighborLine(neighbor: Neighbor): string {
  const arrow = neighbor.direction === "out" ? `→${neighbor.edge}` : `←${neighbor.edge}`;
  const status = neighbor.node.status ? ` [${neighbor.node.status}]` : "";
  const via = neighbor.via ? ` (über ${neighbor.via})` : "";
  return `${arrow} ${neighbor.node.id} „${neighbor.node.label.slice(0, 100)}“${status}${via}`;
}
