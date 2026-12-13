import { describe, expect, it } from "vitest";
import { AGENTS } from "../apps/api/src/agents/registry.ts";
import { modelName, roleName, stateWord } from "../apps/office/src/lib/words";

describe("technical values in the owner's words", () => {
  it("names every built-in role as its definition does", () => {
    for (const [id, agent] of Object.entries(AGENTS)) expect(roleName(id)).toBe(agent.name);
    expect(roleName("neue-rolle")).toBe("neue-rolle");
  });

  it("puts states into words and keeps an unknown one", () => {
    expect(stateWord("waiting_approval")).toBe("wartet auf Freigabe");
    expect(stateWord("in_progress")).toBe("In Arbeit");
    expect(stateWord("etwas_neues")).toBe("etwas_neues");
  });

  it("shortens a model to its own name", () => {
    expect(modelName("nvidia/moonshotai/kimi-k3.1-pro")).toBe("kimi-k3.1-pro");
    expect(modelName("deepseek-flash")).toBe("deepseek-flash");
  });
});
