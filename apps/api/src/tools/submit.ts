import { z } from "zod";
import { defineTool } from "../core/tool.ts";
import { planOf } from "../work/plan.ts";
import { patchProblems } from "../work/plan-patch.ts";
import { FLOW_DEFINITIONS } from "../workflow/flows.ts";
import { REPORT_SUBMIT, reportText, TICKET } from "../workflow/report-form.ts";
import { PATCH_OP, PATCH_SUBMIT, patchText } from "../workflow/review.ts";
import { ToolInputError, type Tool, type ToolContext } from "./port.ts";

/**
 * Results handed in as tools (audit 16.12.2026, C1). A report or a review used to be a JSON block at the end of free
 * text, read with a regular expression: a model that wrote it a little differently failed the whole step, and the next
 * pass started from scratch. As a tool, the arguments are checked against the same schema, repaired where the router
 * repairs any tool call (models/tool-arguments.ts), and a mistake goes back to the model at once with its reason.
 * Neither tool changes anything: the step's result is filed afterwards, by the platform, as before.
 */

/** Prose that is too long is cut, not refused: one long reason must not void the result (review.ts, prose). */
const prose = (max: number) => z.string().trim().min(1).transform((text) => (text.length > max ? `${text.slice(0, max - 1).trimEnd()}…` : text));

async function handIn(context: ToolContext, text: string): Promise<void> {
  if (!context.submitResult) throw new ToolInputError("Dieses Werkzeug gibt es nur im Schritt eines Ablaufs.");
  await context.submitResult(text);
}

/** How many tickets the report of this run's flow may file: the flow of the step this conversation is. */
async function maxTickets(context: ToolContext): Promise<number> {
  if (!context.threadId) return 0;
  const run = await context.env.DB.prepare("SELECT r.kind FROM workflow_steps s JOIN workflow_runs r ON r.id = s.run_id AND r.tenant_id = s.tenant_id WHERE s.tenant_id = ? AND s.thread_id = ?")
    .bind(context.tenantId, context.threadId).first<{ kind: string }>();
  return (run && FLOW_DEFINITIONS[run.kind]?.report?.maxTickets) ?? 0;
}

const reportSubmit = defineTool({
  name: REPORT_SUBMIT,
  description: "Gibt den Bericht dieses Schritts ab: report ist der Bericht in Markdown, tickets die Arbeit, die daraus folgt (leer, wenn nichts zu tun ist). Die Plattform legt die Tickets an. Erneut aufgerufen, ersetzt es die vorige Abgabe.",
  input: z.object({
    report: prose(6_000),
    tickets: z.array(TICKET).max(10),
  }),
  async run(args, context) {
    const limit = await maxTickets(context);
    if (args.tickets.length > limit) {
      throw new ToolInputError(`Höchstens ${limit} Tickets für diesen Bericht, es sind ${args.tickets.length}. Fasse zusammen oder lass die schwächsten weg.`);
    }
    await handIn(context, reportText(args.report, args.tickets));
    return { ok: true, tickets: args.tickets.length, note: "Abgegeben. Antworte jetzt mit einem Satz; der Bericht selbst ist übernommen." };
  },
});

const patchSubmit = defineTool({
  name: PATCH_SUBMIT,
  description: "Gibt den Rückblick ab: reasons ist die Begründung samt „Übergabe:“, ops der Patch gegen den Plan (leer, wenn nichts zu ändern ist). Wird gegen den Plan geprüft; meldet es Probleme, korrigiere und rufe es erneut auf.",
  input: z.object({
    reasons: prose(2_000),
    ops: z.array(PATCH_OP).max(40),
  }),
  async run(args, context) {
    const patch = { ops: args.ops };
    if (context.taskId) {
      const problems = patchProblems(patch, await planOf(context.env, context.tenantId, context.taskId));
      if (problems.length) throw new ToolInputError(`Der Patch passt nicht zum Plan:\n- ${problems.slice(0, 8).join("\n- ")}`);
    }
    await handIn(context, patchText(args.reasons, patch));
    return { ok: true, ops: patch.ops.length, note: "Abgegeben. Antworte jetzt mit einem Satz; Begründung und Patch sind übernommen." };
  },
});

export const submitTools: Tool[] = [reportSubmit, patchSubmit];
