import { describe, expect, it } from "vitest";
import { apiHarness } from "./_helpers/api-env.ts";
import { TASK_STATUSES, TRANSITIONS, type TaskStatus } from "../apps/api/src/work/tasks.ts";

/** The write paths of the board: POST /api/tasks and PATCH /api/tasks/:id (status, assignment, acceptance). */
type Harness = ReturnType<typeof apiHarness>;
type TaskBody = { id: string; status: string; agent: { id: string; name: string } | null; completionNote: string | null; completedBy: string | null; completedAt: number | null };

async function create(h: Harness) {
  const created = await h.request("/api/tasks", { method: "POST", body: { title: "Footer verlinken", projectId: "uguroezdamar" } });
  return { response: created, task: created.body as TaskBody };
}

/** A task in a given status; the state is set directly so every edge of TRANSITIONS can start from its source. */
async function taskIn(h: Harness, status: TaskStatus) {
  const { task } = await create(h);
  await h.db.prepare("UPDATE tasks SET status = ? WHERE id = ?").bind(status, task.id).run();
  return task.id;
}

const patch = (h: Harness, id: string, body: Record<string, unknown>) => h.request(`/api/tasks/${id}`, { method: "PATCH", body });
const row = (h: Harness, id: string) => h.db.prepare("SELECT status, agent_id, completion_note, completed_by, completed_at FROM tasks WHERE id = ?").bind(id).first();

describe("POST /api/tasks", () => {
  it("creates a task in the backlog without an agent", async () => {
    const h = apiHarness();
    const { response, task } = await create(h);
    expect(response.status).toBe(201);
    expect(task.status).toBe("backlog");
    expect(task.agent).toBeNull();
    expect((await row(h, task.id))?.agent_id).toBeNull();
  });
});

describe("PATCH /api/tasks/:id assignment", () => {
  it("assigns an active agent and returns its name", async () => {
    const h = apiHarness();
    const { task } = await create(h);
    const name = (await h.db.prepare("SELECT name FROM agents WHERE id = 'developer'").first<{ name: string }>())!.name;
    const response = await patch(h, task.id, { agentId: "developer" });
    expect(response.status).toBe(200);
    expect((response.body as TaskBody).agent).toMatchObject({ id: "developer", name });
    expect((await row(h, task.id))?.agent_id).toBe("developer");
  });

  it("rejects an unknown agent and an inactive one with 400", async () => {
    const h = apiHarness();
    const { task } = await create(h);
    expect((await patch(h, task.id, { agentId: "no-such-agent" })).status).toBe(400);
    await h.db.prepare("UPDATE agents SET active = 0 WHERE id = 'developer'").run();
    expect((await patch(h, task.id, { agentId: "developer" })).status).toBe(400);
    expect((await row(h, task.id))?.agent_id).toBeNull();
  });
});

describe("PATCH /api/tasks/:id status", () => {
  it("accepts every allowed transition with 200", async () => {
    for (const from of TASK_STATUSES) {
      for (const to of TRANSITIONS[from]) {
        const h = apiHarness();
        const id = await taskIn(h, from);
        const body = to === "done" ? { status: to, completionNote: "Manuell geprüft: Footer-Link führt zu /impressum." } : { status: to };
        const response = await patch(h, id, body);
        expect(response.status, `${from} → ${to}`).toBe(200);
        expect((await row(h, id))?.status, `${from} → ${to}`).toBe(to);
      }
    }
  });

  it("rejects every transition outside TRANSITIONS with 409 and leaves the card unchanged", async () => {
    for (const from of TASK_STATUSES) {
      for (const to of TASK_STATUSES) {
        if (to === from || TRANSITIONS[from].includes(to)) continue;
        const h = apiHarness();
        const id = await taskIn(h, from);
        const before = await row(h, id);
        const response = await patch(h, id, { status: to, completionNote: "Manuell geprüft: Footer-Link führt zu /impressum." });
        expect(response.status, `${from} → ${to}`).toBe(409);
        expect(await row(h, id), `${from} → ${to}`).toEqual(before);
      }
    }
  });

  it("rejects an unknown status with 400", async () => {
    const h = apiHarness();
    const { task } = await create(h);
    expect((await patch(h, task.id, { status: "nonsense" })).status).toBe(400);
  });

  it("refuses status qa with 409: QA starts only through the reviewer handover", async () => {
    const h = apiHarness();
    for (const from of ["review", "in_progress", "backlog"] as const) {
      const id = await taskIn(h, from);
      expect((await patch(h, id, { status: "qa" })).status, from).toBe(409);
      expect((await row(h, id))?.status).toBe(from);
    }
  });
});

describe("PATCH /api/tasks/:id acceptance", () => {
  const note = (length: number) => "a".repeat(length);

  it("refuses done without a note or with a note under 20 characters (400)", async () => {
    const h = apiHarness();
    const id = await taskIn(h, "qa");
    expect((await patch(h, id, { status: "done" })).status).toBe(400);
    expect((await patch(h, id, { status: "done", completionNote: note(19) })).status).toBe(400);
    expect((await patch(h, id, { status: "done", completionNote: `${note(10)}${" ".repeat(30)}` })).status).toBe(400);
    expect((await patch(h, id, { status: "done", completionNote: note(2_001) })).status).toBe(400);
    expect((await row(h, id))?.status).toBe("qa");
  });

  it("accepts notes of 20 and 2000 characters and records note, actor and time", async () => {
    for (const length of [20, 2_000]) {
      const h = apiHarness();
      const id = await taskIn(h, "qa");
      const response = await patch(h, id, { status: "done", completionNote: note(length) });
      expect(response.status, String(length)).toBe(200);
      expect(await row(h, id)).toMatchObject({ status: "done", completion_note: note(length), completed_by: "test" });
      expect((await row(h, id))?.completed_at).toBeTruthy();
      expect(response.body).toMatchObject({ status: "done", completionNote: note(length), completedBy: "test" });
    }
  });
});

describe("PATCH /api/tasks/:id conflict", () => {
  it("answers 409 and changes nothing when the status moved after the task was read", async () => {
    const h = apiHarness();
    const id = await taskIn(h, "backlog");
    // Another writer moves the card between the read and the update of this request.
    const prepare = h.db.prepare.bind(h.db);
    let raced = false;
    h.db.prepare = ((sql: string) => {
      if (!raced && sql.includes("UPDATE tasks SET title = ?")) {
        raced = true;
        return {
          bind: (...args: unknown[]) => ({
            run: async () => {
              await prepare("UPDATE tasks SET status = 'blocked' WHERE id = ?").bind(id).run();
              return prepare(sql).bind(...args).run();
            },
          }),
        };
      }
      return prepare(sql);
    }) as typeof h.db.prepare;
    const response = await patch(h, id, { status: "ready" });
    expect(raced).toBe(true);
    expect(response.status).toBe(409);
    expect((await row(h, id))?.status).toBe("blocked");
  });
});
