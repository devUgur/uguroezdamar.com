/**
 * The commit graph of the history page as a pure function (ADR 0062, N6; plan section 7.1), the way `git log --graph
 * --topo-order` and VS Code's Git Graph draw it: children before parents, one lane per line of development, a lane
 * ends where it merges. Each row says where its commit sits and which lines cross it; the page draws from that.
 */

export interface GraphCommit {
  sha: string;
  /** First parent first; null when the mirror does not know them yet. */
  parents: string[] | null;
}

/** A line inside one row: through it, from its top into the commit, or from the commit to its bottom. */
export type Segment =
  | { kind: "through"; lane: number; color: number }
  | { kind: "in"; lane: number; color: number }
  | { kind: "out"; lane: number; color: number };

export interface GraphRow {
  sha: string;
  /** The lane of the commit's dot. */
  lane: number;
  color: number;
  segments: Segment[];
  /** A merge: more than one parent. */
  merge: boolean;
}

export interface GraphLayout {
  rows: GraphRow[];
  /** The widest row, in lanes. */
  lanes: number;
}

/** How many colors the lanes cycle through (the chart tokens). */
export const LANE_COLORS = 5;

/**
 * Children before parents, otherwise the order given (newest first). A commit waits until every child of it in the
 * list is placed, so a skewed clock never draws a line upwards.
 */
export function topoOrder<T extends GraphCommit>(commits: readonly T[]): T[] {
  const index = new Map(commits.map((commit, position) => [commit.sha, position]));
  const waiting = new Array<number>(commits.length).fill(0);
  for (const commit of commits) {
    for (const parent of new Set(commit.parents ?? [])) {
      const position = index.get(parent);
      if (position !== undefined) waiting[position] = (waiting[position] ?? 0) + 1;
    }
  }
  const ready: number[] = [];
  const insert = (position: number) => {
    let low = 0;
    let high = ready.length;
    while (low < high) {
      const middle = (low + high) >> 1;
      if ((ready[middle] ?? 0) < position) low = middle + 1;
      else high = middle;
    }
    ready.splice(low, 0, position);
  };
  commits.forEach((_, position) => (waiting[position] ? undefined : ready.push(position)));
  const ordered: T[] = [];
  while (ready.length) {
    const position = ready.shift() ?? 0;
    const commit = commits[position];
    if (!commit) continue;
    ordered.push(commit);
    for (const parent of new Set(commit.parents ?? [])) {
      const at = index.get(parent);
      if (at === undefined) continue;
      waiting[at] = (waiting[at] ?? 0) - 1;
      if (!waiting[at]) insert(at);
    }
  }
  // A cycle cannot happen in Git; should the data hold one, nothing is lost.
  if (ordered.length < commits.length) {
    const placed = new Set(ordered.map((commit) => commit.sha));
    ordered.push(...commits.filter((commit) => !placed.has(commit.sha)));
  }
  return ordered;
}

/** Lanes for commits already in topological order (see topoOrder). */
export function layoutGraph(commits: readonly GraphCommit[]): GraphLayout {
  /** What each lane waits for next: a commit's SHA, or null when the lane is free. */
  const lanes: (string | null)[] = [];
  const colors: number[] = [];
  let nextColor = 0;
  let widest = 0;
  const open = (sha: string, avoid: number): number => {
    let lane = lanes.findIndex((entry, position) => entry === null && position !== avoid);
    if (lane < 0) lane = lanes.length;
    lanes[lane] = sha;
    colors[lane] = nextColor++ % LANE_COLORS;
    return lane;
  };
  const rows = commits.map((commit): GraphRow => {
    const before = [...lanes];
    const waiting = before.flatMap((entry, position) => (entry === commit.sha ? [position] : []));
    let lane = waiting[0] ?? -1;
    if (lane < 0) {
      lane = lanes.findIndex((entry) => entry === null);
      if (lane < 0) lane = lanes.length;
      lanes[lane] = commit.sha;
      colors[lane] = nextColor++ % LANE_COLORS;
    }
    const color = colors[lane] ?? 0;
    const segments: Segment[] = [];
    before.forEach((entry, position) => {
      if (entry === null) return;
      segments.push({ kind: entry === commit.sha ? "in" : "through", lane: position, color: colors[position] ?? 0 });
    });
    // Every other lane that waited for this commit ends in it.
    for (const position of waiting.slice(1)) lanes[position] = null;
    const parents = [...new Set(commit.parents ?? [])];
    const [first, ...others] = parents;
    lanes[lane] = first ?? null;
    if (first) segments.push({ kind: "out", lane, color });
    for (const parent of others) {
      const existing = lanes.findIndex((entry, position) => entry === parent && position !== lane);
      const target = existing >= 0 ? existing : open(parent, lane);
      segments.push({ kind: "out", lane: target, color: colors[target] ?? 0 });
    }
    while (lanes.length && lanes.at(-1) === null) lanes.pop();
    widest = Math.max(widest, before.length, lanes.length, lane + 1);
    return { sha: commit.sha, lane, color, segments, merge: parents.length > 1 };
  });
  return { rows, lanes: widest };
}
