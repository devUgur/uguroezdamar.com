import type { Caller } from "../auth.ts";
import type { Env } from "../env.ts";
import { type CoderAccount, coderOutKey, type NodeCoder, safeAccounts, safeClis, safeCoders, SEEN_WITHIN_SECONDS } from "../nodes/port.ts";
import { idleReason, wait, type WaitReason } from "./reason.ts";
import { situationOf } from "./situation.ts";

/**
 * Seats (office master plan, S2): the places where tickets are implemented. Every paired machine is one seat with its
 * own developer; the cloud is one more. A seat works on one ticket at a time, so more machines mean more tickets at
 * the same time. This module only reads: a machine's seat is its row in execution_nodes, what it works on comes from
 * the workflow steps and runs. The Office shows each seat as a workplace with its developer.
 */
export const CLOUD_SEAT = "cloud";
export const nodeSeat = (nodeId: string) => `node:${nodeId}`;

/** A run older than this without an end no longer counts as the seat's current work (its step is closed by then). */
const RECENT_RUNS = 5;
const CONVERSATIONS = 10;

export interface SeatJob {
  taskId: string;
  title: string;
  projectId: string | null;
  threadId: string;
  /** Where the machine is in its job: source, coding or verify; null for the cloud and before the first report. */
  phase: string | null;
  /** Nobody works while a step waits for Ugur's approval; the seat still holds its ticket. */
  status: "running" | "waiting_approval";
  /** Seconds since the epoch (workflow_steps). */
  startedAt: number;
}

export interface SeatRun {
  runId: string;
  threadId: string | null;
  taskId: string | null;
  title: string | null;
  projectId: string | null;
  status: string;
  /** Milliseconds since the epoch (runs), unlike a job's start and lastSeenAt, which are seconds. */
  startedAt: number;
  endedAt: number | null;
}

/** Why a machine takes no ticket right now; the same conditions the dispatcher checks (nodes/implement.ts, localCoder). */
export type SeatBlocker = "offline" | "silent" | "no_containers" | "no_coder" | "coder_paused";

export interface Readiness {
  /** ready: takes the next ticket. working and waiting: holds one. blocked: connected, but something is missing. */
  state: "ready" | "working" | "waiting" | "blocked" | "offline";
  blockers: SeatBlocker[];
}

export interface Seat {
  id: string;
  kind: "node" | "cloud";
  name: string;
  /** Whether the connection stands. Whether the seat can take work is `readiness`. */
  status: "online" | "offline";
  readiness: Readiness;
  /** An older seat that is the same computer: it was paired twice. `certain` when both name themselves. */
  sameMachineAs: { seatId: string; name: string; certain: boolean } | null;
  /** The developer who sits here. One per seat: the figure the Office shows at this workplace. */
  occupant: { id: string; role: "developer"; name: string };
  device: { hostname: string | null; platform: string | null; architecture: string | null; logicalCpus: number | null; memoryBytes: number | null } | null;
  capabilities: { containers: boolean; coders: NodeCoder[]; clis: { id: string; desktopLogin: boolean }[]; accounts?: CoderAccount[] } | null;
  /** The project this machine is bound to; null means every project. */
  projectId: string | null;
  /** Seconds since the epoch. */
  lastSeenAt: number | null;
  jobs: SeatJob[];
  recent: SeatRun[];
  /** Newest conversations with the developer of this machine; empty for the cloud, which has all the others. */
  conversations: string[];
  /** The conversation this machine's CLI answers right now (ADR 0055); it takes no ticket meanwhile. Null otherwise. */
  answering: string | null;
  /** Why a seat that is ready has no ticket (masterplan R3); null for a seat that works or cannot take one. Set by GET /api/seats. */
  idle?: WaitReason | null;
}

interface NodeRow {
  id: string;
  name: string;
  status: string;
  project_id: string | null;
  capabilities_json: string | null;
  last_seen_at: number | null;
}

interface OpenRunRow {
  seat_id: string | null;
  thread_id: string;
  task_id: string;
  title: string;
  project_id: string | null;
  started_at: number;
  status: SeatJob["status"];
}

