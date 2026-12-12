import { describe, expect, it } from "vitest";
import type { Env } from "../apps/api/src/env.ts";
import { clipResult, TOOL_RESULT_CHARS } from "../apps/api/src/runtime/loop.ts";
import { FILE_SECTION_CHARS, fileSection } from "../apps/api/src/tools/github.ts";
import { ABANDONED_RUN_MS, closeAbandonedRuns, startRun } from "../apps/api/src/usage/ledger.ts";
import { sqliteD1 } from "./_helpers/sqlite-d1.ts";

describe("a tool result that is too long", () => {
  it("stays as it is when it fits", () => {
    expect(clipResult('{"ok":true}')).toBe('{"ok":true}');
  });

  it("is cut to the limit and says how much is missing", () => {
    const clipped = clipResult("x".repeat(TOOL_RESULT_CHARS + 5_000));
    expect(clipped.length).toBe(TOOL_RESULT_CHARS);
    expect(clipped).toContain(`Gekürzt: ${TOOL_RESULT_CHARS} von ${TOOL_RESULT_CHARS + 5_000} Zeichen`);
  });
});

describe("reading a file in sections", () => {
  const lines = Array.from({ length: 2_000 }, (_, index) => `line ${index + 1} ${"·".repeat(20)}`);
  const file = lines.join("\n");

  it("returns a small file whole and not truncated", () => {
    expect(fileSection("a\nb\nc")).toEqual({ lines: 3, fromLine: 1, toLine: 3, truncated: false, content: "a\nb\nc" });
  });

  it("cuts a large file at a line end, under the limit of a tool result, and names the next line", () => {
    const first = fileSection(file);
    expect(first.truncated).toBe(true);
    expect(first.content.length).toBeLessThanOrEqual(FILE_SECTION_CHARS);
    expect(first.content.endsWith(lines[first.toLine - 1]!)).toBe(true);
    expect(first.nextLine).toBe(first.toLine + 1);
    expect(JSON.stringify(first).length).toBeLessThan(TOOL_RESULT_CHARS);
  });

  it("reads on from the named line until the file ends, without a gap or an overlap", () => {
    const parts: string[] = [];
    let from: number | undefined = 1;
    while (from) {
      const section = fileSection(file, from);
      parts.push(section.content);
      from = section.nextLine;
    }
    expect(parts.join("\n")).toBe(file);
  });

  it("gives the beginning of a single line that is longer than a section", () => {
    const section = fileSection(`${"m".repeat(FILE_SECTION_CHARS * 2)}\nend`);
    expect(section).toMatchObject({ fromLine: 1, toLine: 1, truncated: true, nextLine: 2 });
    expect(section.content.length).toBe(FILE_SECTION_CHARS);
  });

  it("starts at the last line when asked for one behind the end", () => {
    expect(fileSection("a\nb", 9)).toMatchObject({ fromLine: 2, toLine: 2, truncated: false, content: "b" });
  });
});

describe("runs the ledger still calls running", () => {
  it("end with a reason after a day without a model call; a run with a recent call stays", async () => {
    const db = sqliteD1();
    const env = { DB: db } as unknown as Env;
    const now = Date.now();
    const old = now - ABANDONED_RUN_MS - 60_000;
    for (const id of ["dead", "alive", "fresh"]) {
      await startRun(env, { id, tenantId: "owner", agentId: "developer", projectId: "uguroezdamar", kind: "task", startedAt: id === "fresh" ? now - 60_000 : old });
    }
    await db.prepare("INSERT INTO model_calls (tenant_id, run_id, provider, model, status, ts) VALUES ('owner', 'alive', 'p', 'm', 'ok', ?)").bind(now - 60_000).run();
    await db.prepare("INSERT INTO model_calls (tenant_id, run_id, provider, model, status, ts) VALUES ('owner', 'dead', 'p', 'm', 'ok', ?)").bind(old).run();

    expect(await closeAbandonedRuns(env, now)).toBe(1);
    const rows = await db.prepare("SELECT id, status, outcome, ended_at FROM runs ORDER BY id").all<{ id: string; status: string; outcome: string | null; ended_at: number | null }>();
    expect(rows.results.map((row) => [row.id, row.status])).toEqual([["alive", "running"], ["dead", "failed"], ["fresh", "running"]]);
    expect(rows.results.find((row) => row.id === "dead")).toMatchObject({ outcome: expect.stringContaining("seit über 24 Stunden"), ended_at: now });
    expect(await closeAbandonedRuns(env, now)).toBe(0);
  });
});
