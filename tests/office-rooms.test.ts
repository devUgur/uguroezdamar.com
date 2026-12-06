import { describe, expect, it } from "vitest";
import { ROOM_DUTIES, ROOM_KINDS, roomOfRole } from "../apps/office/src/features/agents/world/rooms";

describe("rooms of roles", () => {
  it("seats the chef in the command room, also with the role it has had since migration 0007", () => {
    expect(roomOfRole("chief")).toBe("command");
    expect(roomOfRole("ceo")).toBe("command");
  });

  it("puts each role of a workflow in its own room and everybody else on the dev floor", () => {
    expect(roomOfRole("product-analyst")).toBe("planning");
    expect(roomOfRole("coding-agent")).toBe("dev");
    expect(roomOfRole("qa-reviewer")).toBe("qa");
    expect(roomOfRole("devops-release")).toBe("server");
    expect(roomOfRole("unknown")).toBe("dev");
  });

  it("names what every room is responsible for", () => {
    for (const kind of ROOM_KINDS) expect(ROOM_DUTIES[kind].length).toBeGreaterThan(0);
  });
});