function capabilitiesOf(raw: string | null): { device: Seat["device"]; capabilities: Seat["capabilities"] } {
  try {
    const caps = JSON.parse(raw ?? "null") as { host?: { name?: string | null; platform?: string; architecture?: string; logicalCpus?: number; memoryBytes?: number }; containers?: { available?: boolean }; coders?: string[]; clis?: unknown; accounts?: unknown } | null;
    // A machine that never sent a heartbeat has said nothing about itself yet.
    if (!caps || Array.isArray(caps)) return { device: null, capabilities: null };
    return {
      device: { hostname: caps.host?.name ?? null, platform: caps.host?.platform ?? null, architecture: caps.host?.architecture ?? null, logicalCpus: caps.host?.logicalCpus ?? null, memoryBytes: caps.host?.memoryBytes ?? null },
      capabilities: { containers: caps.containers?.available === true, coders: safeCoders(caps.coders), clis: safeClis(caps.clis), accounts: safeAccounts(caps.accounts) },
    };
  } catch {
    return { device: null, capabilities: null };
  }
}

/**
 * Whether two seats are one computer. Machines that name themselves are the same when name and hardware match; an agent
 * from before the name was sent only has its hardware, down to the byte of memory, which is likely but not certain.
 */
function sameMachine(a: Seat["device"], b: Seat["device"]): { certain: boolean } | null {
  if (!a || !b || !a.platform || !a.logicalCpus || !a.memoryBytes) return null;
  if (a.platform !== b.platform || a.logicalCpus !== b.logicalCpus || a.memoryBytes !== b.memoryBytes) return null;
  if (a.hostname && b.hostname) return a.hostname.toLowerCase() === b.hostname.toLowerCase() ? { certain: true } : null;
  return { certain: false };
}

/** What keeps a machine from taking a ticket now. `paused` are its CLIs without quota or with a failed sign-in. */
export function blockersOf(node: { online: boolean; lastSeenAt: number | null; capabilities: Seat["capabilities"] }, paused: readonly string[], now: number): SeatBlocker[] {
  if (!node.online) return ["offline"];
  const blockers: SeatBlocker[] = [];
  if (!node.lastSeenAt || node.lastSeenAt <= now - SEEN_WITHIN_SECONDS) blockers.push("silent");
  // A machine names its signed-in CLIs only while Docker runs (they work in the container): without Docker nothing is
  // known about them, and saying "no CLI" would send the owner to sign in one that is signed in.
  if (!node.capabilities?.containers) return [...blockers, "no_containers"];
  const coders = node.capabilities.coders;
  if (!coders.length) blockers.push("no_coder");
  else if (coders.every((coder) => paused.includes(coder))) blockers.push("coder_paused");
  return blockers;
}

function readinessOf(blockers: SeatBlocker[], jobs: SeatJob[], answering = false): Readiness {
  if (blockers.includes("offline")) return { state: "offline", blockers };
  if (jobs.length) return { state: jobs.some((job) => job.status === "running") ? "working" : "waiting", blockers };
  if (answering) return { state: "working", blockers };
  return { state: blockers.length ? "blocked" : "ready", blockers };
}

