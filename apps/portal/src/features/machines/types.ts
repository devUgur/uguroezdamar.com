/** A seat as GET /api/seats returns it (apps/api/src/work/seats.ts): a paired machine or the cloud. */
export interface SeatJob {
  taskId: string;
  title: string;
  projectId: string | null;
  threadId: string;
  phase: string | null;
  startedAt: number;
}

export interface SeatRun {
  runId: string;
  taskId: string | null;
  title: string | null;
  projectId: string | null;
  status: string;
  startedAt: number;
  endedAt: number | null;
}

export interface Seat {
  id: string;
  kind: "node" | "cloud";
  name: string;
  status: "online" | "offline";
  occupant: { id: string; role: "developer"; name: string };
  device: { platform: string | null; logicalCpus: number | null; memoryBytes: number | null } | null;
  capabilities: { containers: boolean; coders: string[]; clis?: { id: string; desktopLogin: boolean }[] } | null;
  projectId: string | null;
  lastSeenAt: number | null;
  jobs: SeatJob[];
  recent: SeatRun[];
}

export type Stage = "dev" | "prod";

export interface MachinesPage {
  seats: Seat[];
  projects: { id: string; name: string }[];
  /** The environment the agent API runs in; the commands name it. */
  stage: Stage;
  /** The address this portal is opened at; the connect command names it, so the browser opens the same portal. */
  portalOrigin: string;
  /** Only the owner adds and removes machines. */
  canManage: boolean;
  error: string | null;
}

/** A machine that asked to be connected and waits for the owner's decision (GET /api/nodes/links/:code). */
export interface LinkRequest {
  userCode: string;
  name: string;
  platform: string | null;
  status: "pending" | "approved" | "denied" | "collected" | "expired";
  createdAt: number;
  expiresAt: number;
}

/** What one requirement of a machine is, whether it is met, and the command that fixes it. */
export interface Requirement {
  label: string;
  met: boolean;
  hint: string;
  command?: string;
}
