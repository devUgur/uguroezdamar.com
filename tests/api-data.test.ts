import { describe, expect, it } from "vitest";
import { DATA_TABLES, isProtected } from "../apps/api/src/data/catalog.ts";
import { apiHarness } from "./_helpers/api-env.ts";
import { sqliteD1 } from "./_helpers/sqlite-d1.ts";

/** The owner's look into the agent database (ADR 0050): complete, read-only, and never a secret. */
const OWNER = { "x-portal-scopes": "data:read" };

function schema() {
  const { raw } = sqliteD1();
  const names = (raw.prepare("SELECT name FROM sqlite_master WHERE type = 'table'").all() as { name: string }[]).map((row) => row.name);
  return names
    .filter((name) => !/^(sqlite_|knowledge_fts|_migrations)/.test(name))
    .map((name) => ({ name, columns: (raw.prepare(`PRAGMA table_info("${name}")`).all() as { name: string }[]).map((column) => column.name) }));
}

describe("the data catalog", () => {
  it("names every table of the schema, with an order column it has and the tenant it belongs to", () => {
    const tables = schema();
    expect(DATA_TABLES.map((entry) => entry.name).sort()).toEqual(tables.map((entry) => entry.name).sort());
    for (const entry of DATA_TABLES) {
      const columns = tables.find((candidate) => candidate.name === entry.name)?.columns ?? [];
      expect(columns, entry.name).toContain(entry.order);
      // node_link_requests gets its tenant only with the approval.
      if (entry.name !== "node_link_requests") expect(columns.includes("tenant_id"), entry.name).toBe(entry.tenant);
    }
  });

  it("protects everything that looks like a credential, and not the token counters", () => {
    const open = schema().flatMap(({ name, columns }) =>
      columns
        .filter((column) => /secret|cipher|hash|password|private_key|(access|refresh)_token|_iv$|^iv$|_code$/.test(column) && !isProtected(name, column))
        .map((column) => `${name}.${column}`),
    );
    expect(open).toEqual([]);
    expect(isProtected("model_calls", "tokens_in")).toBe(false);
    expect(isProtected("runs", "tokens_out")).toBe(false);
  });
});

describe("GET /api/data", () => {
  it("is for the owner only", async () => {
    const h = apiHarness();
    expect((await h.request("/api/data")).status).toBe(403);
    expect((await h.request("/api/data/tables/tasks")).status).toBe(403);
  });

  it("counts the rows per table", async () => {
    const h = apiHarness();
    await h.request("/api/tasks", { method: "POST", body: { title: "Sichtbar" } });
    const { status, body } = await h.request("/api/data", { headers: OWNER });
    expect(status).toBe(200);
    const tables = (body as { groups: { tables: { name: string; rows: number }[] }[] }).groups.flatMap((group) => group.tables);
    expect(tables.find((entry) => entry.name === "tasks")?.rows).toBe(1);
    expect(tables).toHaveLength(DATA_TABLES.length);
  });

  it("reads every table and masks protected columns", async () => {
    const h = apiHarness();
    for (const { name } of DATA_TABLES) expect((await h.request(`/api/data/tables/${name}`, { headers: OWNER })).status, name).toBe(200);
    await h.db
      .prepare("INSERT INTO provider_credentials (tenant_id, provider_id, ciphertext, iv, key_hint, created_at, updated_at) VALUES ('owner', 'openai', 'GEHEIM', 'IV', 'abcd', 1, 1)")
      .run();
    const { body } = await h.request("/api/data/tables/provider_credentials", { headers: OWNER });
    expect(JSON.stringify(body)).not.toContain("GEHEIM");
    expect(JSON.stringify(body)).toContain("abcd");
  });

  it("shows no other tenant's rows, pages, and refuses unknown tables", async () => {
    const h = apiHarness();
    await h.db.prepare("INSERT INTO tenants (id, name) VALUES ('anderer', 'Anderer')").run();
    await h.db.prepare("INSERT INTO projects (id, tenant_id, name, status) VALUES ('fremd', 'anderer', 'Fremdes Projekt', 'active')").run();
    const projects = (await h.request("/api/data/tables/projects", { headers: OWNER })).body;
    expect(JSON.stringify(projects)).not.toContain("Fremdes Projekt");
    for (let index = 0; index < 51; index += 1) {
      await h.db.prepare("INSERT INTO model_calls (tenant_id, provider, model, status, cost_usd, ts) VALUES ('owner', 'test', 'test', 'ok', 0, ?)").bind(index).run();
    }
    const first = (await h.request("/api/data/tables/model_calls", { headers: OWNER })).body as { rows: unknown[]; more: boolean };
    expect([first.rows.length, first.more]).toEqual([50, true]);
    const second = (await h.request("/api/data/tables/model_calls?offset=50", { headers: OWNER })).body as { rows: unknown[]; more: boolean };
    expect([second.rows.length, second.more]).toEqual([1, false]);
    expect((await h.request("/api/data/tables/sqlite_master", { headers: OWNER })).status).toBe(404);
    expect((await h.request("/api/data/tables/tasks", { method: "DELETE", headers: OWNER })).status).toBe(405);
  });
});
