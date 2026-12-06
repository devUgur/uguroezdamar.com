-- Orchestration plan O4 (03.12.2026): the Designer. Before an initiative with a user interface is planned, the Designer
-- draws its screens as HTML wireframes; Ugur approves them, and the platform commits them as docs/design/ in a pull
-- request. Prompt, tools and skills live in apps/api/definitions/agents/designer/; here its role, desk and budget.
INSERT OR IGNORE INTO role_profiles (id, department_id, name, purpose, responsibilities, capabilities) VALUES
  ('designer', 'product', 'Designer', 'Oberflächen eines Vorhabens entwerfen, bevor sie geplant und gebaut werden.', '["Bildschirme und Abläufe als Wireframes zeichnen","Zustände (leer, lädt, Fehler) und Barrierefreiheit festlegen","Gestaltung des Projekts übernehmen, nicht neu erfinden"]', '["ux-design","wireframes"]');

INSERT OR IGNORE INTO agent_definitions (id, role_id, runtime_key, version) VALUES ('designer-v1', 'designer', 'designer', 1);
INSERT OR IGNORE INTO agents (id, name, role, model_alias, tools, daily_budget_usd, desk_x, desk_y, definition_id)
VALUES ('designer', 'Designer', 'designer', 'planner-strong', '[]', 0.5, 4, 2, 'designer-v1');

-- Whether an initiative gets a design step: NULL follows the project's profile, 1 and 0 are Ugur's choice.
ALTER TABLE tasks ADD COLUMN design INTEGER;
-- The pull request of the approved design (docs/design/<slug>.md and its wireframes).
ALTER TABLE tasks ADD COLUMN design_pr TEXT;
