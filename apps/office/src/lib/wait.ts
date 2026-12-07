/**
 * Why something waits, as the agent API says it (apps/api/src/work/reason.ts; platform masterplan, R3): a code a machine
 * reads, the code in a few words, and the sentence behind it. The Office only shows it; the API decides it.
 */
export interface WaitReason {
  /** owner | dev_broken | connection | no_binding | quota | dependency | hours | autopilot_paused | autopilot_off | no_goal | next_step | nothing */
  code: string;
  label: string;
  text: string;
  projectId?: string;
  targetId?: string;
  on?: string;
}

/** A ticket that does not run, with its reason (GET /api/situation, `waits`). */
export interface TicketWait extends WaitReason {
  taskId: string;
  title: string;
}

/** Why whoever is free has no work, for the firm and per project (GET /api/seats); null from an API before S2. */
export interface OfficeWaits {
  idle: WaitReason | null;
  /** `waiting` is null while somebody works in the project. */
  projects: { id: string; waiting: WaitReason | null }[];
}
