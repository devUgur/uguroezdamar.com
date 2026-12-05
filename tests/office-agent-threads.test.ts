import { describe, expect, it } from "vitest";
import { agentThreads, groupThreads, shownThread, whenText } from "../apps/office/src/features/agents/ui/inspector/agentThreads.ts";
import { threadKind } from "../apps/office/src/features/agents/ui/chat/threadKind.ts";
import type { Thread } from "../apps/office/src/features/agents/types.ts";

function thread(id: string, patch: Partial<Thread> = {}): Thread {
  return { id, agentId: "scrum", projectId: "site", taskId: null, seatId: null, title: id, model: null, createdBy: "owner", createdAt: 0, updatedAt: 0, lastEvent: null, ...patch };
}

const threads = [
  thread("talk-old", { updatedAt: 100 }),
  thread("ticket", { taskId: "t1", updatedAt: 300 }),
  thread("handed", { createdBy: "agent:chef", updatedAt: 200 }),
  thread("company", { projectId: null, updatedAt: 250 }),
  thread("other-agent", { agentId: "chef", updatedAt: 900 }),
  thread("other-project", { projectId: "api", updatedAt: 50 }),
];

describe("the conversations of an agent in the inspector", () => {
  it("are all of its own in a project, whatever began them, newest first", () => {
    expect(agentThreads(threads, { agentId: "scrum", scope: "site", seatId: null }).map((entry) => entry.id)).toEqual(["ticket", "handed", "talk-old"]);
  });

  it("are those of every project on the company level, grouped by project in the order they last moved", () => {
    const all = agentThreads(threads, { agentId: "scrum", scope: null, seatId: null });
    expect(all.map((entry) => entry.id)).toEqual(["ticket", "company", "handed", "talk-old", "other-project"]);
    expect(groupThreads(all).map((group) => [group.projectId, group.threads.map((entry) => entry.id)])).toEqual([
      ["site", ["ticket", "handed", "talk-old"]],
      [null, ["company"]],
      ["api", ["other-project"]],
    ]);
  });

  it("at a machine are what was said with its developer; tickets belong to no machine", () => {
    const developer = [thread("seat", { agentId: "developer", seatId: "node:a" }), thread("cloud", { agentId: "developer" }), thread("work", { agentId: "developer", taskId: "t2" })];
    expect(agentThreads(developer, { agentId: "developer", scope: "site", seatId: "node:a" }).map((entry) => entry.id)).toEqual(["seat"]);
    expect(agentThreads(developer, { agentId: "developer", scope: "site", seatId: null }).map((entry) => entry.id).sort()).toEqual(["cloud", "work"]);
  });

  it("show the one picked while it is open, otherwise the newest", () => {
    const list = agentThreads(threads, { agentId: "scrum", scope: "site", seatId: null });
    expect(shownThread(list, "handed")?.id).toBe("handed");
    expect(shownThread(list, "archived")?.id).toBe("ticket");
    expect(shownThread(list, null)?.id).toBe("ticket");
    expect(shownThread([], null)).toBeNull();
  });

  it("say how they came about", () => {
    expect(threadKind(thread("a"))).toBe("talk");
    expect(threadKind(thread("b", { createdBy: "agent:chef" }))).toBe("handed");
    expect(threadKind(thread("c", { taskId: "t", createdBy: "agent:chef" }))).toBe("ticket");
  });

  it("say when they last moved, as short as possible", () => {
    const now = Date.UTC(2026, 11, 3, 15, 0);
    const at = (ms: number) => Math.round(ms / 1000);
    expect(whenText(at(now - 20_000), now)).toBe("gerade eben");
    expect(whenText(at(now - 5 * 60_000), now)).toBe("vor 5 Min.");
    expect(whenText(at(Date.UTC(2026, 11, 3, 9, 30)), now)).toBe("10:30");
    expect(whenText(at(Date.UTC(2026, 10, 28, 9, 30)), now)).toBe("28.11.");
  });
});
