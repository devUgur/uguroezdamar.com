import { describe, expect, it } from "vitest";
import { MEMORY_VERSIONS, memoryVersions, readWorkingMemory, writeWorkingMemory } from "../apps/api/src/knowledge/store.ts";
import { apiHarness } from "./_helpers/api-env.ts";

/**
 * Audit of 02.12.2026, step 4: what an agent remembers can be read, corrected and taken back. Every change of a
 * memory is a version with its author; the owner's correction never overwrites a version he has not seen.
 */
const owner = { "x-portal-scopes": "organization:write" };
const path = "/api/agents/developer/memory/uguroezdamar";
type Memory = { limit: number; current: { content: string; version: number } | null; versions: { version: number; content: string; writtenBy: string }[] };

describe("the memory of an employee", () => {
  it("keeps every version with who wrote it, and the same text again is no new version", async () => {
    const h = apiHarness({});
    await writeWorkingMemory(h.env, "owner", "developer", "uguroezdamar", "Tests: pnpm check.");
    await writeWorkingMemory(h.env, "owner", "developer", "uguroezdamar", "Tests: pnpm check.");
    await writeWorkingMemory(h.env, "owner", "developer", "uguroezdamar", "Tests: pnpm check. Migrationen zuerst.");
    const memory = (await h.request(path)).body as Memory;
    expect(memory.current).toMatchObject({ content: "Tests: pnpm check. Migrationen zuerst.", version: 2 });
    expect(memory.versions.map((entry) => [entry.version, entry.writtenBy])).toEqual([[2, "developer"], [1, "developer"]]);
    expect(memory.limit).toBe(4_000);
  });

  it("is corrected by the owner as a new version, never over a version he has not read", async () => {
    const h = apiHarness({});
    await writeWorkingMemory(h.env, "owner", "developer", "uguroezdamar", "Deploy geht direkt auf main.");
    // Not the owner: reading is fine, writing is not.
    expect((await h.request(path, { method: "PUT", body: { content: "x", version: 1 } })).status).toBe(403);
    // The agent wrote meanwhile: the owner's text was made for version 1.
    await writeWorkingMemory(h.env, "owner", "developer", "uguroezdamar", "Deploy geht direkt auf main. Tests zuerst.");
    const stale = await h.request(path, { method: "PUT", headers: owner, body: { content: "Nie direkt auf main.", version: 1 } });
    expect(stale.status).toBe(409);
    expect((stale.body as { current: { version: number } }).current.version).toBe(2);

    const saved = await h.request(path, { method: "PUT", headers: owner, body: { content: "Nie direkt auf main: nur per Pull Request.", version: 2 } });
    expect(saved.status).toBe(200);
    const memory = (await h.request(path)).body as Memory;
    expect(memory.current).toMatchObject({ content: "Nie direkt auf main: nur per Pull Request.", version: 3 });
    expect(memory.versions[0]!.writtenBy).not.toBe("developer");
    // What the agent reads in its next run is the corrected text.
    expect((await readWorkingMemory(h.env, "owner", "developer", "uguroezdamar"))?.content).toContain("nur per Pull Request");
    expect(await h.db.prepare("SELECT COUNT(*) AS n FROM events WHERE type = 'memory_corrected'").first()).toMatchObject({ n: 1 });

    expect((await h.request(path, { method: "PUT", headers: owner, body: { content: "x".repeat(4_001), version: 3 } })).status).toBe(400);
    expect((await h.request("/api/agents/gibt-es-nicht/memory/uguroezdamar")).status).toBe(404);
    expect((await h.request("/api/agents/developer/memory/kein-projekt")).status).toBe(404);
  });

  it("makes a memory from before versions were kept its first version, and keeps only the newest ones", async () => {
    const h = apiHarness({});
    await h.db.prepare("INSERT INTO working_memory (tenant_id, agent_id, project_id, content, version) VALUES ('owner', 'chef', 'uguroezdamar', 'Alter Stand.', 7)").run();
    await writeWorkingMemory(h.env, "owner", "chef", "uguroezdamar", "Neuer Stand.");
    expect((await memoryVersions(h.env, "owner", "chef", "uguroezdamar")).map((entry) => [entry.version, entry.content])).toEqual([[8, "Neuer Stand."], [7, "Alter Stand."]]);
    for (let round = 0; round < MEMORY_VERSIONS + 5; round += 1) await writeWorkingMemory(h.env, "owner", "chef", "uguroezdamar", `Stand ${round}`);
    const versions = await memoryVersions(h.env, "owner", "chef", "uguroezdamar");
    expect(versions).toHaveLength(MEMORY_VERSIONS);
    expect(versions[0]!.content).toBe(`Stand ${MEMORY_VERSIONS + 4}`);
  });
});

describe("the notes of a project", () => {
  it("are added and removed by the owner and listed newest first", async () => {
    const h = apiHarness({});
    const notes = "/api/projects/uguroezdamar/notes";
    expect((await h.request(notes)).body).toEqual([]);
    expect((await h.request(notes, { method: "POST", body: { content: "x" } })).status).toBe(403);
    expect((await h.request(notes, { method: "POST", headers: owner, body: { content: "  " } })).status).toBe(400);
    expect((await h.request(notes, { method: "POST", headers: owner, body: { content: "x".repeat(1_001) } })).status).toBe(400);
    const { id } = (await h.request(notes, { method: "POST", headers: owner, body: { content: "Tests laufen mit pnpm check." } })).body as { id: string };
    expect((await h.request(notes)).body).toMatchObject([{ id, agentId: null, content: "Tests laufen mit pnpm check." }]);
    expect((await h.request(`${notes}/${id}`, { method: "DELETE" })).status).toBe(403);
    expect((await h.request(`${notes}/${id}`, { method: "DELETE", headers: owner })).status).toBe(200);
    expect((await h.request(`${notes}/${id}`, { method: "DELETE", headers: owner })).status).toBe(404);
    expect((await h.request(notes)).body).toEqual([]);
    expect((await h.request("/api/projects/kein-projekt/notes")).status).toBe(404);
  });
});
