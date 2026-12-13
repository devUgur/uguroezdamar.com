import { describe, expect, it } from "vitest";
import { timeLeft } from "../apps/office/src/features/agents/ui/chat/ApprovalCard";

describe("time left on an approval", () => {
  it("counts in minutes, hours and days, and says when it is over", () => {
    const now = 1_000_000;
    expect(timeLeft(now + 12 * 60 + 30, now)).toBe("noch 12 Min.");
    expect(timeLeft(now + 3 * 3600 + 59 * 60, now)).toBe("noch 3 Std.");
    expect(timeLeft(now + 3 * 86400, now)).toBe("noch 3 Tage");
    expect(timeLeft(now + 20, now)).toBe("abgelaufen");
    expect(timeLeft(now - 500, now)).toBe("abgelaufen");
  });
});
