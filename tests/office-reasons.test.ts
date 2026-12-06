import { describe, expect, it } from "vitest";
import type { OfficeWaits, WaitReason } from "../apps/office/src/lib/wait";
import type { Seat } from "../apps/office/src/features/agents/types";
import { reasonsOf } from "../apps/office/src/features/agents/ui/office/reasons";

/**
 * Structure plan S2 (masterplan R3): a free figure says why it has no work. The API decides the reason (GET /api/seats);
 * the Office only picks whose reason a person shows: the project's inside of a project, the seat's for its developer,
 * the firm's for everybody else.
 */
const reason = (code: string, text: string, projectId?: string): WaitReason => ({ code, label: code, text, ...(projectId ? { projectId } : {}) });
const seat = (id: string, state: "ready" | "working" | "blocked" | "offline", idle: WaitReason | null = null): Seat =>
  ({ id, kind: id === "cloud" ? "cloud" : "node", name: id, status: state === "offline" ? "offline" : "online", readiness: { state, blockers: [] }, occupant: { id: `developer@${id}`, role: "developer", name: id }, device: null, capabilities: null, projectId: null, lastSeenAt: null, jobs: [], recent: [], idle }) as Seat;

const firm = reason("owner", "„Shop“: Wartet auf deinen Merge.", "shop");
const waits: OfficeWaits = { idle: firm, projects: [{ id: "shop", waiting: reason("owner", "Wartet auf deinen Merge.", "shop") }, { id: "blog", waiting: null }] };
const people = [{ id: "product-owner" }, { id: "developer@cloud" }, { id: "developer@node:a" }, { id: "developer@node:b" }];
const seats = [seat("cloud", "ready", reason("owner", "cloud")), seat("node:a", "ready", reason("autopilot_off", "nur Blog")), seat("node:b", "blocked")];

describe("whose reason a person of the office shows", () => {
  it("is the firm's for the team and the seat's own for its developer; a seat that cannot take work has none", () => {
    const reasons = reasonsOf(people, seats, waits, null);
    expect(reasons["product-owner"]).toBe(firm);
    expect(reasons["developer@cloud"]?.text).toBe("cloud");
    expect(reasons["developer@node:a"]?.code).toBe("autopilot_off");
    expect(reasons["developer@node:b"]).toBeUndefined();
  });

  it("is the project's inside of a project, also when somebody else works there", () => {
    const shop = reasonsOf(people, seats, waits, "shop");
    expect(shop["product-owner"]?.text).toBe("Wartet auf deinen Merge.");
    expect(shop["developer@cloud"]?.text).toBe("Wartet auf deinen Merge.");
    const blog = reasonsOf(people, seats, waits, "blog");
    expect(blog["product-owner"]).toMatchObject({ code: "dependency", text: expect.stringContaining("arbeitet gerade jemand anderes") });
    // A project the API did not name falls back to the firm.
    expect(reasonsOf(people, seats, waits, "neu")["product-owner"]).toBe(firm);
  });

  it("says nothing with an API from before S2", () => {
    expect(reasonsOf(people, seats, null, null)).toEqual({});
  });
});
