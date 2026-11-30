import { DOOR_WIDTH, type Floorplan, type Obstacle } from "./floorplan";
import { distance, rotate, type Vec2 } from "./geometry";
import { GAP, insideHex } from "./hex";

/** Room a figure needs around its middle. */
export const FIGURE_RADIUS = 0.24;
const CELL = 0.2;
/** Walls take this much of a room's edge, figure included. */
const WALL_MARGIN = 0.12 + FIGURE_RADIUS;

function insideBox(point: Vec2, box: Obstacle, margin: number): boolean {
  const local = rotate({ x: point.x - box.x, z: point.z - box.z }, -box.yaw);
  return Math.abs(local.x) < box.width / 2 + margin && Math.abs(local.z) < box.depth / 2 + margin;
}

/** Open floor for the middle of a figure: in a room or a doorway, clear of all furniture. */
export function isOpenFloor(plan: Floorplan, point: Vec2): boolean {
  const inRoom = plan.rooms.some((room) => insideHex(point, room.center) > WALL_MARGIN);
  const inDoor = !inRoom && plan.doorways.some((door) => insideBox(point, { ...door, width: DOOR_WIDTH - 2 * FIGURE_RADIUS, depth: GAP + 2 * WALL_MARGIN + CELL }, 0));
  return (inRoom || inDoor) && !plan.obstacles.some((obstacle) => insideBox(point, obstacle, FIGURE_RADIUS));
}

/** A binary heap of cells by cost, for the search. */
class OpenList {
  private readonly cells: number[] = [];
  private readonly costs: number[] = [];

  get size(): number {
    return this.cells.length;
  }

  push(cell: number, cost: number): void {
    let index = this.cells.push(cell) - 1;
    this.costs.push(cost);
    while (index > 0) {
      const parent = (index - 1) >> 1;
      if ((this.costs[parent] ?? 0) <= (this.costs[index] ?? 0)) break;
      this.swap(index, parent);
      index = parent;
    }
  }

  pop(): number {
    const top = this.cells[0] ?? -1;
    this.swap(0, this.cells.length - 1);
    this.cells.pop();
    this.costs.pop();
    let index = 0;
    for (;;) {
      const left = index * 2 + 1;
      let least = index;
      for (const child of [left, left + 1]) if (child < this.cells.length && (this.costs[child] ?? 0) < (this.costs[least] ?? 0)) least = child;
      if (least === index) return top;
      this.swap(index, least);
      index = least;
    }
  }

  private swap(a: number, b: number): void {
    const { cells, costs } = this;
    [cells[a], cells[b]] = [cells[b] ?? 0, cells[a] ?? 0];
    [costs[a], costs[b]] = [costs[b] ?? 0, costs[a] ?? 0];
  }
}

const STEPS = [-1, 0, 1].flatMap((dx) => [-1, 0, 1].map((dz) => ({ dx, dz, cost: Math.hypot(dx, dz) }))).filter((step) => step.cost > 0);

/** Finds ways over the open floor: A* on a grid, then pulled straight and rounded. */
export class Navigation {
  private readonly columns: number;
  private readonly rows: number;
  private readonly open: Uint8Array;

  constructor(private readonly plan: Floorplan) {
    const { minX, maxX, minZ, maxZ } = plan.bounds;
    this.columns = Math.ceil((maxX - minX) / CELL) + 1;
    this.rows = Math.ceil((maxZ - minZ) / CELL) + 1;
    this.open = new Uint8Array(this.columns * this.rows);
    for (let cell = 0; cell < this.open.length; cell += 1) this.open[cell] = isOpenFloor(plan, this.point(cell)) ? 1 : 0;
  }

  /** The way from one point to another, both included; a point off the floor is joined by the nearest open cell. */
  path(from: Vec2, to: Vec2): Vec2[] {
    const start = this.nearestOpen(from);
    const goal = this.nearestOpen(to);
    const cells = start < 0 || goal < 0 ? [] : this.search(start, goal);
    const between = this.pullStraight(cells.map((cell) => this.point(cell)));
    const joined = [from, ...between, to].filter((point, index, all) => index === 0 || distance(point, all[index - 1] ?? point) > 0.01);
    return this.round(joined);
  }

  private point(cell: number): Vec2 {
    return { x: this.plan.bounds.minX + (cell % this.columns) * CELL, z: this.plan.bounds.minZ + Math.floor(cell / this.columns) * CELL };
  }

  /** Reads the grid instead of the plan: a search checks thousands of points. */
  private isOpen(point: Vec2): boolean {
    const column = Math.round((point.x - this.plan.bounds.minX) / CELL);
    const row = Math.round((point.z - this.plan.bounds.minZ) / CELL);
    return column >= 0 && row >= 0 && column < this.columns && this.open[row * this.columns + column] === 1;
  }

