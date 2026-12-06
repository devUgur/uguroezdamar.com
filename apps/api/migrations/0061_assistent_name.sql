-- Orchestration plan O2 (03.12.2026): the Chef-Agent becomes the Assistent. Its id stays `chef`; only the name
-- shown in the office changes, and only where Ugur has not renamed it himself.
UPDATE agents SET name = 'Assistent' WHERE id = 'chef' AND name = 'Chef-Agent';
