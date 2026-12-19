import { z } from "zod";

/**
 * A flow that ends with a report (efficiency plan E18, ADR 0081): a role reads and writes down what it found; it
 * changes nothing. What should be done stands at the end as a block of tickets, and the platform files them, so a
 * report needs no writing tool and its tickets pass the same checks as every other.
 */
export const TICKET = z.object({
  title: z.string().trim().min(5).max(200),
  description: z.string().trim().min(20).max(6_000),
  acceptanceCriteria: z.array(z.string().trim().min(3).max(500)).min(1).max(7),
  role: z.enum(["developer", "devops"]).optional(),
});
export type ReportTicket = z.output<typeof TICKET>;

const BLOCK = /```tickets[ \t]*\r?\n([\s\S]*?)```/;

/** The tool a report step hands its result in with (tools/submit.ts). */
export const REPORT_SUBMIT = "report_submit";

/**
 * What every report step is told about the form of its answer. The tool comes first: its arguments are checked against
 * the schema and a mistake goes back to the model at once, whatever model it is (audit 16.12.2026, C1). The block at
 * the end of the text stays for a coding CLI on a machine, which has no tools of the platform.
 */
export function reportRule(maxTickets: number): string {
  return [
    "Du hast in diesem Schritt nur lesende Werkzeuge. Der Bericht ist Markdown (höchstens 4.000 Zeichen), das Ergebnis zuerst.",
    `Gib ihn mit dem Werkzeug ${REPORT_SUBMIT} ab: report ist der Bericht, tickets die Liste der Tickets (höchstens ${maxTickets}, sonst leer). Meldet es einen Fehler, korrigiere und rufe es erneut auf. Danach genügt ein Satz.`,
    `Hast du dieses Werkzeug nicht, steht am Ende genau ein Block \`\`\`tickets mit einer JSON-Liste (höchstens ${maxTickets}, sonst leer: []), danach nichts mehr. Form je Eintrag: {"title":"…","description":"Ziel, Beleg, Umfang","acceptanceCriteria":["prüfbar"],"role":"developer|devops"}. Die Plattform legt daraus die Tickets an.`,
  ].join("\n");
}

/** The answer of a report in the form reportIn reads: the text, then its tickets as the closing block. */
export function reportText(report: string, tickets: readonly ReportTicket[]): string {
  return `${report.trim()}\n\n\`\`\`tickets\n${JSON.stringify(tickets)}\n\`\`\``;
}

/** The report's text and its tickets, or what is wrong with them. */
export function reportIn(output: string, maxTickets: number): { text: string; tickets: ReportTicket[]; problem: string | null } {
  const block = output.match(BLOCK);
  const text = output.replace(BLOCK, "").trim();
  const bad = (problem: string) => ({ text, tickets: [], problem });
  if (!text) return bad("Der Bericht ist leer.");
  if (!block) return bad("Der Block ```tickets am Ende fehlt (ohne Arbeit: eine leere Liste []).");
  let raw: unknown;
  try {
    raw = JSON.parse(block[1] ?? "");
  } catch {
    return bad("Der Block ```tickets ist kein gültiges JSON.");
  }
  const parsed = z.array(TICKET).safeParse(raw);
  if (!parsed.success) {
    const issue = parsed.error.issues[0];
    return bad(`Der Block \`\`\`tickets passt nicht zur Form: ${issue?.path.join(".") || "Liste"}: ${issue?.message ?? "ungültig"}.`);
  }
  if (parsed.data.length > maxTickets) return bad(`Höchstens ${maxTickets} Tickets, es sind ${parsed.data.length}.`);
  return { text, tickets: parsed.data, problem: null };
}

