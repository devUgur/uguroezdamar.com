import { Actor } from "./actor";
import { buildFloorplan, NO_EQUIPMENT, type Equipment, type Floorplan, type Station, type WorldAgent } from "./floorplan";
import type { StationKind } from "./furniture/furniture";
import { distance, type Vec2 } from "./geometry";
import { Navigation } from "./navigation";
import { hash } from "./random";
import { PAUSE_MS, pauseNumber, PausePlan } from "./routine";

/** What the events say an agent does (agentState.ts). The simulation turns it into places and postures. */
export type Activity = "idle" | "working" | "waiting" | "error";

/** What an agent does and since when (ms); without a time it has been so for long. */
export interface AgentState {
  activity: Activity;
  since?: number;
}

/** What a figure does with its body at this moment. */
export type Posture = "walk" | "stand" | "type" | "raise" | "slump" | "talk" | "listen" | "brew" | "lounge" | "drink" | "play" | "read";

export interface FigureView {
  position: Vec2;
  yaw: number;
  odometer: number;
  posture: Posture;
  /** Height of the seat while sitting, otherwise 0. */
  seat: number;
  carriesCup: boolean;
}

/** What the label under a name says, as a key; the texts are in ui/world/captions.ts. */
export type Caption = "working" | "waiting" | "error" | "handoff" | "toDesk" | "toMeeting" | "coffee" | "lounge" | "chat" | "play" | "read" | "toPause";

/** Two agents hand work over: they meet in the forum before the receiver goes to its desk. */
interface Handoff {
  from: string;
  to: string;
  startedAt: number;
  /** When both stood together, or null while somebody is on the way. */
  metAt: number | null;
}

const STEP_MS = 1000 / 60;
/** After a longer gap (a tab that slept) the office is worked out anew instead of catching up step by step. */
const SLEEP_MS = 20_000;
const HANDOFF_TALK_MS = 7_000;
const HANDOFF_PATIENCE_MS = 25_000;
/** Who talks changes this often. */
const TALK_TURN_MS = 3_200;
const MEETING_DISTANCE = 0.9;

const SOCIAL: ReadonlySet<StationKind> = new Set(["bar", "kicker", "meeting"]);

/**
 * The office in motion. Events go in (setActivity, handOff), poses come out (view). Three rules hold at all times:
 * whoever sits at a desk works, waits or failed; whoever is free is in the lounge or at a table of the forum; whoever
 * hands over stands at the forum table.
 *
 * Time is advanced in equal steps that lie on the same grid in every browser, and where somebody spends a pause follows
 * from the clock (PausePlan). Whoever opens the office replays the last pauses unseen, so every reload and every
 * browser shows the same picture; only a handoff that began before is not repeated.
 */
export class OfficeSimulation {
  readonly plan: Floorplan;
  private navigation: Navigation | null = null;
  private readonly actors = new Map<string, Actor>();
  private readonly activities = new Map<string, Activity>();
  private readonly cups = new Set<string>();
  /** Whose desk stays empty: their machine is off. */
  private readonly absent = new Set<string>();
  /** Since when an activity holds; when it became "idle", the agent has just finished its work. */
  private readonly since = new Map<string, number>();
  private readonly pauses: PausePlan;
  private readonly listeners = new Set<() => void>();
  private handoffs: Handoff[] = [];
  /** Whoever the owner talks with aloud, and whether they speak or listen at this moment. */
  private conversation: { id: string; posture: "talk" | "listen" } | null = null;
  private captions: Readonly<Record<string, Caption>> = {};
  /** Whole steps since the epoch: the same moments in every browser. */
  private tick: number;
  private started = false;

  constructor(agents: WorldAgent[], states: Readonly<Record<string, AgentState>>, now: number, equipment: Equipment = NO_EQUIPMENT) {
    this.plan = buildFloorplan(agents, equipment);
    this.pauses = new PausePlan(agents.map(({ id }) => id), this.plan.stations);
    this.tick = Math.floor(now / STEP_MS);
    for (const { id } of agents) {
      this.activities.set(id, states[id]?.activity ?? "idle");
      this.since.set(id, states[id]?.since ?? 0);
    }
    // Everybody at its goal; the ways of the last minutes are only replayed in the browser, by the first advance().
    this.placeEverybody();
    this.updateCaptions();
  }

