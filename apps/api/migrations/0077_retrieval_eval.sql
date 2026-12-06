-- W1 of the knowledge plan (docs/product/knowledge-plan.md, ADR 0069): does the search find what the agents need?
--
-- A case is a question with the sources the search must find, as the index names them ("file:docs/x.md",
-- "task:<id>"). Cases come from the owner or from real runs: a knowledge_search after which the agent still read
-- files with repo_read_file proposes those files. A proposal counts only after the owner confirmed it.
-- A round asks the search every confirmed case of a project once and keeps Recall@8 and MRR; no model judges.
CREATE TABLE retrieval_cases (
  id TEXT PRIMARY KEY,
  tenant_id TEXT NOT NULL,
  project_id TEXT NOT NULL,
  question TEXT NOT NULL,
  -- JSON array of sources.
  expected TEXT NOT NULL DEFAULT '[]',
  status TEXT NOT NULL DEFAULT 'proposed' CHECK (status IN ('proposed', 'confirmed', 'rejected')),
  origin TEXT NOT NULL DEFAULT 'owner' CHECK (origin IN ('owner', 'run')),
  source_run_id TEXT,
  created_by TEXT NOT NULL,
  created_at INTEGER NOT NULL DEFAULT (unixepoch()),
  decided_at INTEGER
);
-- The same question is one case: a rejected proposal is not proposed again.
CREATE UNIQUE INDEX retrieval_cases_question ON retrieval_cases (tenant_id, project_id, question);

CREATE TABLE retrieval_rounds (
  id TEXT PRIMARY KEY,
  tenant_id TEXT NOT NULL,
  project_id TEXT NOT NULL,
  label TEXT NOT NULL,
  cases INTEGER NOT NULL,
  recall_at_8 REAL,
  mrr REAL,
  mean_ms INTEGER,
  -- Questions whose answer used the vector index; each costs one embedding, the only cost of a round.
  with_vectors INTEGER NOT NULL DEFAULT 0,
  -- JSON array: per case its recall, the rank of the first right hit and the sources found.
  results TEXT NOT NULL DEFAULT '[]',
  created_by TEXT NOT NULL,
  created_at INTEGER NOT NULL DEFAULT (unixepoch())
);
CREATE INDEX retrieval_rounds_project ON retrieval_rounds (tenant_id, project_id, created_at);

-- Proposals are read from the tool calls of the last days by tool; without this every scan reads the whole table.
CREATE INDEX idx_tool_calls_tool_ts ON tool_calls (tool, ts);
