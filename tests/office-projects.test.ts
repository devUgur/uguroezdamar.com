import { describe, expect, it } from "vitest";
import { hash } from "../apps/office/src/features/agents/world/random.ts";
import { buildFloorplan, type WorldAgent } from "../apps/office/src/features/agents/world/floorplan.ts";
import { parseMainView } from "../apps/office/src/features/agents/ui/inspector/selection.ts";
import { isElsewhere, projectStates } from "../apps/office/src/features/agents/ui/projects/summary.ts";
import { PROJECT_TONES, projectTones } from "../apps/office/src/features/agents/ui/projects/tones.ts";
import { VISIBLE_ROWS, wallScroll } from "../apps/office/src/features/agents/ui/world/fixtures/wallScroll.ts";
import type { OfficeBoard, OfficeTask, ThreadProject } from "../apps/office/src/features/agents/types.ts";

/** The repositories of the office: their colors, how each one stands, and where they hang in the world. */
const now = Math.floor(Date.now() / 1000);
const project = (id: string): ThreadProject => ({ id, name: id.toUpperCase(), repo: `o/${id}`, visibility: "public" });
const task = (id: string, projectId: string | null, status: OfficeTask["status"]): OfficeTask => ({
  id, projectId, title: id, status, priority: "normal", storyPoints: null, threadId: null, updatedAt: now, agent: null,
  description: null, acceptanceCriteria: null, completionNote: null, kind: "task", parentId: null, latestReview: null,
});
const approval = (id: string, projectId: string | null) => ({ id, agentId: "developer", threadId: null, action: "repo_commit_files", summary: id, risk: null, warnings: [], expiresAt: null, projectId });
const board = (change: Partial<OfficeBoard>): OfficeBoard => ({ tasks: [], approvals: [], usage: null, policies: null, deliveries: [], initiatives: [], seats: [], answers: [], ...change });

describe("project colors", () => {
  it("gives every project its own color while there are enough, whatever the order", () => {
    const ids = ["web", "api", "cli", "shop", "docs", "video", "app", "game"];
    const tones = projectTones(ids);
    expect(new Set(Object.values(tones)).size).toBe(PROJECT_TONES.length);
    expect(projectTones([...ids].reverse())).toEqual(tones);
  });

  it("goes on with more projects than colors, each with the color of its id", () => {
    const tones = projectTones(Array.from({ length: 20 }, (_, index) => `p${index}`));
    expect(Object.keys(tones)).toHaveLength(20);
    expect(projectTones(["web"]).web).toBe(Math.floor(hash("web") * PROJECT_TONES.length) + 1);
  });
});

describe("how a project stands", () => {
  const states = projectStates(
    board({
      tasks: [task("a", "web", "in_progress"), task("b", "web", "blocked"), task("c", "api", "ready"), task("d", "api", "ready"), task("e", "api", "done"), task("f", null, "ready")],
      approvals: [approval("own", "web"), approval("company", null)],
      usage: { costUsd: 3, calls: 9, running: 1, byProject: { web: { costUsd: 2, calls: 5 } } },
    }),
    [project("empty"), project("api"), project("web")],
    { chef: { id: "a", title: "a", projectId: "web" }, reviewer: { id: "c", title: "c", projectId: "api" } },
  );

  it("lists every project, the busiest first, also those without work", () => {
    expect(states.map((state) => state.project.id)).toEqual(["web", "api", "empty"]);
    expect(states.map(({ open, running, blocked }) => ({ open, running, blocked }))).toEqual([
      { open: 2, running: 1, blocked: 1 },
      { open: 2, running: 0, blocked: 0 },
      { open: 0, running: 0, blocked: 0 },
    ]);
  });

  it("counts only what belongs to the project: its approvals, its cost, its people", () => {
    expect(states.map((state) => state.waiting)).toEqual([1, 0, 0]);
    expect(states.map((state) => state.costUsd)).toEqual([2, 0, 0]);
    expect(states.map((state) => state.people)).toEqual([["chef"], ["reviewer"], []]);
  });

  it("knows who works in another project than the one of the scope", () => {
    const ticket = { id: "a", title: "a", projectId: "web" };
    expect(isElsewhere(ticket, "api")).toBe(true);
    expect(isElsewhere(ticket, "web")).toBe(false);
    expect(isElsewhere(ticket, null)).toBe(false);
    expect(isElsewhere(null, "api")).toBe(false);
  });
});

describe("the wall with the repositories", () => {
  const team = (developers: number): WorldAgent[] => Array.from({ length: developers }, (_, index) => ({ id: `dev-${index}`, role: "coding-agent", desk: { x: index, y: 1 } }));

  it("hangs exactly once, in the first dev room, however far the dev floor grows", () => {
    for (const developers of [0, 2, 4, 5, 13]) {
      const walls = buildFloorplan(team(developers)).fixtures.filter((fixture) => fixture.kind === "projects");
      expect(walls.map((fixture) => fixture.roomId), `${developers} developers`).toEqual(["dev-1"]);
    }
  });

  it("stands still while everything fits, and goes round row by row when it does not", () => {
    for (const seconds of [0, 2, 100]) expect(wallScroll(seconds, VISIBLE_ROWS, null)).toBe(0);
    expect(wallScroll(1, 7, null)).toBe(0);
    expect(wallScroll(3.3, 7, null)).toBe(1);
    // After the last row it is back at the first.
    expect(wallScroll(3.2 * 7 + 1, 7, null)).toBe(0);
    for (let seconds = 0; seconds < 60; seconds += 0.1) {
      const scrolled = wallScroll(seconds, 7, null);
      expect(scrolled >= 0 && scrolled < 7).toBe(true);
    }
  });

  it("keeps a chosen project in view", () => {
    expect(wallScroll(42, 7, 5)).toBe(5);
    expect(wallScroll(42, VISIBLE_ROWS, 3)).toBe(0);
  });

  it("has an address", () => {
    expect(parseMainView(new URLSearchParams("view=projects"))).toBe("projects");
  });
});
