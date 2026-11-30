import type { Env } from "../env.ts";
import { liveViewers } from "../live/presence.ts";
import type { ActorStatePort } from "../platform/ports.ts";
import { activityOfEvent, type AgentActivity } from "./activity.ts";

const ROOM_KEY = "office";
/** State of older versions also held desks and motion plans; it is replaced by the next configure(). */
const STATE_VERSION = 5;

/** One agent in the office: what it does and since when. Where its figure stands is the browser's business. */
export interface OfficeAgent {
  activity: AgentActivity;
  /** When the activity began (ms since the epoch); 0: not known. */
  since: number;
  /** When the agent was last heard of. */
  seenAt: number;
  lastEventId: number;
}

export interface OfficeSnapshot {
  revision: number;
  serverTime: number;
  agents: Record<string, OfficeAgent>;
}

interface RoomState {
  version: number;
  revision: number;
  agents: Record<string, OfficeAgent>;
}

export type OfficeAgentInput = OfficeAgent & { agentId: string };

/**
 * One office is one coordination atom. It holds who works, waits or failed, and nothing about the picture: rooms,
 * desks, paths and idle time belong to the office app (ADR 0047). Hosted by a Durable Object on Cloudflare
 * (cloudflare/presence-object.ts); it only needs ActorStatePort and Env (ADR 0040).
 */
export class OfficePresenceCore {
  constructor(
    private readonly state: ActorStatePort,
    private readonly env: Env,
  ) {
    void state.blockConcurrencyWhile(async () => {
      state.sql.exec(`CREATE TABLE IF NOT EXISTS office_state (
        id TEXT PRIMARY KEY,
        value TEXT NOT NULL
      )`);
    });
  }

  private load(): RoomState {
    const row = this.state.sql.exec<{ value: string }>("SELECT value FROM office_state WHERE id = ?", ROOM_KEY).toArray()[0];
    const stored = row ? (JSON.parse(row.value) as Partial<RoomState>) : {};
    const agents = stored.version === STATE_VERSION ? (stored.agents ?? {}) : {};
    return { version: STATE_VERSION, revision: stored.revision ?? 0, agents };
  }

  private async save(state: RoomState): Promise<OfficeSnapshot> {
    state.revision += 1;
    this.state.sql.exec(
      "INSERT INTO office_state (id, value) VALUES (?, ?) ON CONFLICT(id) DO UPDATE SET value = excluded.value",
      ROOM_KEY,
      JSON.stringify(state),
    );
    const snapshot = this.snapshot(state);
    if ((await liveViewers(this.env.DB, "main")).office > 0) {
      try {
        await this.env.HUB.get("main").broadcast(JSON.stringify({ type: "office", snapshot }));
      } catch (error) {
        console.error("office state broadcast failed", error);
      }
    }
    return snapshot;
  }

  private snapshot(state: RoomState): OfficeSnapshot {
    return { revision: state.revision, serverTime: Date.now(), agents: state.agents };
  }

  /** Brings the room up to date with the agents and their latest events. An unchanged room is answered without a write. */
  async configure(agents: OfficeAgentInput[]): Promise<OfficeSnapshot> {
    const state = this.load();
    const present = new Set(agents.map((agent) => agent.agentId));
    let changed = false;
    for (const { agentId, activity, since, seenAt, lastEventId } of agents) {
      const existing = state.agents[agentId];
      if (existing && lastEventId <= existing.lastEventId) continue;
      // A later event of the same activity does not begin it anew.
      state.agents[agentId] = { activity, since: existing?.activity === activity ? existing.since : since, seenAt, lastEventId };
      changed = true;
    }
    for (const id of Object.keys(state.agents)) {
      if (present.has(id)) continue;
      delete state.agents[id];
      changed = true;
    }
    return changed ? this.save(state) : this.snapshot(state);
  }

  /** An event that changes nothing is neither written nor published: no storage write, no broadcast. */
  async recordEvent(event: { id: number; agentId?: string; type: string; phase?: string }): Promise<void> {
    const activity = activityOfEvent(event.type, event.phase);
    if (!event.agentId || !activity) return;
    const state = this.load();
    const agent = state.agents[event.agentId];
    if (!agent || event.id <= agent.lastEventId || agent.activity === activity) return;
    const now = Date.now();
    state.agents[event.agentId] = { activity, since: now, seenAt: now, lastEventId: event.id };
    await this.save(state);
  }

  /** The room never wakes itself; an alarm of an older version ends here. */
  async alarm(): Promise<void> {
    await this.state.deleteAlarm();
  }
}
