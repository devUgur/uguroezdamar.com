import { defineTool, text, z } from "../core/tool.ts";
import { readSkill } from "../skills/runtime.ts";
import type { Tool } from "./port.ts";

/**
 * A skill's text on demand (ADR 0068, O7c; efficiency plan E14): the prompt carries one line per skill, this tool the
 * rest. It reads only what reaches the agent in the project of the run. An installed skill was checked and approved
 * by the owner and is frozen to a commit (skills/checks.ts), so its text counts as the platform's own, not as
 * foreign content.
 */
const skillRead = defineTool({
  name: "skill_read",
  description: "Liest einen Skill aus der Liste im Auftrag. file: eine Beilage aus files.",
  input: z.object({ name: text(), file: z.string().optional() }),
  previewChars: 400,
  async run(args, context) {
    return readSkill(context.env, context.tenantId, { agentId: context.agentId, projectId: context.projectId, taskId: context.taskId }, args.name, args.file);
  },
});

export const skillTools: Tool[] = [skillRead];
