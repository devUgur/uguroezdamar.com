import { mkdtempSync, rmSync, utimesSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { extractClaudeToken } from "../tooling/cli/src/coders/claude.ts";
import { agentOutdated } from "../tooling/cli/src/lib/agent-code.ts";
import { type DockerAnswer, dockerAnswer, DockerWatch } from "../tooling/cli/src/lib/docker.ts";

/**
 * Found on 01.12.2026: on a busy machine `docker info` took longer than the two seconds it was given, which counted as
 * "Docker läuft nicht". No answer in time is not an answer.
 */
describe("Docker as the node reports it", () => {
  const running: DockerAnswer = { state: "running", rootless: false };
  const unknown: DockerAnswer = { state: "unknown" };
  const looks = async (answers: DockerAnswer[]) => {
    const watch = new DockerWatch(async () => answers.shift()!);
    const seen: boolean[] = [];
    while (answers.length) seen.push((await watch.look()).available);
    return seen;
  };

  it("tells a slow Docker from a stopped one", () => {
    expect(dockerAnswer({ killed: true }, "")).toEqual(unknown);
    expect(dockerAnswer({ killed: false }, "")).toEqual({ state: "stopped" });
    expect(dockerAnswer(null, "null\n")).toEqual({ state: "stopped" });
    expect(dockerAnswer(null, '["name=seccomp,profile=builtin"]\n')).toEqual(running);
    expect(dockerAnswer(null, '["name=rootless"]')).toEqual({ state: "running", rootless: true });
  });

  it("keeps what is known while answers are missing, and gives up after three", async () => {
    expect(await looks([running, unknown, unknown, unknown, running])).toEqual([true, true, true, false, true]);
  });

  it("counts only unanswered questions in a row, and a clear no at once", async () => {
    expect(await looks([running, unknown, unknown, running, unknown, unknown, { state: "stopped" }])).toEqual([true, true, true, true, true, true, false]);
  });

  it("asks once for callers at the same time", async () => {
    let asked = 0;
    const watch = new DockerWatch(async () => { asked += 1; return running; });
    await Promise.all([watch.look(), watch.look()]);
    expect(asked).toBe(1);
    expect(watch.current.available).toBe(true);
  });
});

describe("an agent that runs older code than its checkout", () => {
  it("is recognised by the newest file of the CLI", () => {
    const folder = mkdtempSync(join(tmpdir(), "ugur-agent-"));
    try {
      writeFileSync(join(folder, "a.ts"), "");
      utimesSync(join(folder, "a.ts"), 2_000, 2_000);
      expect(agentOutdated(1_000_000, folder)).toBe(true);
      expect(agentOutdated(3_000_000, folder)).toBe(false);
      expect(agentOutdated(0, join(folder, "missing"))).toBe(false);
    } finally {
      rmSync(folder, { recursive: true, force: true });
    }
  });
});

describe("a copied Claude token", () => {
  const token = `sk-ant-oat01-${"aB3_".repeat(24)}`;

  it("survives a frame and spaces at the wrap", () => {
    expect(extractClaudeToken(`│ ${token.slice(0, 60)} │\n│ ${token.slice(60)} │`)).toBe(token);
    expect(extractClaudeToken(`${token.slice(0, 60)} ${token.slice(60)}`)).toBe(token);
  });

  it("is never completed or extended by the text around it", () => {
    expect(extractClaudeToken(`${token}\nFertig.`)).toBe(token);
    expect(extractClaudeToken(`${token.slice(0, 88)} Store this token securely you will not see it again`)).toBeNull();
  });
});
