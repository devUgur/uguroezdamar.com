import { generateKeyPairSync, randomUUID } from "node:crypto";
import { describe, expect, it } from "vitest";
import { apiHarness } from "./_helpers/api-env.ts";

/**
 * ADR 0042, gate 2: a local node joins with a single-use code from the owner and its own Ed25519 key. Only the
 * public key reaches the server; a code works once, for ten minutes, and the owner can revoke the node.
 */
const owner = { "x-portal-scopes": "organization:write" };

function deviceKey(): string {
  return generateKeyPairSync("ed25519").publicKey.export({ type: "spki", format: "der" }).toString("base64url");
}

async function pairingCode(h: ReturnType<typeof apiHarness>, body: Record<string, unknown> = { name: "Arbeitsrechner" }) {
  const created = await h.request("/api/nodes/enrollments", { method: "POST", headers: owner, body });
  return created as { status: number; body: { code: string; expiresAt: number } };
}

function enroll(h: ReturnType<typeof apiHarness>, body: Record<string, unknown>, ip = "203.0.113.7") {
  return h.request("/api/nodes/enroll", { method: "POST", auth: false, headers: { "cf-connecting-ip": ip }, body });
}

describe("pairing a local node", () => {
  it("registers a node for all projects with a code that works once", async () => {
    const h = apiHarness();
    const created = await pairingCode(h);
    expect(created.status).toBe(201);
    expect(created.body.code).toMatch(/^[A-Za-z0-9_-]{43}$/);
    // Only the hash of the code is stored.
    expect(JSON.stringify(await h.db.prepare("SELECT * FROM node_enrollments").all())).not.toContain(created.body.code);

    const nodeId = randomUUID();
    const first = await enroll(h, { code: created.body.code, nodeId, publicKey: deviceKey() });
    expect(first.status).toBe(201);
    expect(await enroll(h, { code: created.body.code, nodeId: randomUUID(), publicKey: deviceKey() })).toMatchObject({ status: 400 });

    const listed = (await h.request("/api/nodes", { headers: owner })).body as { nodes: { id: string; projectId: string | null; status: string }[] };
    expect(listed.nodes).toEqual([expect.objectContaining({ id: nodeId, projectId: null, status: "paired" })]);
  });

  it("refuses keys that are not Ed25519, unknown projects and anyone but the owner", async () => {
    const h = apiHarness();
    const { body } = await pairingCode(h);
    const rsa = generateKeyPairSync("rsa", { modulusLength: 2048 }).publicKey.export({ type: "spki", format: "der" }).toString("base64url").slice(0, 256);
    expect((await enroll(h, { code: body.code, nodeId: randomUUID(), publicKey: rsa })).status).toBe(400);
    // The code survives a refused key.
    expect((await enroll(h, { code: body.code, nodeId: randomUUID(), publicKey: deviceKey() })).status).toBe(201);

    expect((await pairingCode(h, { name: "x", projectId: "gibt-es-nicht" })).status).toBe(404);
    expect((await h.request("/api/nodes/enrollments", { method: "POST", body: { name: "x" } })).status).toBe(403);
    expect((await h.request("/api/nodes")).status).toBe(403);
  });

  it("does not take an expired code and slows down guessing", async () => {
    const h = apiHarness();
    const { body } = await pairingCode(h);
    await h.db.prepare("UPDATE node_enrollments SET expires_at = unixepoch() - 1").run();
    expect((await enroll(h, { code: body.code, nodeId: randomUUID(), publicKey: deviceKey() })).status).toBe(400);

    const guesses = [];
    for (let attempt = 0; attempt < 11; attempt += 1) guesses.push((await enroll(h, { code: "A".repeat(43), nodeId: randomUUID(), publicKey: deviceKey() }, "198.51.100.9")).status);
    expect(guesses.slice(0, 10).every((status) => status === 400)).toBe(true);
    expect(guesses[10]).toBe(429);
    // The address itself is never stored.
    expect(JSON.stringify(await h.db.prepare("SELECT * FROM node_enrollment_attempts").all())).not.toContain("198.51.100.9");
  });

  it("lets the owner revoke a node", async () => {
    const h = apiHarness();
    const { body } = await pairingCode(h);
    const nodeId = randomUUID();
    await enroll(h, { code: body.code, nodeId, publicKey: deviceKey() });
    expect((await h.request(`/api/nodes/${nodeId}`, { method: "DELETE", headers: owner })).status).toBe(200);
    expect(await h.db.prepare("SELECT status FROM execution_nodes WHERE id = ?").bind(nodeId).first()).toMatchObject({ status: "revoked" });
    expect((await h.request(`/api/nodes/${nodeId}`, { method: "DELETE", headers: owner })).status).toBe(404);
  });
});
