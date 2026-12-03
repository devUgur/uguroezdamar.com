import { describe, expect, it } from "vitest";
import type { Situation } from "../apps/api/src/work/situation.ts";
import { apiHarness } from "./_helpers/api-env.ts";

/**
 * Flow plan K3 (03.12.2026): asked "Was sollen wir jetzt machen?", the developer said nothing was on his desk. The
 * platform now computes what is due from its own tables, without a model: what waits for Ugur first, then what he can
 * start, then what is missing. One step per project leads, so that no project hides the others.
 */
async function office() {
  const h = apiHarness({});
  await h.db.exec(`
    INSERT INTO projects (id, tenant_id, name, repo, status, default_branch, write_mode, visibility) VALUES
      ('shop', 'owner', 'Shop', 'devUgur/shop', 'active', 'main', 'pr-only', 'private'),
      ('blog', 'owner', 'Blog', 'devUgur/blog', 'active', 'main', 'pr-only', 'private'),
      ('alt', 'owner', 'Alt', 'devUgur/alt', 'archived', 'main', 'pr-only', 'private');
    INSERT INTO project_policies (tenant_id, project_id, level) VALUES ('owner', 'blog', 'high');
    UPDATE projects SET goal_at = unixepoch() WHERE id = 'blog';
    UPDATE projects SET status = 'archived' WHERE id = 'uguroezdamar';
    INSERT INTO tasks (id, tenant_id, project_id, title, status, kind) VALUES ('ini', 'owner', 'shop', 'Bezahlung', 'in_progress', 'initiative');
    INSERT INTO owner_questions (id, tenant_id, initiative_id, question, asked_by) VALUES ('q1', 'owner', 'ini', 'Stripe oder PayPal', 'chef'), ('q2', 'owner', 'ini', 'Rechnung als PDF', 'chef');
    INSERT INTO workflow_runs (id, tenant_id, task_id, project_id, kind, status, step, started_by) VALUES ('wr', 'owner', 'ini', 'shop', 'planning', 'waiting_owner', 'plan', 'test');
    INSERT INTO sprints (id, tenant_id, project_id, name, goal, status) VALUES ('s1', 'owner', 'blog', 'Sprint 1', 'Artikel mit Bildern', 'planned');
    INSERT INTO tasks (id, tenant_id, project_id, title, status, kind, sprint_id) VALUES ('t1', 'owner', 'blog', 'Bilder hochladen', 'ready', 'task', 's1');
    INSERT INTO tasks (id, tenant_id, project_id, title, status, kind) VALUES ('t2', 'owner', 'shop', 'Warenkorb', 'blocked', 'task');
  `);
  return h;
}

describe("the situation (flow plan K3)", () => {
  it("leads with one step per project, what waits for Ugur first, and leaves archived projects out", async () => {
    const h = await office();
    const response = await h.request("/api/situation");
    expect(response.status).toBe(200);
    const situation = response.body as Situation;
    expect(situation.projects.map((project) => project.id)).toEqual(["blog", "shop"]);
    expect(situation.next.map((step) => step.kind)).toEqual(["answer_questions", "start_sprint", "unblock", "goal", "autonomy"]);
    // The planning waits for these answers: one step, not a second "Planung wartet auf dich".
    expect(situation.next[0]).toMatchObject({ label: "2 Rückfragen zu „Bezahlung“ beantworten", projectId: "shop", targetId: "ini", on: "initiative" });
    expect(situation.next[1]).toMatchObject({ label: "Sprint „Artikel mit Bildern“ in „Blog“ starten", targetId: "s1", on: "sprint" });
    expect(situation.next.every((step) => step.detail)).toBe(true);
    const shop = situation.projects.find((project) => project.id === "shop")!;
    expect(shop).toMatchObject({ autonomy: "manual", hasGoal: false, waitingForOwner: 1, tasks: { blocked: 1 } });
  });

  it("names a project with nothing to do as one to plan, and answers for one project alone", async () => {
    const h = await office();
    await h.db.exec("UPDATE owner_questions SET answer = 'Stripe'; UPDATE workflow_runs SET status = 'done'; UPDATE tasks SET status = 'done' WHERE id = 't2';");
    const shop = (await h.request("/api/situation?project=shop")).body as Situation;
    expect(shop.scope).toBe("shop");
    expect(shop.projects).toHaveLength(1);
    expect(shop.next.map((step) => step.kind)).toEqual(["goal", "autonomy", "plan"]);
  });
});
