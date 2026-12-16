import { authorityTools } from "./authority.ts";
import { githubTools } from "./github.ts";
import { knowledgeTools } from "./knowledge.ts";
import { sandboxTools } from "./sandbox.ts";
import { skillTools } from "./skills.ts";
import { submitTools } from "./submit.ts";
import { teamTools } from "./team.ts";
import { verifyTools } from "./verify.ts";
import { workTools } from "./work.ts";
import { workspaceTools } from "./workspace.ts";
import type { Tool } from "./port.ts";

const ALL: Tool[] = [...githubTools, ...workspaceTools, ...knowledgeTools, ...skillTools, ...sandboxTools, ...verifyTools, ...workTools, ...teamTools, ...authorityTools, ...submitTools];
const BY_NAME = new Map(ALL.map((tool) => [tool.spec.name, tool]));

export function toolsByName(names: readonly string[]): Tool[] {
  return names.map((name) => BY_NAME.get(name)).filter((tool): tool is Tool => Boolean(tool));
}

/** Every tool of the platform, for checks of the contract and the catalog. */
export function allTools(): readonly Tool[] {
  return ALL;
}

export function toolByName(name: string): Tool | undefined {
  return BY_NAME.get(name);
}
