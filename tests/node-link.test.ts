import { generateKeyPairSync, randomUUID } from "node:crypto";
import { describe, expect, it, vi } from "vitest";
import { newUserCode, USER_CODE } from "../apps/api/src/nodes/link.ts";
import { apiHarness } from "./_helpers/api-env.ts";

/**
 * Connecting a machine by approval in the browser (ADR 0042, addendum of 30.11.2026): the machine asks with its key,
 * the owner approves the short code he sees on both sides, the machine collects the answer once. Nothing is copied
 * by hand, and an approval is for exactly the key the request was made with.
 */
const owner = { "x-portal-scopes": "organization:write" };

function machine() {
  const { publicKey } = generateKeyPairSync("ed25519");
  return { nodeId: randomUUID(), publicKey: publicKey.export({ type: "spki", format: "der" }).toString("base64url"), name: "Laptop", platform: "win32" };
}

type Harness = ReturnType<typeof apiHarness>;
const start = (h: Harness, body: unknown) => h.request("/api/nodes/link", { method: "POST", auth: false, body });
const poll = (h: Harness, deviceCode: string) => h.request("/api/nodes/link/poll", { method: "POST", auth: false, body: { deviceCode } });

async function asked(h: Harness, device = machine()) {
  const response = await start(h, device);
  expect(response.status).toBe(201);
  return { device, ...(response.body as { deviceCode: string; userCode: string; expiresIn: number; interval: number }) };
}

describe("a machine asks to be connected", () => {
  it("gets a secret for itself and a short code for the owner, and keeps waiting until he decides", async () => {
    const h = apiHarness({});
    const link = await asked(h);
    expect(link.userCode).toMatch(USER_CODE);
    expect(link.deviceCode).toMatch(/^[A-Za-z0-9_-]{40,48}$/);
    expect(link).toMatchObject({ expiresIn: 600, interval: 3 });
    expect((await poll(h, link.deviceCode)).body).toEqual({ status: "pending" });
    // The secret is stored as a hash only.
    const stored = JSON.stringify(await h.db.prepare("SELECT * FROM node_link_requests").first());
    expect(stored).not.toContain(link.deviceCode);
  });

  it("refuses a request without a real key, a name or a node id", async () => {
    const h = apiHarness({});
    const good = machine();
    expect((await start(h, { ...good, publicKey: "A".repeat(60) })).status).toBe(400);
    expect((await start(h, { ...good, name: "" })).status).toBe(400);
    expect((await start(h, { ...good, nodeId: "not-a-uuid" })).status).toBe(400);
    expect((await poll(h, "x")).status).toBe(400);
  });

  it("tells a machine which of its identities still count, and nothing about ids it does not hold", async () => {
    const h = apiHarness({});
    const state = (nodeIds: unknown) => h.request("/api/nodes/state", { method: "POST", auth: false, body: { nodeIds } });
    const { device, userCode, deviceCode } = await asked(h);
    // Not approved yet: there is no such machine.
    expect((await state([device.nodeId])).body).toEqual({ states: { [device.nodeId]: "removed" } });
    expect((await h.request(`/api/nodes/links/${userCode}/approve`, { method: "POST", headers: owner, body: { name: "Laptop" } })).status).toBe(200);
    expect((await poll(h, deviceCode)).body).toMatchObject({ status: "approved" });
    const stranger = randomUUID();
    expect((await state([device.nodeId, stranger])).body).toEqual({ states: { [device.nodeId]: "active", [stranger]: "removed" } });
    // The owner removes the workplace in the Office: the machine learns it the next time it asks.
    expect((await h.request(`/api/nodes/${device.nodeId}`, { method: "DELETE", headers: owner })).status).toBe(200);
    expect((await state([device.nodeId])).body).toEqual({ states: { [device.nodeId]: "removed" } });
    // Only ids, and only a few: anything else is not a question this route answers.
    expect((await state(["not-a-uuid"])).status).toBe(400);
    expect((await state([])).status).toBe(400);
    expect((await state("x")).status).toBe(400);
  });

  it("is slowed down after ten requests a minute from one address", async () => {
    const h = apiHarness({});
    // The window is the clock minute: a fixed time in its middle, or the eleven requests may fall into two minutes.
    vi.useFakeTimers({ toFake: ["Date"], now: new Date("2026-12-02T10:00:20Z") });
    try {
      for (let index = 0; index < 10; index += 1) expect((await start(h, machine())).status).toBe(201);
      expect((await start(h, machine())).status).toBe(429);
    } finally {
      vi.useRealTimers();
    }
  });
});

