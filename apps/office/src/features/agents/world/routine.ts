import type { Station } from "./floorplan";
import type { StationKind } from "./furniture/furniture";
import { hash } from "./random";

/** Places of a pause and how much people like them; desks and the forum table are never among them. */
const WEIGHT: Partial<Record<StationKind, number>> = { sofa: 3, bar: 3, kicker: 2, shelf: 1 };

/** One pause: everybody who is free goes somewhere else in the first seconds of it and stays. */
export const PAUSE_MS = 60_000;
/** Not all at once: an agent sets off up to this long after the pause began. */
const SPREAD_MS = 8_000;
/** Fetching a coffee takes this long, the way there included. */
const COFFEE_MS = 22_000;
const COFFEE_CHANCE = 0.35;
/** Company attracts: a place beside somebody is this much likelier. */
const COMPANY = 2.5;
/** The draws of one pause build on the one before; this many at most, then a new chain begins. */
const CHAIN = 24;

export function isPausePlace(station: Station): boolean {
  return Boolean(WEIGHT[station.kind]) || station.kind === "coffee";
}

export const pauseNumber = (now: number): number => Math.floor(now / PAUSE_MS);

type Places = ReadonlyMap<string, Station>;

/**
 * Who spends which pause where, for the whole team, from nothing but the clock and the ids: the same in every browser
 * and after every reload. It plans for everybody, also for those who work just now, so somebody who starts to work
 * moves nobody else.
 */
export class PausePlan {
  private readonly rests: readonly Station[];
  private readonly counter: readonly Station[];
  private readonly known = new Map<number, Places>();

  constructor(
    private readonly agentIds: readonly string[],
    stations: readonly Station[],
  ) {
    this.rests = stations.filter((station) => WEIGHT[station.kind]);
    this.counter = stations.filter((station) => station.kind === "coffee");
  }

  /** Where a free agent should be at this moment. `freeSince`: when it finished its work, if that was just now. */
  placeAt(agentId: string, now: number, freeSince: number | undefined, isTaken: (station: Station) => boolean): Station | null {
    const pause = pauseNumber(now);
    const since = now - pause * PAUSE_MS - hash(`${agentId}:spread`) * SPREAD_MS;
    // After work first a coffee; the counter is free or it is skipped.
    if (freeSince !== undefined && now - freeSince < COFFEE_MS) {
      const free = this.counter.find((station) => !isTaken(station));
      if (free) return free;
    }
    if (since < 0) return this.rest(agentId, pause - 1);
    const place = this.fetchers(pause).indexOf(agentId);
    const coffee = place >= 0 && since < COFFEE_MS ? this.counter[place] : undefined;
    return coffee && !isTaken(coffee) ? coffee : this.rest(agentId, pause);
  }

  private rest(agentId: string, pause: number): Station | null {
    return this.places(pause).get(agentId) ?? this.rests[0] ?? null;
  }

  /** Who gets a coffee at the start of this pause, one for each place at the counter. */
  private fetchers(pause: number): string[] {
    return this.agentIds
      .map((id) => ({ id, draw: hash(`${id}:${pause}:coffee`) }))
      .filter(({ draw }) => draw < COFFEE_CHANCE)
      .sort((a, b) => a.draw - b.draw)
      .slice(0, this.counter.length)
      .map(({ id }) => id);
  }

  private places(pause: number): Places {
    const known = this.known.get(pause);
    if (known) return known;
    let places: Places | null = null;
    for (let number = Math.floor(pause / CHAIN) * CHAIN; number <= pause; number += 1) {
      places = this.known.get(number) ?? this.draw(number, places);
      this.known.set(number, places);
    }
    if (this.known.size > CHAIN * 3) for (const old of this.known.keys()) if (old < pause - CHAIN) this.known.delete(old);
    return places ?? new Map();
  }

  /** One place per agent; nobody gets a place somebody else is just leaving, if there is another. */
  private draw(pause: number, before: Places | null): Places {
    const places = new Map<string, Station>();
    const fetchers = new Set(this.fetchers(pause));
    const order = [...this.agentIds].sort((a, b) => hash(`${a}:${pause}:order`) - hash(`${b}:${pause}:order`));
    for (const id of order) {
      const own = before?.get(id);
      const leaving = new Set([...(before ?? new Map<string, Station>())].filter(([other]) => other !== id).map(([, station]) => station.id));
      const taken = new Set([...places.values()].map((station) => station.id));
      const free = this.rests.filter((station) => !taken.has(station.id));
      // Nobody plays or reads with a full cup in the hand.
      const fitting = fetchers.has(id) ? free.filter(({ kind }) => kind === "sofa" || kind === "bar") : free;
      const fresh = fitting.filter((station) => !leaving.has(station.id));
      const elsewhere = fresh.filter((station) => station.group !== own?.group);
      const candidates = [elsewhere, fresh, fitting, free].find((list) => list.length) ?? [];
      const company = new Set([...places.values()].map((station) => station.group));
      const chosen = this.pick(candidates, `${id}:${pause}`, company);
      if (chosen) places.set(id, chosen);
    }
    return places;
  }

  /** Weighted draw (Efraimidis and Spirakis): the highest u^(1/weight) wins. */
  private pick(candidates: readonly Station[], seed: string, company: ReadonlySet<string>): Station | null {
    let best: Station | null = null;
    let bestScore = -Infinity;
    for (const station of candidates) {
      const alike = candidates.filter((other) => other.kind === station.kind).length;
      const weight = ((WEIGHT[station.kind] ?? 1) / alike) * (company.has(station.group) ? COMPANY : 1);
      const score = Math.log(Math.max(1e-9, hash(`${seed}:${station.id}`))) / weight;
      if (score > bestScore) [best, bestScore] = [station, score];
    }
    return best;
  }
}
