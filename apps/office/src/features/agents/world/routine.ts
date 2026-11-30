import type { Station } from "./floorplan";
import type { StationKind } from "./furniture/furniture";
import { hash } from "./random";

/**
 * What agents without work do. Places of a pause with how likely and how long they are; desks and the forum table are
 * never among them, so a figure at a desk always means work and one at the forum table always a handoff.
 */
const PAUSES: Partial<Record<StationKind, { weight: number; seconds: number }>> = {
  sofa: { weight: 3, seconds: 48 },
  bar: { weight: 3, seconds: 42 },
  coffee: { weight: 2.5, seconds: 9 },
  kicker: { weight: 2, seconds: 40 },
  shelf: { weight: 1, seconds: 28 },
};

/** Company attracts: a place beside somebody is this much likelier. */
const COMPANY = 2.5;
/** The draws change with the clock, not with the number of calls. */
const DRAW_MS = 10_000;

export function isPausePlace(station: Station): boolean {
  return Boolean(PAUSES[station.kind]);
}

/** How long an agent stays at a place it reached at this time: not everybody equally long. */
export function stayMs(agentId: string, station: Station, arrivedAt: number): number {
  const base = PAUSES[station.kind]?.seconds ?? 0;
  return base * 1000 * (0.7 + 0.6 * hash(`${agentId}:${station.id}:${Math.floor(arrivedAt / DRAW_MS)}`));
}

export interface PauseChoice {
  agentId: string;
  now: number;
  stations: Station[];
  /** The station it is at; the next pause leads somewhere else. */
  current: Station | null;
  isFree: (station: Station) => boolean;
  /** Whether somebody else is at this group of places. */
  hasCompany: (group: string) => boolean;
  /** The agent just came from work: first a coffee, if there is a place at the bar. */
  afterWork: boolean;
}

/** Where an agent without work goes next, or null when every place is taken. */
export function choosePause(choice: PauseChoice): Station | null {
  const open = choice.stations.filter((station) => isPausePlace(station) && choice.isFree(station) && station.id !== choice.current?.id)
    // Nobody is already waiting for a coffee when the office opens.
    .filter((station) => choice.current !== null || station.kind !== "coffee");
  // Nobody plays or reads with a full cup in the hand.
  const handsFull = choice.current?.kind === "coffee";
  const free = handsFull ? open.filter(({ kind }) => kind === "sofa" || kind === "bar") : open;
  const coffee = choice.afterWork ? free.filter((station) => station.kind === "coffee") : [];
  const elsewhere = free.filter((station) => station.group !== choice.current?.group);
  const candidates = coffee.length ? coffee : elsewhere.length ? elsewhere : free;
  const draw = Math.floor(choice.now / DRAW_MS);
  let best: Station | null = null;
  let bestScore = -Infinity;
  for (const station of candidates) {
    const places = candidates.filter((other) => other.kind === station.kind).length;
    const weight = ((PAUSES[station.kind]?.weight ?? 1) / places) * (choice.hasCompany(station.group) ? COMPANY : 1);
    // Weighted draw (Efraimidis and Spirakis): the highest u^(1/weight) wins.
    const score = Math.log(Math.max(1e-9, hash(`${choice.agentId}:${draw}:${station.id}`))) / weight;
    if (score > bestScore) [best, bestScore] = [station, score];
  }
  return best;
}
