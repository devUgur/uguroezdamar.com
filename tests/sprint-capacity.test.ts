import { describe, expect, it } from "vitest";
import { capacityLine, sprintCapacity, writeSprintReport } from "../apps/api/src/work/capacity.ts";
import { apiHarness } from "./_helpers/api-env.ts";

/** ADR 0058, B4: sprint capacity is yesterday's weather, the mean of what the last three sprints delivered. */
describe("sprint capacity", () => {
  it("writes a report of a finished sprint and plans from the last three", async () => {
    const { env, db } = apiHarness({});
    const sprint = async (name: string, at: number, done: number[], open: number[] = []) => {
      const id = crypto.randomUUID();
      await db.prepare("INSERT INTO sprints (id, tenant_id, project_id, name, status, starts_at, created_at, updated_at) VALUES (?, 'owner', 'uguroezdamar', ?, 'done', ?, ?, ?)").bind(id, name, at, at, at + 3 * 86_400).run();
      for (const [index, points] of [...done, ...open].entries()) {
        await db.prepare("INSERT INTO tasks (id, tenant_id, project_id, sprint_id, kind, title, status, story_points) VALUES (?, 'owner', 'uguroezdamar', ?, 'story', ?, ?, ?)")
          .bind(crypto.randomUUID(), id, `${name} ${index}`, index < done.length ? "done" : "ready", points).run();
      }
      return writeSprintReport(env, "owner", id);
    };
    expect(capacityLine(await sprintCapacity(env, "owner", "uguroezdamar"))).toBe("");
    expect(await sprint("S1", 1_000, [3, 3, 2], [5])).toEqual({ ticketsPlanned: 4, ticketsDone: 3, pointsPlanned: 13, pointsDone: 8, rework: 0, days: 3 });
    await sprint("S2", 2_000_000, [5, 5]);
    await sprint("S3", 3_000_000, [2]);
    await sprint("S4", 4_000_000, [3, 3, 3]);
    // S1 is the oldest of four and falls out of the mean.
    expect(await sprintCapacity(env, "owner", "uguroezdamar")).toEqual({ points: 7, tickets: 2, sprints: 3 });
    expect(capacityLine(await sprintCapacity(env, "owner", "uguroezdamar"))).toContain("2 Tickets, 7 Punkte");
  });
});