describe("the owner decides in the browser", () => {
  it("sees the machine's claim and, after approving, the machine exists with the key it asked with", async () => {
    const h = apiHarness({});
    const link = await asked(h);
    expect((await h.request(`/api/nodes/links/${link.userCode}`)).status).toBe(403);
    expect((await h.request(`/api/nodes/links/${link.userCode}`, { headers: owner })).body).toMatchObject({ userCode: link.userCode, name: "Laptop", platform: "win32", status: "pending" });

    const approved = await h.request(`/api/nodes/links/${link.userCode}/approve`, { method: "POST", headers: owner, body: { name: "Wohnzimmer-Laptop", projectId: "uguroezdamar" } });
    expect(approved.body).toMatchObject({ status: "approved", name: "Wohnzimmer-Laptop", nodeId: link.device.nodeId });
    expect(await h.db.prepare("SELECT tenant_id, name, project_id, public_key, status FROM execution_nodes WHERE id = ?").bind(link.device.nodeId).first()).toEqual({
      tenant_id: "owner",
      name: "Wohnzimmer-Laptop",
      project_id: "uguroezdamar",
      public_key: link.device.publicKey,
      status: "paired",
    });
    expect((await h.db.prepare("SELECT COUNT(*) AS n FROM events WHERE type = 'node_registered'").first<{ n: number }>())?.n).toBe(1);

    // The machine collects the answer once; the same secret is worth nothing afterwards.
    expect((await poll(h, link.deviceCode)).body).toEqual({ status: "approved", nodeId: link.device.nodeId, name: "Wohnzimmer-Laptop" });
    expect((await poll(h, link.deviceCode)).body).toEqual({ status: "expired" });
    // A second click on approve changes nothing.
    expect((await h.request(`/api/nodes/links/${link.userCode}/approve`, { method: "POST", headers: owner, body: {} })).status).toBe(409);
    expect((await h.db.prepare("SELECT COUNT(*) AS n FROM execution_nodes").first<{ n: number }>())?.n).toBe(1);
  });

  it("can say no, and then no machine is created", async () => {
    const h = apiHarness({});
    const link = await asked(h);
    expect((await h.request(`/api/nodes/links/${link.userCode}/deny`, { method: "POST", headers: owner })).body).toMatchObject({ status: "denied" });
    expect((await poll(h, link.deviceCode)).body).toEqual({ status: "denied" });
    expect((await h.db.prepare("SELECT COUNT(*) AS n FROM execution_nodes").first<{ n: number }>())?.n).toBe(0);
    expect((await h.request(`/api/nodes/links/${link.userCode}/approve`, { method: "POST", headers: owner, body: {} })).status).toBe(409);
  });

  it("cannot approve a request that ran out, an unknown code or an unknown project", async () => {
    const h = apiHarness({});
    const link = await asked(h);
    expect((await h.request(`/api/nodes/links/${link.userCode}/approve`, { method: "POST", headers: owner, body: { projectId: "gibt-es-nicht" } })).status).toBe(400);
    await h.db.prepare("UPDATE node_link_requests SET expires_at = unixepoch() - 1").run();
    expect((await h.request(`/api/nodes/links/${link.userCode}`, { headers: owner })).body).toMatchObject({ status: "expired" });
    expect((await h.request(`/api/nodes/links/${link.userCode}/approve`, { method: "POST", headers: owner, body: {} })).status).toBe(409);
    expect((await poll(h, link.deviceCode)).body).toEqual({ status: "expired" });
    expect((await h.request("/api/nodes/links/BBBB-BBBB", { headers: owner })).status).toBe(404);
    expect((await h.db.prepare("SELECT COUNT(*) AS n FROM execution_nodes").first<{ n: number }>())?.n).toBe(0);
  });
});

describe("the short code", () => {
  it("has eight characters that cannot be mistaken for each other", () => {
    for (let index = 0; index < 50; index += 1) expect(newUserCode()).toMatch(USER_CODE);
    expect(newUserCode(() => new Uint8Array(8))).toBe("BBBB-BBBB");
    // No vowels, no 0, 1, O or I: nothing that reads like another character or spells a word.
    for (const confusing of ["AAAA-AAAA", "B0B0-B0B0", "B1B1-B1B1", "BOBO-BOBO"]) expect(confusing).not.toMatch(USER_CODE);
  });
});