  private nearestOpen(point: Vec2): number {
    const column = Math.round((point.x - this.plan.bounds.minX) / CELL);
    const row = Math.round((point.z - this.plan.bounds.minZ) / CELL);
    let best = -1;
    let bestGap = Infinity;
    for (let reach = 0; reach <= 8 && best < 0; reach += 1) {
      for (let r = row - reach; r <= row + reach; r += 1) {
        for (let c = column - reach; c <= column + reach; c += 1) {
          if (c < 0 || r < 0 || c >= this.columns || r >= this.rows) continue;
          const cell = r * this.columns + c;
          const gap = distance(point, this.point(cell));
          if (this.open[cell] && gap < bestGap) [best, bestGap] = [cell, gap];
        }
      }
    }
    return best;
  }

  private search(start: number, goal: number): number[] {
    const costs = new Map<number, number>([[start, 0]]);
    const cameFrom = new Map<number, number>();
    const closed = new Set<number>();
    const list = new OpenList();
    const guess = (cell: number) => distance(this.point(cell), this.point(goal)) / CELL;
    list.push(start, guess(start));
    while (list.size) {
      const cell = list.pop();
      if (cell === goal) break;
      if (closed.has(cell)) continue;
      closed.add(cell);
      const column = cell % this.columns;
      const row = Math.floor(cell / this.columns);
      for (const { dx, dz, cost } of STEPS) {
        const c = column + dx;
        const r = row + dz;
        if (c < 0 || r < 0 || c >= this.columns || r >= this.rows) continue;
        const next = r * this.columns + c;
        // No cutting of corners: a diagonal step needs both cells beside it.
        if (!this.open[next] || !this.open[row * this.columns + c] || !this.open[r * this.columns + column]) continue;
        const total = (costs.get(cell) ?? 0) + cost;
        if (total >= (costs.get(next) ?? Infinity)) continue;
        costs.set(next, total);
        cameFrom.set(next, cell);
        list.push(next, total + guess(next));
      }
    }
    if (start !== goal && !cameFrom.has(goal)) return [];
    const cells = [goal];
    for (let cell = goal; cell !== start; ) {
      cell = cameFrom.get(cell) ?? start;
      cells.unshift(cell);
    }
    return cells;
  }

  /** A straight line of sight replaces the steps of the grid. */
  private pullStraight(points: Vec2[]): Vec2[] {
    const kept: Vec2[] = [];
    let index = 0;
    while (index < points.length) {
      const here = points[index];
      if (!here) break;
      kept.push(here);
      if (index === points.length - 1) break;
      let next = points.length - 1;
      while (next > index + 1 && !this.clear(here, points[next] ?? here)) next -= 1;
      index = next;
    }
    return kept;
  }

  /** Corners become short curves where the floor allows it. */
  private round(points: Vec2[]): Vec2[] {
    const rounded: Vec2[] = [];
    points.forEach((point, index) => {
      const before = points[index - 1];
      const after = points[index + 1];
      const reach = before && after ? Math.min(0.45, distance(before, point) / 2, distance(point, after) / 2) : 0;
      if (!before || !after || reach < 0.05) return void rounded.push(point);
      const entry = toward(point, before, reach);
      const exit = toward(point, after, reach);
      const curve = [0, 0.25, 0.5, 0.75, 1].map((t) => bezier(entry, point, exit, t));
      const free = curve.every((sample, at) => at === 0 || this.clear(curve[at - 1] ?? sample, sample));
      rounded.push(...(free ? curve : [point]));
    });
    return rounded;
  }

  private clear(from: Vec2, to: Vec2): boolean {
    const samples = Math.ceil(distance(from, to) / (CELL / 2));
    for (let step = 0; step <= samples; step += 1) {
      const t = samples ? step / samples : 0;
      if (!this.isOpen({ x: from.x + (to.x - from.x) * t, z: from.z + (to.z - from.z) * t })) return false;
    }
    return true;
  }
}

function toward(from: Vec2, to: Vec2, length: number): Vec2 {
  const t = length / distance(from, to);
  return { x: from.x + (to.x - from.x) * t, z: from.z + (to.z - from.z) * t };
}

function bezier(a: Vec2, b: Vec2, c: Vec2, t: number): Vec2 {
  const u = 1 - t;
  return { x: u * u * a.x + 2 * u * t * b.x + t * t * c.x, z: u * u * a.z + 2 * u * t * b.z + t * t * c.z };
}
