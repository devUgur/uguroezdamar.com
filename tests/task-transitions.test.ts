import { readdirSync, readFileSync } from "node:fs";
import { join, resolve } from "node:path";
import ts from "typescript";
import { describe, expect, it } from "vitest";
import type { Env } from "../apps/api/src/env.ts";
import { OWNER_TENANT } from "../apps/api/src/tenancy.ts";
import { allowed, TransitionError, transitionStatements, transitionsOf, transitionTask } from "../apps/api/src/work/transition.ts";
import { apiHarness } from "./_helpers/api-env.ts";

const apiSource = resolve(import.meta.dirname, "../apps/api/src");

function files(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const path = join(dir, entry.name);
    if (entry.isDirectory()) return files(path);
    return entry.name.endsWith(".ts") ? [path] : [];
  });
}

/** Every string and template literal of a file, template holes as ${…}. */
function literals(path: string): { text: string; line: number }[] {
  const source = ts.createSourceFile(path, readFileSync(path, "utf8"), ts.ScriptTarget.Latest, true);
  const found: { text: string; line: number }[] = [];
  const visit = (node: ts.Node): void => {
    let text: string | undefined;
    if (ts.isStringLiteral(node) || ts.isNoSubstitutionTemplateLiteral(node)) text = node.text;
    else if (ts.isTemplateExpression(node)) text = node.head.text + node.templateSpans.map((span) => `\${…}${span.literal.text}`).join("");
    if (text !== undefined) found.push({ text, line: source.getLineAndCharacterOfPosition(node.getStart()).line + 1 });
    if (!ts.isTemplateExpression(node)) ts.forEachChild(node, visit);
    else node.templateSpans.forEach((span) => ts.forEachChild(span.expression, visit));
  };
  visit(source);
  return found;
}

/** The SET part of an UPDATE on tasks, up to WHERE. */
const TASK_UPDATE = /\bUPDATE\s+tasks\s+SET\s+([\s\S]*?)(?:\bWHERE\b|$)/i;

describe("one way to change a ticket's status (ADR 0062, N2)", () => {
  it("sets tasks.status nowhere but in work/transition.ts", () => {
    const raw: string[] = [];
    for (const path of files(apiSource)) {
      const name = path.slice(apiSource.length + 1).replace(/\\/g, "/");
      if (name === "work/transition.ts") continue;
      for (const { text, line } of literals(path)) {
        const set = TASK_UPDATE.exec(text)?.[1];
        if (set && /\bstatus\s*=/.test(set)) raw.push(`${name}:${line}: ${text.replace(/\s+/g, " ").slice(0, 90)}`);
      }
    }
    // A status set in raw SQL skips the rules and the log. Use transitionTask or transitionStatements.
    expect(raw).toEqual([]);
  });

  it("lets each source make only its own moves", () => {
    expect(allowed("owner", "qa", "done")).toBe(true);
    expect(allowed("owner", "backlog", "done")).toBe(false);
    expect(allowed("workflow", "review", "qa")).toBe(true);
    expect(allowed("owner", "review", "qa")).toBe(false);
    expect(allowed("workflow", "done", "backlog")).toBe(false);
    // Git (N5) finishes and starts work, but never leaves blocked and never sends to QA.
    expect(allowed("git", "review", "done")).toBe(true);
    expect(allowed("git", "blocked", "in_progress")).toBe(false);
    expect(allowed("git", "review", "qa")).toBe(false);
    const env = apiHarness().env as unknown as Env;
    const t = { tenantId: OWNER_TENANT, taskId: "x" };
    expect(() => transitionStatements(env, { ...t, from: ["backlog"], to: "done", source: "owner" })).toThrow(TransitionError);
    expect(() => transitionStatements(env, { ...t, from: "any", to: "qa", source: "git" })).toThrow(TransitionError);
    expect(() => transitionStatements(env, { tenantId: OWNER_TENANT, from: ["backlog"], to: "ready", source: "owner" })).toThrow(/taskId oder where/);
    expect(() => transitionStatements(env, { ...t, from: ["ready"], to: "backlog", source: "owner", set: { sql: "status = ?", binds: ["done"] } })).toThrow(/nicht in set/);
    expect(() => transitionStatements(env, { ...t, from: ["review"], to: "blocked", source: "owner", completion: { note: "x", by: "y" } })).toThrow(/nur mit done/);
  });
});