  private get now(): number {
    return this.tick * STEP_MS;
  }

  setActivity(agentId: string, activity: Activity, since = this.now): void {
    const before = this.activities.get(agentId);
    if (before === undefined || before === activity) return;
    this.activities.set(agentId, activity);
    this.since.set(agentId, since);
  }

  /** Somebody comes in or leaves. Who is away has a desk, but is nowhere in the office. */
  setPresent(agentId: string, present: boolean): void {
    if (!this.activities.has(agentId) || present === !this.absent.has(agentId)) return;
    if (present) {
      this.absent.delete(agentId);
      const goal = this.goalOf(agentId);
      if (goal) this.actors.set(agentId, new Actor(agentId, goal, this.now));
    } else {
      this.absent.add(agentId);
      this.actors.delete(agentId);
      this.cups.delete(agentId);
      this.handoffs = this.handoffs.filter((handoff) => handoff.from !== agentId && handoff.to !== agentId);
    }
    this.updateCaptions();
  }

  /** Shown only when the giving agent is free: a working one is not called away from its desk for a picture. */
  handOff(from: string, to: string): void {
    if (from === to || !this.actors.has(from) || !this.actors.has(to) || this.activities.get(from) !== "idle") return;
    this.handoffs = [...this.handoffs.filter((handoff) => ![handoff.from, handoff.to].some((id) => id === from || id === to)), { from, to, startedAt: this.now, metAt: null }];
  }

  /**
   * The owner talks with `agentId` aloud: the figure speaks or listens where it stands, whatever it does otherwise.
   * `posture` null ends it. Only this browser knows of the conversation, so only this browser draws it.
   */
  converse(agentId: string, posture: "talk" | "listen" | null): void {
    if (posture) this.conversation = { id: agentId, posture };
    else if (this.conversation?.id === agentId) this.conversation = null;
  }

  /** Brings the office to this time (ms). Every browser steps alike, so a slow frame costs no distance. */
  advance(now: number): void {
    const replayed = !this.started || now - this.now > SLEEP_MS;
    if (replayed) this.replay(now);
    const before = this.tick;
    this.stepTo(now);
    if (replayed || this.tick !== before) this.updateCaptions();
  }

  /** Everybody at its goal at once, without a way: reduced motion. */
  settle(now: number): void {
    this.tick = Math.max(this.tick, Math.floor(now / STEP_MS));
    this.handoffs = [];
    this.assignGoals(Infinity);
    for (const actor of this.actors.values()) actor.settle(this.now);
    this.updateCaptions();
  }

  /**
   * Plays the office from the pause before the current one up to now, unseen. Every goal of that time follows from the
   * clock and from when the agents' activities began, so whoever starts late arrives at the same picture.
   */
  private replay(now: number): void {
    const target = new Map(this.activities);
    const begin = (pauseNumber(now) - 1) * PAUSE_MS;
    const changes = [...target].filter(([id]) => (this.since.get(id) ?? 0) > begin).map(([id, activity]) => ({ id, activity, at: Math.min(now, this.since.get(id) ?? 0) }));
    // Before its last change an agent did the opposite: what came before that is not known and not needed.
    for (const { id, activity } of changes) this.activities.set(id, activity === "idle" ? "working" : "idle");
    this.started = true;
    this.handoffs = [];
    this.cups.clear();
    this.tick = Math.ceil(begin / STEP_MS);
    this.placeEverybody();
    for (const { id, activity, at } of changes.sort((a, b) => a.at - b.at)) {
      this.stepTo(at);
      this.setActivity(id, activity, this.since.get(id));
    }
    this.stepTo(now);
  }

  private placeEverybody(): void {
    this.actors.clear();
    for (const id of this.activities.keys()) {
      if (this.absent.has(id)) continue;
      const goal = this.goalOf(id);
      if (goal) this.actors.set(id, new Actor(id, goal, this.now));
    }
  }

  private stepTo(now: number): void {
    while ((this.tick + 1) * STEP_MS <= now) this.step();
  }

