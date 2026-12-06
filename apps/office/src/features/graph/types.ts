/** The knowledge graph as the agents API serves it (ADR 0056, G1). */
export type NodeType = "project" | "initiative" | "epic" | "story" | "task" | "sprint" | "agent" | "seat" | "run" | "review" | "pr" | "commit" | "file" | "doc" | "decision";
export type EdgeType =
  | "part_of"
  | "depends_on"
  | "in_sprint"
  | "assigned_to"
  | "placed_on"
  | "worked_on"
  | "ran_by"
  | "ran_on"
  | "reviewed"
  | "opened"
  | "committed"
  | "touches"
  | "links"
  | "mentions"
  | "supersedes"
  | "partly_supersedes"
  | "amends";

export interface GraphNode {
  id: string;
  type: NodeType;
  label: string;
  status?: string;
}

export interface Neighbor {
  direction: "out" | "in";
  edge: EdgeType;
  node: GraphNode;
  evidence?: string;
  via?: string;
}

export interface GraphSummary {
  nodeTypes: NodeType[];
  edgeTypes: EdgeType[];
  nodes: Partial<Record<NodeType, number>>;
  edges: Partial<Record<EdgeType, number>>;
}

/** What the page shows: the URL holds the choice, so every view can be linked and reloaded. */
export interface GraphQuery {
  type?: NodeType;
  q?: string;
  node?: string;
  depth: 1 | 2;
}

export interface GraphView {
  projectId: string;
  projectName: string;
  query: GraphQuery;
  summary: GraphSummary | null;
  nodes: GraphNode[];
  selected: { node: GraphNode; neighbors: Neighbor[] } | null;
  error: string | null;
}