/** Every seat of a tenant with what it works on now and what it did last. */
export async function listSeats(env: Env, tenantId: string): Promise<Seat[]> {
  const [nodes, open, recent, phases, talks, answers] = await Promise.all([
    env.DB.prepare("SELECT id, name, status, project_id, capabilities_json, last_seen_at FROM execution_nodes WHERE tenant_id = ? AND status <> 'revoked' ORDER BY created_at").bind(tenantId).all<NodeRow>(),
    // What is being implemented right now: the open implementation steps, each with the seat of its newest run (a
    // step that waits for an approval has no running run any more, but still belongs to its seat).
    env.DB.prepare(
      `SELECT r.seat_id, s.thread_id, t.id AS task_id, t.title, t.project_id, s.started_at, s.status
         FROM workflow_steps s
         JOIN workflow_runs w ON w.id = s.run_id AND w.tenant_id = s.tenant_id
         JOIN tasks t ON t.id = w.task_id AND t.tenant_id = w.tenant_id
         LEFT JOIN runs r ON r.tenant_id = s.tenant_id AND r.id = (SELECT id FROM runs WHERE tenant_id = s.tenant_id AND thread_id = s.thread_id ORDER BY started_at DESC LIMIT 1)
        WHERE s.tenant_id = ? AND s.step = 'implement' AND s.status IN ('running', 'waiting_approval') AND w.status = 'running'
        ORDER BY s.started_at`,
    ).bind(tenantId).all<OpenRunRow>(),
    env.DB.prepare(
      `SELECT r.id, r.seat_id, r.thread_id, r.task_id, t.title, r.project_id, r.status, r.started_at, r.ended_at
         FROM runs r LEFT JOIN tasks t ON t.id = r.task_id AND t.tenant_id = r.tenant_id
        WHERE r.tenant_id = ? AND r.agent_id = 'developer' AND r.kind = 'task' AND r.status <> 'running'
        ORDER BY r.started_at DESC LIMIT 60`,
    ).bind(tenantId).all<{ id: string; seat_id: string | null; thread_id: string | null; task_id: string | null; title: string | null; project_id: string | null; status: string; started_at: number; ended_at: number | null }>(),
    // The newest phase a machine reported for each open step; never all events of the tenant, this runs on every refresh.
    env.DB.prepare(
      `SELECT e.thread_id, e.data FROM workflow_steps s
         JOIN events e ON e.id = (SELECT x.id FROM events x WHERE x.tenant_id = s.tenant_id AND x.thread_id = s.thread_id AND x.type = 'local_implementation' ORDER BY x.id DESC LIMIT 1)
        WHERE s.tenant_id = ? AND s.step = 'implement' AND s.status IN ('running', 'waiting_approval') AND e.ts > (unixepoch() - 7200) * 1000`,
    ).bind(tenantId).all<{ thread_id: string | null; data: string | null }>(),
    env.DB.prepare("SELECT id, seat_id FROM threads WHERE tenant_id = ? AND seat_id IS NOT NULL AND archived = 0 ORDER BY updated_at DESC LIMIT 60").bind(tenantId).all<{ id: string; seat_id: string }>(),
    // A conversation's turn that a machine answers right now: a chat run with a seat (nodes/ask.ts). Older than its
    // limit it is a run that never ended, not work.
    env.DB.prepare("SELECT seat_id, thread_id FROM runs WHERE tenant_id = ? AND kind = 'chat' AND status = 'running' AND seat_id IS NOT NULL AND started_at > (unixepoch() - 900) * 1000 ORDER BY started_at DESC LIMIT 20")
      .bind(tenantId).all<{ seat_id: string; thread_id: string | null }>(),
  ]);

  const phaseOf = new Map<string, string>();
  for (const row of phases.results) {
    try {
      const data = JSON.parse(row.data ?? "null") as { phase?: string; step?: string } | null;
      if (row.thread_id && data?.phase === "progress" && data.step) phaseOf.set(row.thread_id, data.step);
    } catch {
      // An unreadable event says nothing about the phase.
    }
  }
  const jobsOf = (seatId: string | null): SeatJob[] =>
    open.results
      .filter((row) => (row.seat_id ?? null) === seatId)
      .map((row) => ({ taskId: row.task_id, title: row.title, projectId: row.project_id, threadId: row.thread_id, phase: phaseOf.get(row.thread_id) ?? null, status: row.status, startedAt: row.started_at }));
  const recentOf = (seatId: string | null): SeatRun[] =>
    recent.results
      .filter((row) => (row.seat_id ?? null) === seatId)
      .slice(0, RECENT_RUNS)
      .map((row) => ({ runId: row.id, threadId: row.thread_id, taskId: row.task_id, title: row.title, projectId: row.project_id, status: row.status, startedAt: row.started_at, endedAt: row.ended_at }));

  const conversationsOf = (seatId: string) => talks.results.filter((row) => row.seat_id === seatId).slice(0, CONVERSATIONS).map((row) => row.id);

  const now = Math.floor(Date.now() / 1000);
  const seats: Seat[] = [];
  for (const node of nodes.results) {
    const id = nodeSeat(node.id);
    const online = node.status === "online";
    const said = capabilitiesOf(node.capabilities_json);
    const coders = online ? (said.capabilities?.coders ?? []) : [];
    // Only a connected machine with a CLI is asked for: this runs with every refresh of the Office.
    const out = await Promise.all(coders.map((coder) => env.CONFIG.get(coderOutKey(node.id, coder))));
    const jobs = jobsOf(id);
    const answering = online ? (answers.results.find((row) => row.seat_id === id)?.thread_id ?? null) : null;
    const twin = seats.map((seat) => ({ seat, same: sameMachine(said.device, seat.device) })).find(({ same }) => same);
    seats.push({
      id,
      kind: "node",
      name: node.name,
      status: online ? "online" : "offline",
      readiness: readinessOf(blockersOf({ online, lastSeenAt: node.last_seen_at, capabilities: said.capabilities }, coders.filter((_coder, index) => out[index]), now), jobs, Boolean(answering)),
      sameMachineAs: twin?.same ? { seatId: twin.seat.id, name: twin.seat.name, certain: twin.same.certain } : null,
      occupant: { id: `developer@${id}`, role: "developer", name: `Developer · ${node.name}` },
      ...said,
      projectId: node.project_id,
      lastSeenAt: node.last_seen_at,
      jobs,
      recent: recentOf(id),
      conversations: conversationsOf(id),
      answering,
    });
  }
  const cloudJobs = jobsOf(null);
  seats.push({
    id: CLOUD_SEAT,
    kind: "cloud",
    name: "Cloud",
    status: "online",
    readiness: readinessOf([], cloudJobs),
    sameMachineAs: null,
    occupant: { id: `developer@${CLOUD_SEAT}`, role: "developer", name: "Developer · Cloud" },
    device: null,
    capabilities: null,
    projectId: null,
    lastSeenAt: null,
    jobs: cloudJobs,
    recent: recentOf(null),
    conversations: [],
    answering: null,
  });
  return seats;
}