  view(agentId: string): FigureView | null {
    const actor = this.actors.get(agentId);
    if (!actor) return null;
    const posture = this.postureOf(actor);
    const seated = !actor.walking && (actor.station.seat ?? 0) > 0;
    return { position: actor.drawnAt, yaw: actor.yaw, odometer: actor.odometer, posture, seat: seated ? (actor.station.seat ?? 0) : 0, carriesCup: this.cups.has(agentId) };
  }

  /** The room somebody is in or on the way to. */
  roomOf(agentId: string): string | null {
    return this.actors.get(agentId)?.station.roomId ?? null;
  }

  /** Whether the agent has arrived at its desk and works there: then its laptop is open. */
  isAtDesk(agentId: string): boolean {
    const actor = this.actors.get(agentId);
    return Boolean(actor && !actor.walking && actor.station.kind === "desk" && actor.station.ownerId === agentId);
  }

  activityOf(agentId: string): Activity {
    return this.activities.get(agentId) ?? "idle";
  }

  /** Agents working at their desks right now; the server room shows it. */
  get load(): number {
    let working = 0;
    for (const [id, activity] of this.activities) if (activity === "working" && this.isAtDesk(id)) working += 1;
    return working;
  }

  /** Whether two figures stand at the forum table and hand over. */
  get handingOver(): boolean {
    return this.handoffs.some((handoff) => handoff.metAt !== null);
  }

  /** Whether somebody waits at the coffee machine. */
  get brewing(): boolean {
    return [...this.actors.values()].some((actor) => !actor.walking && actor.station.kind === "coffee");
  }

  /** Whether work happens in this room right now: somebody at its desks, or a handoff at its table. */
  isRoomBusy(roomId: string): boolean {
    if (this.handingOver && this.plan.stations.some((station) => station.kind === "meeting" && station.roomId === roomId)) return true;
    return [...this.actors.values()].some((actor) => actor.station.roomId === roomId && this.activities.get(actor.id) === "working" && this.isAtDesk(actor.id));
  }

