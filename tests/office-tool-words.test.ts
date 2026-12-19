import { describe, expect, it } from "vitest";
import { toolWords } from "../apps/office/src/features/agents/ui/transcript/toolWords";

describe("tool calls in the owner's words", () => {
  it("names what the tool does and what it is about, not its name and JSON", () => {
    expect(toolWords("repo_read_file", '{"repo":"devUgur/x","path":"apps/api/src/index.ts","offset":0}')).toEqual({ label: "liest Datei", detail: "apps/api/src/index.ts" });
    expect(toolWords("repo_read_pull_request", '{"number":42}')).toEqual({ label: "liest Pull Request", detail: "#42" });
  });

  it("says how many files a commit writes and names the first", () => {
    const args = JSON.stringify({ message: "", files: [{ path: "a.ts", content: "x" }, { path: "b.ts", content: "y" }, { path: "c.ts", content: "z" }] });
    expect(toolWords("repo_commit_files", args).detail).toBe("a.ts und 2 weitere");
  });

  it("shows arguments that were cut off as they are, and keeps an unknown tool by its name", () => {
    expect(toolWords("repo_search_code", '{"query":"runAgentLo').detail).toBe('{"query":"runAgentLo');
    expect(toolWords("neues_werkzeug", '{"a":1}')).toEqual({ label: "neues_werkzeug", detail: '{"a":1}' });
    expect(toolWords("situation")).toEqual({ label: "verschafft sich Überblick", detail: "" });
  });
});
