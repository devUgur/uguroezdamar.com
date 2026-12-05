import { describe, expect, it } from "vitest";
import { centered, clampRect, defaultRect, GAP, MIN, modeRect, resizeRect, snapZone, TOP, unsnapped, workArea } from "../apps/office/src/ui/window/geometry.ts";
import { parsePlacements } from "../apps/office/src/ui/window/placement.ts";
import { closed, dockAction, EMPTY_DESK, followAddress, frontOf, minimized, opened, stateOf } from "../apps/office/src/features/agents/ui/office/desk.ts";

const stage = { w: 1400, h: 900 };

describe("windows on the stage", () => {
  it("open in the middle below the bar, and a step further down the cascade", () => {
    const first = defaultRect(stage);
    expect(first.w).toBe(1024);
    expect(first.h).toBe(592);
    expect(first.x).toBe((stage.w - 1024) / 2);
    expect(first.y).toBeGreaterThanOrEqual(TOP);
    const second = defaultRect(stage, 1);
    expect(second.x - first.x).toBe(second.y - first.y);
    expect(second.x).toBeGreaterThan(first.x);
  });

  it("fill a small stage without leaving it", () => {
    const small = { w: 500, h: 400 };
    const rect = defaultRect(small);
    const area = workArea(small);
    expect(rect.x).toBeGreaterThanOrEqual(area.x);
    expect(rect.x + rect.w).toBeLessThanOrEqual(area.x + area.w);
    expect(rect.y + rect.h).toBeLessThanOrEqual(area.y + area.h);
  });

  it("stay inside the stage and never get smaller than usable", () => {
    expect(clampRect({ x: -400, y: 0, w: 100, h: 50 }, stage)).toEqual({ x: GAP, y: TOP, w: MIN.w, h: MIN.h });
    expect(clampRect({ x: 2000, y: 2000, w: 5000, h: 5000 }, stage)).toEqual(workArea(stage));
  });

  it("resize from any edge while the opposite one stays", () => {
    const start = { x: 200, y: 200, w: 600, h: 400 };
    expect(resizeRect(start, "se", 50, 30, stage)).toEqual({ x: 200, y: 200, w: 650, h: 430 });
    expect(resizeRect(start, "nw", -50, -30, stage)).toEqual({ x: 150, y: 170, w: 650, h: 430 });
    // Shrunk past the least size, the right edge does not move.
    const narrow = resizeRect(start, "w", 1000, 0, stage);
    expect(narrow.w).toBe(MIN.w);
    expect(narrow.x + narrow.w).toBe(start.x + start.w);
    // Not above the bar.
    expect(resizeRect(start, "n", 0, -1000, stage).y).toBe(TOP);
  });

  it("snap to the whole stage at the top and to a half at a side", () => {
    expect(snapZone({ x: 600, y: 10 }, stage)).toBe("max");
    expect(snapZone({ x: 4, y: 400 }, stage)).toBe("left");
    expect(snapZone({ x: stage.w - 2, y: 400 }, stage)).toBe("right");
    expect(snapZone({ x: 600, y: 400 }, stage)).toBeNull();
    const normal = { x: 300, y: 300, w: 500, h: 400 };
    const left = modeRect("left", normal, stage);
    const right = modeRect("right", normal, stage);
    expect(left.x).toBe(GAP);
    expect(right.x + right.w).toBe(stage.w - GAP);
    expect(right.x - (left.x + left.w)).toBeGreaterThanOrEqual(GAP);
    expect(modeRect("max", normal, stage)).toEqual(workArea(stage));
    expect(modeRect("normal", normal, stage)).toEqual(normal);
  });

  it("get their own size back when dragged out of a mode, under the pointer", () => {
    const current = workArea(stage);
    const pointer = { x: current.x + current.w / 2, y: current.y + 10 };
    const rect = unsnapped({ x: 0, y: 0, w: 600, h: 400 }, current, pointer, stage);
    expect(rect.w).toBe(600);
    expect(rect.x + rect.w / 2).toBe(pointer.x);
    expect(centered({ x: 0, y: 0, w: 600, h: 400 }, stage).x).toBe(GAP + (workArea(stage).w - 600) / 2);
  });
});

describe("where one put the windows", () => {
  it("is read back, and whatever is broken falls back", () => {
    const stored = JSON.stringify({ board: { rect: { x: 10.4, y: 70, w: 600, h: 400 }, mode: "left" }, chats: { rect: { x: "a" }, mode: "huge" }, "Bad Id": { mode: "max" } });
    expect(parsePlacements(stored)).toEqual({ board: { rect: { x: 10, y: 70, w: 600, h: 400 }, mode: "left" }, chats: { rect: null, mode: "normal" } });
    expect(parsePlacements("not json")).toEqual({});
    expect(parsePlacements("[1]")).toEqual({});
  });
});

describe("the desk of the office", () => {
  it("brings what opens to the front and keeps the others behind", () => {
    const desk = opened(opened(EMPTY_DESK, "board"), "chats");
    expect(frontOf(desk)).toBe("chats");
    expect(stateOf(desk, "board")).toBe("open");
    expect(stateOf(desk, "projects")).toBe("closed");
    expect(frontOf(opened(desk, "board"))).toBe("board");
  });

  it("minimizes into the bar; the next one comes to the front", () => {
    const desk = minimized(opened(opened(EMPTY_DESK, "board"), "chats"), "chats");
    expect(stateOf(desk, "chats")).toBe("minimized");
    expect(frontOf(desk)).toBe("board");
    expect(frontOf(closed(desk, "board"))).toBeNull();
    expect(stateOf(opened(desk, "chats"), "chats")).toBe("open");
  });

  it("follows the address: a window it names comes forward, the world clears what is to be seen", () => {
    const desk = minimized(opened(opened(EMPTY_DESK, "projects"), "board"), "projects");
    expect(frontOf(followAddress(desk, "chats"))).toBe("chats");
    expect(followAddress(desk, "board")).toBe(desk);
    const world = followAddress(desk, "world");
    expect(frontOf(world)).toBeNull();
    expect(stateOf(world, "projects")).toBe("minimized");
    expect(stateOf(world, "board")).toBe("closed");
  });

  it("answers a click in the bar as a dock does", () => {
    const desk = opened(opened(EMPTY_DESK, "board"), "chats");
    expect(dockAction(desk, "projects")).toBe("open");
    expect(dockAction(desk, "board")).toBe("focus");
    expect(dockAction(desk, "chats")).toBe("minimize");
    expect(dockAction(minimized(desk, "chats"), "chats")).toBe("open");
  });
});
