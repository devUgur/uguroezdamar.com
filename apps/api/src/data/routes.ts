import type { Caller } from "../auth.ts";
import type { Env } from "../env.ts";
import { OWNER_TENANT } from "../tenancy.ts";
import { keptFor } from "../retention.ts";
import { DATA_GROUPS, DATA_TABLES, isProtected, type DataTable } from "./catalog.ts";

/**
 * Looking into the agent database (ADR 0050): which tables there are, how full they are, and their rows. Read-only and
 * for the owner only (`data:read`); protected columns are masked before anything leaves the API.
 */
const PAGE = 50;
const MAX_OFFSET = 100_000;
/** A cell is cut here; the length of the whole is shown. */
const MAX_CELL = 2_000;

function json(data: unknown, status = 200): Response {
  return new Response(JSON.stringify(data), { status, headers: { "content-type": "application/json; charset=utf-8", "cache-control": "no-store" } });
}

function cell(table: string, column: string, value: unknown): string | number | null | { protected: true } {
  if (value === null || value === undefined) return null;
  if (isProtected(table, column)) return { protected: true };
  if (typeof value === "number") return value;
  const text = typeof value === "string" ? value : JSON.stringify(value);
  return text.length > MAX_CELL ? `${text.slice(0, MAX_CELL)} … (${text.length} Zeichen)` : text;
}

/** One statement for all tables: a round trip instead of one per table. */
async function overview(env: Env, tenantId: string) {
  const counts = DATA_TABLES.map(({ name, tenant }) => `(SELECT COUNT(*) FROM ${name}${tenant ? " WHERE tenant_id = ?1" : ""}) AS ${name}`).join(", ");
  const [row, last] = await Promise.all([
    env.DB.prepare(`SELECT ${counts}`).bind(tenantId).first<Record<string, number>>(),
    env.DB.prepare("SELECT ts FROM events WHERE tenant_id = ? ORDER BY id DESC LIMIT 1").bind(tenantId).first<{ ts: number }>(),
  ]);
  return {
    environment: env.API_ENV || "production",
    storage: { database: env.STORAGE.d1, region: env.STORAGE.d1Region, config: env.STORAGE.kv, files: env.STORAGE.r2 },
    /** When the API last wrote an event down; events carry their time as the API stores it. */
    lastEventAt: last ? Number(last.ts) : null,
    groups: DATA_GROUPS.map((group) => ({
      name: group,
      tables: DATA_TABLES.filter((entry) => entry.group === group).map(({ name, label }) => ({ name, label, rows: Number(row?.[name] ?? 0), kept: keptFor(name) })),
    })),
  };
}

async function rows(env: Env, tenantId: string, entry: DataTable, offset: number) {
  // One row more than shown tells whether there is a next page. Names come from the catalog, never from the request.
  const statement = env.DB.prepare(`SELECT * FROM ${entry.name} ${entry.tenant ? "WHERE tenant_id = ?" : ""} ORDER BY ${entry.order} DESC LIMIT ${PAGE + 1} OFFSET ${offset}`);
  const { results } = await (entry.tenant ? statement.bind(tenantId) : statement).all<Record<string, unknown>>();
  const shown = results.slice(0, PAGE);
  const columns = Object.keys(shown[0] ?? {}).filter((column) => column !== "tenant_id" && column !== "rowid");
  return {
    table: { name: entry.name, label: entry.label, group: entry.group },
    columns: columns.map((name) => ({ name, protected: isProtected(entry.name, name) })),
    rows: shown.map((row) => columns.map((column) => cell(entry.name, column, row[column]))),
    offset,
    pageSize: PAGE,
    more: results.length > PAGE,
  };
}

/** GET /api/data and GET /api/data/tables/:name?offset=. */
export async function handleData(request: Request, env: Env, caller: Caller, url: URL, path: string): Promise<Response | null> {
  if (path !== "/api/data" && !path.startsWith("/api/data/")) return null;
  if (request.method !== "GET") return json({ error: "Methode nicht erlaubt" }, 405);
  if (caller.tenantId !== OWNER_TENANT || !caller.scopes.includes("data:read")) return json({ error: "Nur der Owner darf die Datenbank einsehen." }, 403);
  if (path === "/api/data") return json(await overview(env, caller.tenantId));
  const name = path.match(/^\/api\/data\/tables\/([a-z_]{1,60})$/)?.[1];
  const entry = DATA_TABLES.find((candidate) => candidate.name === name);
  if (!entry) return json({ error: "Tabelle nicht gefunden" }, 404);
  const offset = Math.min(MAX_OFFSET, Math.max(0, Math.floor(Number(url.searchParams.get("offset")) || 0)));
  return json(await rows(env, caller.tenantId, entry, offset));
}