  readonly subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener);
    return () => void this.listeners.delete(listener);
  };

  /** Changes identity only when a caption changes, for useSyncExternalStore. */
  readonly getCaptions = (): Readonly<Record<string, Caption>> => this.captions;

  private step(): void {
    this.tick += 1;
    if (this.handoffs.length) this.updateHandoffs();
    this.assignGoals(1);
    const walkers = [...this.actors.values()].filter((actor) => actor.walking);
    for (const actor of this.actors.values()) {
      const meets = actor.walking && walkers.some((other) => other !== actor && distance(other.position, actor.position) < MEETING_DISTANCE);
      actor.step(STEP_MS / 1000, this.now, meets);
    }
  }

  private updateHandoffs(): void {
    this.handoffs = this.handoffs.filter((handoff) => {
      const pair = [this.actors.get(handoff.from), this.actors.get(handoff.to)];
      if (handoff.metAt === null && pair.every((actor) => actor && !actor.walking && actor.station.kind === "meeting")) handoff.metAt = this.now;
      const over = handoff.metAt !== null ? this.now - handoff.metAt > HANDOFF_TALK_MS : this.now - handoff.startedAt > HANDOFF_PATIENCE_MS;
      // The giver was called to work, or the receiver stopped: the picture yields to what really happens.
      return !over && this.activities.get(handoff.from) === "idle" && ["working", "idle"].includes(this.activities.get(handoff.to) ?? "");
    });
  }

  /** Whoever has a new goal sets off, at most so many per step: a whole team leaving at once costs no frame. */
  private assignGoals(most: number): void {
    let sent = 0;
    for (const actor of this.actors.values()) {
      const goal = this.goalOf(actor.id);
      if (!goal || goal.id === actor.station.id) continue;
      this.send(actor, goal);
      sent += 1;
      if (sent >= most) return;
    }
  }

  private send(actor: Actor, goal: Station): void {
    // A cup is taken along from the counter to a seat or a table, and left there.
    const takesCup = actor.station.kind === "coffee" && !actor.walking && (goal.kind === "sofa" || goal.kind === "bar");
    if (takesCup) this.cups.add(actor.id);
    else this.cups.delete(actor.id);
    // Measured on the first way at the latest: the server renders the page without anybody walking.
    const navigation = (this.navigation ??= new Navigation(this.plan));
    actor.walkTo(goal, (from, to) => navigation.path(from, to));
  }

  private goalOf(agentId: string): Station | null {
    const current = this.actors.get(agentId)?.station ?? null;
    const handoff = this.handoffs.find(({ from, to }) => from === agentId || to === agentId);
    if (handoff) return this.meetingPlace(agentId, handoff, current) ?? current;
    if (this.activities.get(agentId) !== "idle") return this.plan.desks.get(agentId) ?? current;
    const freeSince = this.since.get(agentId);
    return this.pauses.placeAt(agentId, this.now, freeSince || undefined, (station) => this.takenBy(station, agentId)) ?? current;
  }

  private meetingPlace(agentId: string, handoff: Handoff, current: Station | null): Station | null {
    if (current?.kind === "meeting") return current;
    const places = this.plan.stations.filter((station) => station.kind === "meeting" && !this.takenBy(station, agentId));
    const partner = this.actors.get(agentId === handoff.from ? handoff.to : handoff.from)?.station;
    const near = partner?.kind === "meeting" ? partner : null;
    const from = this.actors.get(agentId)?.position ?? { x: 0, z: 0 };
    // Beside the partner when it has a place already; otherwise the shortest way.
    const score = (station: Station) => (near ? distance(station, near) : distance(station, from));
    return places.sort((a, b) => score(a) - score(b))[0] ?? null;
  }

  private takenBy(station: Station, exceptId: string): boolean {
    for (const actor of this.actors.values()) if (actor.id !== exceptId && actor.station.id === station.id) return true;
    return false;
  }

  /** The others that have arrived at the same table. */
  private company(actor: Actor): Actor[] {
    if (!SOCIAL.has(actor.station.kind)) return [];
    return [...this.actors.values()].filter((other) => other !== actor && !other.walking && other.station.group === actor.station.group);
  }

  private postureOf(actor: Actor): Posture {
    if (actor.walking) return "walk";
    if (this.conversation?.id === actor.id) return this.conversation.posture;
    const activity = this.activities.get(actor.id) ?? "idle";
    const { kind } = actor.station;
    if (kind === "desk") return activity === "working" ? "type" : activity === "waiting" ? "raise" : activity === "error" ? "slump" : "stand";
    if (kind === "coffee") return "brew";
    if (kind === "shelf") return "read";
    const company = this.company(actor);
    if (kind === "kicker") return company.length ? "play" : "stand";
    if (kind === "sofa") return this.cups.has(actor.id) ? "drink" : "lounge";
    if (company.length) return this.speaker([actor, ...company], actor.station.group) === actor.id ? "talk" : "listen";
    return this.cups.has(actor.id) ? "drink" : "stand";
  }

  /** One talks, the others listen; the turn moves on by the clock. */
  private speaker(circle: Actor[], group: string): string {
    const ids = circle.map((actor) => actor.id).sort();
    const turn = Math.floor(this.now / TALK_TURN_MS);
    return ids[Math.floor(hash(`${group}:${turn}`) * ids.length)] ?? "";
  }

  private captionOf(actor: Actor): Caption {
    const activity = this.activities.get(actor.id) ?? "idle";
    if (actor.station.kind === "meeting") return actor.walking ? "toMeeting" : "handoff";
    if (activity !== "idle") return actor.walking && activity === "working" ? "toDesk" : activity;
    if (actor.walking) return "toPause";
    switch (actor.station.kind) {
      case "coffee":
        return "coffee";
      case "kicker":
        return "play";
      case "shelf":
        return "read";
      case "bar":
        return this.company(actor).length ? "chat" : this.cups.has(actor.id) ? "coffee" : "lounge";
      default:
        return this.cups.has(actor.id) ? "coffee" : "lounge";
    }
  }

  private updateCaptions(): void {
    const next = Object.fromEntries([...this.actors.values()].map((actor) => [actor.id, this.captionOf(actor)]));
    if (Object.keys(next).every((id) => next[id] === this.captions[id])) return;
    this.captions = next;
    for (const listener of this.listeners) listener();
  }
}