describe("transitions in the database", () => {
  async function ticket(h: ReturnType<typeof apiHarness>, title: string): Promise<string> {
    const created = await h.request("/api/tasks", { method: "POST", body: { title, projectId: "uguroezdamar" } });
    expect(created.status).toBe(201);
    return (created.body as { id: string }).id;
  }
  const statusOf = async (env: Env, id: string) =>
    (await env.DB.prepare("SELECT status, completion_note, completed_by, completed_at FROM tasks WHERE tenant_id = ? AND id = ?").bind(OWNER_TENANT, id)
      .first<{ status: string; completion_note: string | null; completed_by: string | null; completed_at: number | null }>());

  it("logs the owner's move on the board with who made it", async () => {
    const h = apiHarness();
    const env = h.env as unknown as Env;
    const id = await ticket(h, "Von Hand");
    expect((await h.request(`/api/tasks/${id}`, { method: "PATCH", body: { status: "ready", title: "Von Hand, umbenannt" } })).status).toBe(200);
    expect((await statusOf(env, id))?.status).toBe("ready");
    const log = await transitionsOf(env, OWNER_TENANT, id);
    expect(log).toEqual([expect.objectContaining({ from: "backlog", to: "ready", source: "owner" })]);
    expect(log[0]?.actor).toBeTruthy();
    // A change without a new status leaves the log alone.
    expect((await h.request(`/api/tasks/${id}`, { method: "PATCH", body: { title: "Nur der Titel" } })).status).toBe(200);
    expect(await transitionsOf(env, OWNER_TENANT, id)).toHaveLength(1);
    // A move the board does not allow is refused before it reaches the database.
    expect((await h.request(`/api/tasks/${id}`, { method: "PATCH", body: { status: "qa" } })).status).toBe(409);
  });

  it("moves many tickets with one statement and logs exactly those that moved", async () => {
    const h = apiHarness();
    const env = h.env as unknown as Env;
    const [a, b, c] = [await ticket(h, "A"), await ticket(h, "B"), await ticket(h, "C")];
    await transitionTask(env, { tenantId: OWNER_TENANT, taskId: b, from: ["backlog"], to: "ready", source: "workflow" });
    const moved = await transitionTask(env, {
      tenantId: OWNER_TENANT, where: { sql: "id IN (?, ?)", binds: [a, b] }, from: "any", to: "done", source: "workflow", actor: "qa", reason: "Runde geschlossen",
    });
    expect(moved).toBe(2);
    expect((await statusOf(env, c))?.status).toBe("backlog");
    expect(await transitionsOf(env, OWNER_TENANT, a)).toEqual([expect.objectContaining({ from: "backlog", to: "done", source: "workflow", actor: "qa", reason: "Runde geschlossen" })]);
    expect((await transitionsOf(env, OWNER_TENANT, b)).map((line) => `${line.from}>${line.to}`)).toEqual(["ready>done", "backlog>ready"]);
    expect(await transitionsOf(env, OWNER_TENANT, c)).toEqual([]);
    // Already there: nothing moves, nothing is logged.
    expect(await transitionTask(env, { tenantId: OWNER_TENANT, taskId: a, from: "any", to: "done", source: "workflow" })).toBe(0);
    expect(await transitionsOf(env, OWNER_TENANT, a)).toHaveLength(1);
  });

  it("records the acceptance with done and keeps other tenants out", async () => {
    const h = apiHarness();
    const env = h.env as unknown as Env;
    const id = await ticket(h, "Abnahme");
    expect(await transitionTask(env, { tenantId: "someone-else", taskId: id, from: "any", to: "done", source: "workflow" })).toBe(0);
    expect(await transitionTask(env, {
      tenantId: OWNER_TENANT, taskId: id, from: "any", to: "done", source: "workflow", actor: "qa", evidence: "pr:7",
      completion: { note: "gemergt als #7", by: "qa" },
    })).toBe(1);
    const row = await statusOf(env, id);
    expect(row).toEqual(expect.objectContaining({ status: "done", completion_note: "gemergt als #7", completed_by: "qa" }));
    expect(row?.completed_at).toBeGreaterThan(0);
    expect((await transitionsOf(env, OWNER_TENANT, id))[0]).toEqual(expect.objectContaining({ evidence: "pr:7" }));
  });
});
