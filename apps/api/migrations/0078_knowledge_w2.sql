-- W2 of the knowledge plan (docs/product/knowledge-plan.md, ADR 0069): find more precisely.
--
-- A chunk may carry one or two sentences a cheap model wrote on where it stands and what it is about. They are
-- found with the chunk (full text and vector), never shown as its text. NULL: none, as before W2.
ALTER TABLE knowledge_chunks ADD COLUMN context TEXT;

-- A round keeps the switches it measured with, and what the fused order alone found: one round answers whether the
-- reranker helps, without a second one.
ALTER TABLE retrieval_rounds ADD COLUMN features TEXT NOT NULL DEFAULT '{}';
ALTER TABLE retrieval_rounds ADD COLUMN recall_fused REAL;
ALTER TABLE retrieval_rounds ADD COLUMN mrr_fused REAL;
