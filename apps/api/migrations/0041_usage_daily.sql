-- Costs of model calls counted correctly, and their daily sums (ADR 0053).
--
-- 1. The prices a call was billed with, cached input and the hour included.
ALTER TABLE model_calls ADD COLUMN cache_read_usd_per_m REAL;
ALTER TABLE model_calls ADD COLUMN cache_write_usd_per_m REAL;
-- standard | peak | offpeak
ALTER TABLE model_calls ADD COLUMN price_tier TEXT;
-- What the call would have cost without the prompt cache.
ALTER TABLE model_calls ADD COLUMN uncached_usd REAL NOT NULL DEFAULT 0;

-- 2. Daily sums: budgets, the board and the usage page read these few rows instead of every call of the period.
--    '' stands for "none", because a primary key cannot hold NULL on every database.
CREATE TABLE usage_daily (
  tenant_id TEXT NOT NULL REFERENCES tenants(id),
  -- UTC day, YYYY-MM-DD
  day TEXT NOT NULL,
  agent_id TEXT NOT NULL DEFAULT '',
  project_id TEXT NOT NULL DEFAULT '',
  provider TEXT NOT NULL,
  model TEXT NOT NULL,
  calls INTEGER NOT NULL DEFAULT 0,
  errors INTEGER NOT NULL DEFAULT 0,
  tokens_in INTEGER NOT NULL DEFAULT 0,
  tokens_out INTEGER NOT NULL DEFAULT 0,
  cache_read_tokens INTEGER NOT NULL DEFAULT 0,
  cache_write_tokens INTEGER NOT NULL DEFAULT 0,
  cost_usd REAL NOT NULL DEFAULT 0,
  uncached_usd REAL NOT NULL DEFAULT 0,
  latency_ms INTEGER NOT NULL DEFAULT 0,
  timed_calls INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY (tenant_id, day, agent_id, project_id, provider, model)
);

-- 3. Correct what was counted wrong until now: DeepSeek bills cached input at a thirtieth to a fiftieth of the input
--    price and halves every price outside of its peak hours; the ledger counted both at the full peak price, about six
--    times too much. The old value stays reproducible: tokens_in * 1.32 (0.3) + tokens_out * 3.96 (1.2).
UPDATE model_calls SET price_tier = CASE
    WHEN strftime('%w', ts / 1000, 'unixepoch') IN ('0', '6') THEN 'offpeak'
    WHEN CAST(strftime('%H', ts / 1000, 'unixepoch') AS INTEGER) IN (1, 2, 3, 6, 7, 8, 9) THEN 'peak'
    ELSE 'offpeak' END
  WHERE provider = 'deepseek' AND status = 'ok' AND price_source = 'catalog';
UPDATE model_calls SET
    input_usd_per_m = input_usd_per_m * CASE price_tier WHEN 'offpeak' THEN 0.5 ELSE 1 END,
    output_usd_per_m = output_usd_per_m * CASE price_tier WHEN 'offpeak' THEN 0.5 ELSE 1 END,
    cache_read_usd_per_m = CASE WHEN model IN ('deepseek-flash', 'deepseek-chat') THEN 0.006 ELSE 0.044 END * CASE price_tier WHEN 'offpeak' THEN 0.5 ELSE 1 END
  WHERE provider = 'deepseek' AND price_tier IS NOT NULL;
UPDATE model_calls SET
    cost_usd = ((tokens_in - cache_read_tokens) * input_usd_per_m + cache_read_tokens * cache_read_usd_per_m + tokens_out * output_usd_per_m) / 1000000.0,
    uncached_usd = (tokens_in * input_usd_per_m + tokens_out * output_usd_per_m) / 1000000.0
  WHERE provider = 'deepseek' AND price_tier IS NOT NULL;
UPDATE model_calls SET uncached_usd = cost_usd WHERE price_tier IS NULL;
UPDATE runs SET cost_usd = (SELECT COALESCE(SUM(c.cost_usd), 0) FROM model_calls c WHERE c.tenant_id = runs.tenant_id AND c.run_id = runs.id)
  WHERE EXISTS (SELECT 1 FROM model_calls c WHERE c.tenant_id = runs.tenant_id AND c.run_id = runs.id);
