import { describe, expect, it } from "vitest";
import { usd } from "../apps/office/src/lib/format";
import { orderLine, pullState } from "../apps/office/src/features/agents/ui/chat/orderWords";

describe("the line under an order", () => {
  it("counts in the singular and the plural and leaves out what is zero", () => {
    expect(orderLine({ id: 1, runs: 3, tasks: 2, pullRequests: 1, costUsd: 0.5 })).toBe(`2 Tickets · 1 Pull Request · 3 Läufe · ${usd(0.5)}`);
    expect(orderLine({ id: 1, runs: 1, tasks: 1, pullRequests: 0, costUsd: 0 })).toBe("1 Ticket · 1 Lauf");
  });

  it("names the state of a pull request, and says when it is not known yet", () => {
    expect(pullState("merged")).toBe("gemergt");
    expect(pullState(null)).toBe("Stand unbekannt");
  });
});
