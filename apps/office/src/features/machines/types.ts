import type { Readiness, SeatAccount, SeatDevice } from "../../lib/seat";

/** A seat as GET /api/seats returns it (apps/api/src/work/seats.ts): a paired machine or the cloud. */
export interface Seat {
  id: string;
  kind: "node" | "cloud";
  name: string;
  status: "online" | "offline";
  readiness?: Readiness;
  sameMachineAs?: { seatId: string; name: string; certain: boolean } | null;
  occupant: { id: string; role: string; name: string };
  device: SeatDevice | null;
  capabilities: { containers: boolean; coders: string[]; accounts?: SeatAccount[] } | null;
  projectId: string | null;
  lastSeenAt: number | null;
  jobs: { taskId: string; title: string; projectId: string | null; threadId: string; phase: string | null; status?: "running" | "waiting_approval"; startedAt: number }[];
  recent: { runId: string; title: string | null; projectId: string | null; status: string; startedAt: number }[];
}

export type Stage = "dev" | "prod";

export interface Machines {
  seats: Seat[];
  /** Project names by id. */
  names: Record<string, string>;
  /** The environment the agent API runs in; the commands name it. */
  stage: Stage;
  /** The address of this office: the connect command opens the browser here. */
  origin: string;
  canManage: boolean;
  error: string | null;
  /** Devices that use the platform as an MCP server (ADR 0058, B6), and the address they connect to. */
  mcp: { devices: McpDevice[]; endpoint: string | null };
}

export interface McpDevice {
  id: string;
  name: string;
  createdAt: number;
  lastUsedAt: number | null;
}

/** A machine that asked to be connected (GET /api/nodes/links/:code). */
export interface LinkRequest {
  userCode: string;
  name: string;
  platform: string | null;
  status: "pending" | "approved" | "denied" | "collected" | "expired";
}

export interface Link {
  request: LinkRequest | null;
  projects: { id: string; name: string }[];
  canManage: boolean;
  error: string | null;
}
