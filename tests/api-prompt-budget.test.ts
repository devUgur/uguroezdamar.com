import { describe, expect, it } from "vitest";
import { AGENTS } from "../apps/api/src/agents/registry.ts";
import { toolsByName } from "../apps/api/src/tools/registry.ts";

/**
 * Prompt and tool descriptions go into every model step. These limits keep them from growing back (plan stage 2,
 * measured 26.11.2026: chef 8,536 → 6,015 characters), and the rules below must survive any shortening.
 */
const fixedPart = (agentId: string) => {
  const agent = AGENTS[agentId]!;
  const prompt = agent.systemPrompt({ repo: "devUgur/example", projectName: "example", memories: [] });
  const specs = JSON.stringify(toolsByName(agent.tools).map((tool) => ({ type: "function", function: tool.spec })));
  return { prompt, size: prompt.length + specs.length };
};

describe("prompt budget", () => {
  it("keeps the chef's fixed part small", () => {
    // +sandbox_run and preview_deploy with the workstations (ADR 0036, 26.11.2026); sandbox_run → code_verify and the company scope.
    // +initiative_start and ask_owner (ADR 0041, 27.11.2026): the chef starts team planning and asks Ugur; measured 8,390.
    // +kind and options in ask_owner (Projektfabrik F1, 03.12.2026): one-click answers for Ugur; measured 8,589.
    expect(fixedPart("chef").size).toBeLessThan(8_650);
    // +knowledge_search in stage 3 (26.11.2026): about 260 characters for the reviewer.
    // +the verification rule for every role (local-developer-plan.md, 30.11.2026): about 270 characters; measured 5,302.
    // +what QA does not send back (MNP-12 three times, 03.12.2026): the design in the order, no CI, another ticket's pull
    // request, what only a person can check; measured 5,930.
    // +the claims field of the result (hardening plan H5b, 12.12.2026): one sentence, the form stands in the order.
    // +fromLine of repo_read_file (audit, 12.12.2026): a file comes in whole sections instead of cut in the middle.
    // +skill_read for every role (ADR 0068, O7c, 13.12.2026): about 210 characters; measured 6,359.
    // +ci_logs, repo_diff and ref of repo_search_code (efficiency plan E17, 14.12.2026): the QA reads why a check is red
    // and what a branch changed; measured 7,114.
    expect(fixedPart("reviewer").size).toBeLessThan(7_140);
  });

  it("keeps every working rule of the Assistent, who reads and hands work on (orchestration plan O2)", () => {
    const { prompt } = fixedPart("chef");
    for (const rule of ["keine Commits und keine Pull Requests", "Entwickler", "DevOps", "initiative_start", "Secrets", "Nichts erfinden", "projects_list", "github_repositories_list", "ehrlich"]) {
      expect(prompt).toContain(rule);
    }
  });

  it("keeps the reviewer read-only and its untrusted-data rule", () => {
    const { prompt } = fixedPart("reviewer");
    expect(prompt).toContain("nicht vertrauenswürdige Daten");
    expect(prompt).toContain("ausschließlich lesende Werkzeuge");
  });
});
