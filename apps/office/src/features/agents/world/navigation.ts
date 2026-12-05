import { DOOR_WIDTH, type Floorplan, type Obstacle } from "./floorplan";
import { distance, type Vec2 } from "./geometry";
import { CIRCUMRADIUS, GAP, insideHex } from "./hex";

/** Room a figure needs around its middle. */
export const FIGURE_RADIUS = 0.24;
const CELL = 0.2;
/** Walls take this much of a room's edge, figure included. */
const WALL_MARGIN = 0.12 + FIGURE_RADIUS;

/** Floor of a doorway a figure's middle may cross. */
const DOOR_FLOOR = { width: DOOR_WIDTH - 2 * FIGURE_RADIUS, depth: GAP + 2 * WALL_MARGIN + CELL };

function insideBox(point: Vec2, box: Obstacle, margin: number): boolean {
  const dx = point.x - box.x;
  const dz = point.z - box.z;
  const reach = (box.width + box.depth) / 2 + margin;
  if (Math.abs(dx) > reach || Math.abs(dz) > reach) return false;
  const cos = Math.cos(box.yaw);
  const sin = Math.sin(box.yaw);
  return Math.abs(dx * cos - dz * sin) < box.width / 2 + margin && Math.abs(dx * sin + dz * cos) < box.depth / 2 + margin;
}

/** Open floor for the middle of a figure: in a room or a doorway, clear of all furniture. */
export function isOpenFloor(plan: Floorplan, point: Vec2): boolean {
  const inRoom = plan.rooms.some((room) => insideHex(point, room.center) > WALL_MARGIN);
  const inDoor = !inRoom && plan.doorways.some((door) => insideBox(point, { ...door, ...DOOR_FLOOR }, 0));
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

  pop(): { cell: number; cost: number } {
    const top = { cell: this.cells[0] ?? -1, cost: this.costs[0] ?? 0 };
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
  private readonly costs: Float64Array;
  private readonly cameFrom: Int32Array;

  constructor(private readonly plan: Floorplan) {
    const { minX, maxX, minZ, maxZ } = plan.bounds;
    this.columns = Math.ceil((maxX - minX) / CELL) + 1;
    this.rows = Math.ceil((maxZ - minZ) / CELL) + 1;
    this.open = new Uint8Array(this.columns * this.rows);
    this.costs = new Float64Array(this.open.length);
    this.cameFrom = new Int32Array(this.open.length);
    this.layFloor();
  }

  /** The same answer as isOpenFloor for every cell, but each room and each obstacle only looks at its own cells. */
  private layFloor(): void {
    const { rooms, doorways, obstacles } = this.plan;
    for (const { center } of rooms) this.mark(center, CIRCUMRADIUS, 1, (point) => insideHex(point, center) > WALL_MARGIN);
    for (const door of doorways) {
      const box = { ...door, ...DOOR_FLOOR };
      this.mark(door, DOOR_WIDTH, 1, (point) => insideBox(point, box, 0));
    }
    for (const box of obstacles) this.mark(box, (box.width + box.depth) / 2 + FIGURE_RADIUS, 0, (point) => insideBox(point, box, FIGURE_RADIUS));
  }

  private mark(middle: Vec2, reach: number, value: 0 | 1, covers: (point: Vec2) => boolean): void {
    const { minX, minZ } = this.plan.bounds;
    const first = { column: Math.max(0, Math.floor((middle.x - reach - minX) / CELL)), row: Math.max(0, Math.floor((middle.z - reach - minZ) / CELL)) };
    const last = { column: Math.min(this.columns - 1, Math.ceil((middle.x + reach - minX) / CELL)), row: Math.min(this.rows - 1, Math.ceil((middle.z + reach - minZ) / CELL)) };
    for (let row = first.row; row <= last.row; row += 1) {
      for (let column = first.column; column <= last.column; column += 1) {
        const cell = row * this.columns + column;
        if (covers(this.point(cell))) this.open[cell] = value;
      }
    }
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
    // Typed arrays, reused: a search allocates next to nothing, so several agents can set off in the same frame.
    const { costs, cameFrom, columns, rows, open } = this;
    costs.fill(Infinity);
    cameFrom.fill(-1);
    const goalColumn = goal % columns;
    const goalRow = Math.floor(goal / columns);
    const guess = (cell: number) => {
      const dx = Math.abs((cell % columns) - goalColumn);
      const dz = Math.abs(Math.floor(cell / columns) - goalRow);
      return Math.max(dx, dz) + (Math.SQRT2 - 1) * Math.min(dx, dz);
    };
    const list = new OpenList();
    costs[start] = 0;
    list.push(start, guess(start));
    while (list.size) {
      const { cell, cost: queued } = list.pop();
      if (cell === goal) break;
      const here = costs[cell] ?? Infinity;
      // A better way to this cell has been found since it was queued.
      if (queued > here + guess(cell) + 1e-6) continue;
      const column = cell % columns;
      const row = Math.floor(cell / columns);
      for (const { dx, dz, cost } of STEPS) {
        const c = column + dx;
        const r = row + dz;
        if (c < 0 || r < 0 || c >= columns || r >= rows) continue;
        const next = r * columns + c;
        // No cutting of corners: a diagonal step needs both cells beside it.
        if (!open[next] || !open[row * columns + c] || !open[r * columns + column]) continue;
        const total = here + cost;
        if (total >= (costs[next] ?? Infinity) - 1e-6) continue;
        costs[next] = total;
        cameFrom[next] = cell;
        list.push(next, total + guess(next));
      }
    }
    if (start !== goal && cameFrom[goal] === -1) return [];
    const cells = [goal];
    for (let cell = goal; cell !== start; ) {
      cell = cameFrom[cell] ?? start;
      cells.push(cell);
    }
    return cells.reverse();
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
      // As far as one can see, step by step: linear, where looking from the far end would be quadratic.
      let next = index + 1;
      while (next + 1 < points.length && this.clear(here, points[next + 1] ?? here)) next += 1;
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

  /** Reads the grid instead of the plan: a search checks thousands of points. */
  private clear(from: Vec2, to: Vec2): boolean {
    const samples = Math.max(1, Math.ceil(distance(from, to) / (CELL / 2)));
    const { minX, minZ } = this.plan.bounds;
    for (let step = 0; step <= samples; step += 1) {
      const t = step / samples;
      const column = Math.round((from.x + (to.x - from.x) * t - minX) / CELL);
      const row = Math.round((from.z + (to.z - from.z) * t - minZ) / CELL);
      if (column < 0 || row < 0 || column >= this.columns || this.open[row * this.columns + column] !== 1) return false;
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
