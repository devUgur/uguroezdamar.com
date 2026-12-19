-- Why a project's autopilot took no step at its last tick, as a code (platform masterplan, R3): owner | quota |
-- dependency | hours | next_step | nothing. NULL after a tick that took a step. The sentence stays in last_note; the
-- situation, GET /api/seats and the Office read both, so "nothing to do" is only said where the tick found it true.
ALTER TABLE project_autopilot ADD COLUMN last_reason TEXT;
