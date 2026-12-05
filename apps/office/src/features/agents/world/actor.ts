import type { Station } from "./floorplan";
import { distance, lerp, turnToward, yawToward, type Vec2 } from "./geometry";

/** Every figure walks at this speed, always: no way is hurried or stretched to fit a time (meters per second). */
export const WALK_SPEED = 1.5;
const TURN_SPEED = 7;
/** Two figures that meet each step this far to their right, at this speed. */
const SIDESTEP = 0.2;
const SIDESTEP_SPEED = 0.6;

/** A way to walk, measured once, so that progress along it is nothing but speed × time. */
class Route {
  readonly length: number;
  private readonly marks: number[];

  constructor(private readonly points: Vec2[]) {
    let total = 0;
    this.marks = points.map((point, index) => (total += index ? distance(points[index - 1] ?? point, point) : 0));
    this.length = total;
  }

  at(walked: number): Vec2 {
    const last = this.points.length - 1;
    let index = 1;
    while (index < last && (this.marks[index] ?? 0) < walked) index += 1;
    const from = this.points[Math.min(index - 1, last)] ?? { x: 0, z: 0 };
    const to = this.points[Math.min(index, last)] ?? from;
    const start = this.marks[index - 1] ?? 0;
    const span = (this.marks[index] ?? start) - start;
    return span > 0 ? lerp(from, to, Math.min(1, Math.max(0, (walked - start) / span))) : { ...to };
  }
}

/**
 * One figure: where it is, where it goes, how far it has walked. It decides nothing and knows no events; the simulation
 * gives it a station, it walks there and stays. Its position only ever changes by walking, so it cannot jump.
 */
export class Actor {
  position: Vec2;
  yaw: number;
  /** Meters walked in total; the gait follows it, so feet never slide. */
  odometer = 0;
  /** When it reached its station (ms), or null while walking. */
  arrivedAt: number | null;
  private route: Route | null = null;
  private walked = 0;
  private sidestep = 0;

  constructor(
    readonly id: string,
    public station: Station,
    now: number,
  ) {
    this.position = { x: station.x, z: station.z };
    this.yaw = station.yaw;
    this.arrivedAt = now;
  }

  get walking(): boolean {
    return this.route !== null;
  }

  /** Where the figure is drawn: its place on the way plus the step aside for somebody it meets. */
  get drawnAt(): Vec2 {
    return { x: this.position.x - Math.cos(this.yaw) * this.sidestep, z: this.position.z + Math.sin(this.yaw) * this.sidestep };
  }

  /** Walks from where it is now, also in the middle of another way. */
  walkTo(station: Station, findPath: (from: Vec2, to: Vec2) => Vec2[]): void {
    const from = this.route ? this.position : this.station.approach;
    this.route = new Route([this.position, ...findPath(from, station.approach), { x: station.x, z: station.z }]);
    this.station = station;
    this.walked = 0;
    this.arrivedAt = null;
  }

  /** Without animation (reduced motion, or a tab that slept): at its station at once. */
  settle(now: number): void {
    this.route = null;
    this.sidestep = 0;
    this.position = { x: this.station.x, z: this.station.z };
    this.yaw = this.station.yaw;
    this.arrivedAt ??= now;
  }

  step(seconds: number, now: number, meets: boolean): void {
    const aside = this.route && meets ? SIDESTEP : 0;
    this.sidestep += Math.max(-SIDESTEP_SPEED * seconds, Math.min(SIDESTEP_SPEED * seconds, aside - this.sidestep));
    if (!this.route) {
      this.yaw = turnToward(this.yaw, this.station.yaw, TURN_SPEED * seconds);
      return;
    }
    const before = this.position;
    const left = this.route.length - this.walked;
    const stride = Math.min(left, WALK_SPEED * seconds);
    this.walked += stride;
    this.odometer += stride;
    this.position = this.route.at(this.walked);
    if (distance(before, this.position) > 1e-4) this.yaw = turnToward(this.yaw, yawToward(before, this.position), TURN_SPEED * seconds);
    if (left > stride) return;
    this.route = null;
    this.position = { x: this.station.x, z: this.station.z };
    this.arrivedAt = now;
  }
}