/** Whether a machine of this tenant is this seat ("node:<id>"). */
export async function seatExists(env: Env, tenantId: string, seatId: string): Promise<boolean> {
  if (!seatId.startsWith("node:")) return false;
  return Boolean(await env.DB.prepare("SELECT 1 FROM execution_nodes WHERE tenant_id = ? AND id = ? AND status <> 'revoked'").bind(tenantId, seatId.slice(5)).first());
}

/** A coding CLI on a machine works on the step of this conversation at the moment. */
export async function localJobRunning(env: Env, tenantId: string, threadId: string): Promise<boolean> {
  return Boolean(
    await env.DB.prepare(
      `SELECT 1 FROM workflow_steps s JOIN runs r ON r.tenant_id = s.tenant_id AND r.thread_id = s.thread_id
        WHERE s.tenant_id = ? AND s.thread_id = ? AND s.status = 'running' AND r.status = 'running' AND r.seat_id IS NOT NULL`,
    ).bind(tenantId, threadId).first(),
  );
}

function json(data: unknown, status = 200): Response {
  return new Response(JSON.stringify(data), { status, headers: { "content-type": "application/json; charset=utf-8", "cache-control": "no-store" } });
}

/** A project as the reason of a free seat needs it. */
type ProjectWait = { id: string; name: string; waiting: WaitReason | null };

/** Every ready seat with the reason it has no ticket: over the project it is bound to, else over all. Pure. */
export function withIdle(seats: readonly Seat[], projects: readonly ProjectWait[]): Seat[] {
  return seats.map((seat) => {
    if (seat.readiness.state !== "ready") return { ...seat, idle: null };
    const bound = seat.projectId ? projects.filter((project) => project.id === seat.projectId) : [];
    return { ...seat, idle: idleReason(bound.length ? bound : projects) };
  });
}

/**
 * GET /api/seats: the workplaces of the tenant, for the Office and its inspector. With the reason for whoever is free
 * (masterplan R3): `idle` per ready seat and for the firm, and `projects` with why each one stands still.
 */
export async function handleSeats(request: Request, env: Env, caller: Caller, path: string): Promise<Response | null> {
  if (path !== "/api/seats") return null;
  if (request.method !== "GET") return json({ error: "Method not allowed" }, 405);
  const [seats, situation] = await Promise.all([listSeats(env, caller.tenantId), situationOf(env, caller.tenantId)]);
  const projects = situation.projects.map(({ id, name, waiting }) => ({ id, name, waiting }));
  // A free machine whose own accounts hold it back says so, not what some project waits for (D1). Loaded here only:
  // nodes/implement.ts imports this module.
  const { seatHeldReason } = await import("../nodes/implement.ts");
  const seated = await Promise.all(withIdle(seats, projects).map(async (seat) => {
    if (seat.kind !== "node" || !seat.idle || !seat.capabilities || seat.jobs.length || seat.answering) return seat;
    const own = await seatHeldReason(env, caller.tenantId, seat.id.slice("node:".length), seat.capabilities);
    return own ? { ...seat, idle: wait("quota", own) } : seat;
  }));
  return json({ seats: seated, idle: situation.idle, projects });
}
