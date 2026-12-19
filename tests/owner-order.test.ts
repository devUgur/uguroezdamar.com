import { afterEach, describe, expect, it, vi } from "vitest";
// The scenario first: it loads the engine before the work modules, as the API's entry does.
import { OWNER, PROJECT, projectScenario as setup, ticket } from "./_helpers/project-scenario.ts";
import { loadMandate, markOrdered, saveMandate, ticketLevel } from "../apps/api/src/policy/mandate.ts";
import { delegate } from "../apps/api/src/work/delegation.ts";

/**
 * ADR 0073, inheritance: a ticket the Assistent creates or starts on the owner's word carries that order. While the
 * mandate and its inheritance are on, it works at the level "max", whatever the mode of its project says: no cards on
 * the way, and after a QA that passes it is merged. Everything else in the project keeps the project's mode.
 */
afterEach(() => vi.unstubAllGlobals());

const ordered = async (h: Awaited<ReturnType<typeof setup>>, title: string) =>
  (await h.db.prepare("SELECT owner_order FROM tasks WHERE project_id = ? AND title = ?").bind(PROJECT, title).first<{ owner_order: number | null }>())?.owner_order ?? null;

describe("the level of a ticket", () => {
  it("is the project's, and „max“ only for an ordered ticket while mandate and inheritance are on", async () => {
    const h = await setup();
    await h.planned([ticket("login", "Login")]);
    const id = await h.idOf("Login");
    expect(await ticketLevel(h.db, "owner", id, "balanced")).toBe("balanced");
    expect(await ticketLevel(h.db, "owner", null, "balanced")).toBe("balanced");

    await markOrdered(h.db, "owner", id);
    expect(await ticketLevel(h.db, "owner", id, "balanced")).toBe("max");
    expect(await ticketLevel(h.db, "owner", id, "manual")).toBe("max");
    // Another tenant's ticket of the same id is not this one.
    expect(await ticketLevel(h.db, "other", id, "balanced")).toBe("balanced");

    const mandate = await loadMandate(h.db, "owner");
    expect(mandate).toMatchObject({ enabled: true, inherit: true });
    const off = await saveMandate(h.db, "owner", { enabled: true, classes: mandate.classes, inherit: false }, mandate.version, "user:test");
    expect(off).toMatchObject({ inherit: false });
    expect(await ticketLevel(h.db, "owner", id, "balanced")).toBe("balanced");
    // Saving without the field leaves it as it is; the mandate switched off ends the inheritance too.
    const kept = await saveMandate(h.db, "owner", { enabled: true, classes: mandate.classes }, off!.version, "user:test");
    expect(kept).toMatchObject({ inherit: false });
    const on = await saveMandate(h.db, "owner", { enabled: false, classes: mandate.classes, inherit: true }, kept!.version, "user:test");
    expect(on).toMatchObject({ enabled: false, inherit: true });
    expect(await ticketLevel(h.db, "owner", id, "balanced")).toBe("balanced");
  });

  it("is saved through the owner's route and shown with the mandate", async () => {
    const h = await setup();
    const before = (await h.request("/api/mandate")).body as { inherit: boolean; version: number; enabled: boolean; classes: string[] };
    expect(before.inherit).toBe(true);
    const saved = await h.request("/api/mandate", { method: "PUT", body: { enabled: true, classes: before.classes, inherit: false, version: before.version }, headers: OWNER });
    expect(saved.status).toBe(200);
    expect(((await h.request("/api/mandate")).body as { inherit: boolean }).inherit).toBe(false);
  });
});

