-- Knowledge graph (ADR 0056, G1). Most of the graph is read from the tables that already hold it (tasks, sprints,
-- runs, reviews, seats); this table keeps only the edges no other table records: a ticket's pull requests and commits,
-- the files a commit touched, and the links and file mentions in the project's documentation. Every edge names what
-- wrote it (`origin`), so a re-indexed document replaces exactly its own edges, and its evidence (a URL or a source).
CREATE TABLE graph_edges (
  tenant_id TEXT NOT NULL,
  project_id TEXT NOT NULL,
  from_id TEXT NOT NULL,
  type TEXT NOT NULL,
  to_id TEXT NOT NULL,
  -- Name of the target when it has no row elsewhere: a pull request's title, a commit's message.
  to_label TEXT,
  origin TEXT NOT NULL,
  evidence TEXT,
  created_at INTEGER NOT NULL DEFAULT (unixepoch()),
  PRIMARY KEY (tenant_id, project_id, from_id, type, to_id)
);
CREATE INDEX idx_graph_edges_to ON graph_edges (tenant_id, project_id, to_id);
CREATE INDEX idx_graph_edges_origin ON graph_edges (tenant_id, project_id, origin);
