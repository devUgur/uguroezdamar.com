-- Orchestration plan O3 (03.12.2026): DevOps builds its own tickets, on the developer's model. Its stored alias and
-- daily budget follow, but only where Ugur has not changed them himself.
UPDATE agents SET model_alias = 'coder' WHERE id = 'devops' AND model_alias = 'worker-cheap';
UPDATE agents SET daily_budget_usd = 1.0 WHERE id = 'devops' AND daily_budget_usd = 0.3;