UPDATE task_outcomes SET cost_usd = (SELECT COALESCE(SUM(c.cost_usd), 0) FROM model_calls c WHERE c.tenant_id = task_outcomes.tenant_id AND c.task_id = task_outcomes.task_id)
  WHERE EXISTS (SELECT 1 FROM model_calls c WHERE c.tenant_id = task_outcomes.tenant_id AND c.task_id = task_outcomes.task_id);
-- The transcript shows the cost of the event; the event knows its model, its tokens and its time.
UPDATE events SET cost_usd = (
    (tokens_in - COALESCE(json_extract(data, '$.cacheReadTokens'), 0)) * CASE WHEN json_extract(data, '$.model') IN ('deepseek/deepseek-flash', 'deepseek/deepseek-chat') THEN 0.3 ELSE 1.32 END
    + COALESCE(json_extract(data, '$.cacheReadTokens'), 0) * CASE WHEN json_extract(data, '$.model') IN ('deepseek/deepseek-flash', 'deepseek/deepseek-chat') THEN 0.006 ELSE 0.044 END
    + tokens_out * CASE WHEN json_extract(data, '$.model') IN ('deepseek/deepseek-flash', 'deepseek/deepseek-chat') THEN 1.2 ELSE 3.96 END
  ) / 1000000.0 * CASE
    WHEN strftime('%w', ts / 1000, 'unixepoch') IN ('0', '6') THEN 0.5
    WHEN CAST(strftime('%H', ts / 1000, 'unixepoch') AS INTEGER) IN (1, 2, 3, 6, 7, 8, 9) THEN 1
    ELSE 0.5 END
  WHERE type = 'model_result' AND cost_usd > 0 AND json_extract(data, '$.model') IN ('deepseek/deepseek-flash', 'deepseek/deepseek-chat', 'deepseek/deepseek-v4-pro', 'deepseek/deepseek-reasoner');

-- Older events do not say what came from the cache; the ledger does, for the same call of the same conversation.
UPDATE events SET cost_usd = (
    SELECT c.cost_usd FROM model_calls c
     WHERE c.tenant_id = events.tenant_id AND c.thread_id = events.thread_id AND c.tokens_in = events.tokens_in AND c.tokens_out = events.tokens_out LIMIT 1)
  WHERE type = 'model_result' AND cost_usd > 0 AND EXISTS (
    SELECT 1 FROM model_calls c
     WHERE c.tenant_id = events.tenant_id AND c.thread_id = events.thread_id AND c.tokens_in = events.tokens_in AND c.tokens_out = events.tokens_out);

-- 4. The sums of everything so far.
INSERT INTO usage_daily (tenant_id, day, agent_id, project_id, provider, model, calls, errors, tokens_in, tokens_out, cache_read_tokens, cache_write_tokens, cost_usd, uncached_usd, latency_ms, timed_calls)
  SELECT tenant_id, strftime('%Y-%m-%d', ts / 1000, 'unixepoch'), COALESCE(agent_id, ''), COALESCE(project_id, ''), provider, model,
         COUNT(*), SUM(CASE WHEN status = 'error' THEN 1 ELSE 0 END), SUM(tokens_in), SUM(tokens_out), SUM(cache_read_tokens), SUM(cache_write_tokens),
         SUM(cost_usd), SUM(uncached_usd), COALESCE(SUM(latency_ms), 0), SUM(CASE WHEN latency_ms IS NULL THEN 0 ELSE 1 END)
    FROM model_calls
   GROUP BY tenant_id, strftime('%Y-%m-%d', ts / 1000, 'unixepoch'), COALESCE(agent_id, ''), COALESCE(project_id, ''), provider, model;

-- Daily budgets no longer sum calls per agent, so this index would only cost a written row per call.
DROP INDEX IF EXISTS idx_model_calls_agent_ts;