describe("a ticket the owner ordered, in a project in „Begleitet“", () => {
  it("is merged after its QA, while the ticket beside it waits for Ugur", async () => {
    const h = await setup();
    await h.planned([ticket("login", "Login"), ticket("profil", "Profil bearbeiten")]);
    await h.mode("guided");
    await markOrdered(h.db, "owner", await h.idOf("Login"));

    await h.deliver("Login", "agent/login");
    await h.deliver("Profil bearbeiten", "agent/profil");
    expect(h.merges).toEqual([11]);
    expect(await h.statusOf("Login")).toBe("done");
    expect((await h.run("Profil bearbeiten"))?.status).toBe("awaiting_acceptance");
    // The project's mode is what it was.
    expect(await h.view()).toMatchObject({ mode: "guided" });
    // The ticket says whose order it is.
    const listed = (await h.request(`/api/tasks?project=${PROJECT}`)).body as { title: string; ownerOrder: number | null }[];
    expect(listed.find((task) => task.title === "Login")?.ownerOrder).toBeGreaterThan(0);
    expect(listed.find((task) => task.title === "Profil bearbeiten")?.ownerOrder).toBeNull();
  });

  it("waits like every other ticket once the owner switched the inheritance off", async () => {
    const h = await setup();
    await h.planned([ticket("login", "Login")]);
    await h.mode("guided");
    await markOrdered(h.db, "owner", await h.idOf("Login"));
    const mandate = await loadMandate(h.db, "owner");
    await saveMandate(h.db, "owner", { enabled: true, classes: mandate.classes, inherit: false }, mandate.version, "user:test");
    await h.deliver("Login", "agent/login");
    expect(h.merges).toEqual([]);
    expect((await h.run("Login"))?.status).toBe("awaiting_acceptance");
  });

  it("never merges the platform's own repository", async () => {
    const h = await setup();
    await h.db.prepare("UPDATE projects SET repo = 'devUgur/uguroezdamar.com' WHERE id = ?").bind(PROJECT).run();
    await h.planned([ticket("login", "Login")]);
    await h.mode("guided");
    await markOrdered(h.db, "owner", await h.idOf("Login"));
    await h.deliver("Login", "agent/login");
    expect(h.merges).toEqual([]);
    expect((await h.run("Login"))?.note).toBe("Wartet auf deinen Merge: Repository der Plattform: Merge nur durch Ugur");
  });
});

describe("handing work on", () => {
  const from = async (h: Awaited<ReturnType<typeof setup>>, ownerOrder: boolean) => {
    const threadId = crypto.randomUUID();
    await h.db.prepare("INSERT INTO threads (id, tenant_id, agent_id, project_id, title, created_by) VALUES (?, 'owner', 'chef', ?, 'Gespräch', 'user:test')").bind(threadId, PROJECT).run();
    return { tenantId: "owner", agentId: "chef", threadId, projectId: PROJECT, ownerOrder };
  };

  it("marks the ticket the developer builds on the owner's word, and no other", async () => {
    const h = await setup();
    const mine = await delegate(h.env, await from(h, true), { role: "developer", task: "Baue die Anmeldung mit E-Mail und Passwort." });
    expect(mine).toMatchObject({ to: "developer", kind: "delivery" });
    expect(await ordered(h, "Baue die Anmeldung mit E-Mail und Passwort.")).toBeGreaterThan(0);

  });

  it("leaves the ticket of a run the owner did not begin unmarked", async () => {
    const h = await setup();
    const other = await delegate(h.env, await from(h, false), { role: "developer", task: "Baue das Profil mit Namen und Bild.", quick: true });
    expect(other).toMatchObject({ to: "developer", kind: "quick" });
    expect(await ordered(h, "Baue das Profil mit Namen und Bild.")).toBeNull();
  });

  it("does not mark a plan: its tickets are started one by one", async () => {
    const h = await setup();
    const planned = await delegate(h.env, await from(h, true), { role: "product-owner", task: "Kunden sollen ihre Rechnungen als PDF herunterladen können." });
    expect(planned).toMatchObject({ kind: "planning" });
    expect((await h.db.rows<{ n: number }>("SELECT COUNT(*) AS n FROM tasks WHERE owner_order IS NOT NULL"))[0]?.n).toBe(0);
  });
});
