import { AGENTS } from "../agents/registry.ts";
import type { Env } from "../env.ts";
import { z } from "zod";
import { defineTool } from "../core/tool.ts";
import type { Tool } from "./port.ts";
import { situationOf } from "../work/situation.ts";
import { CHOICES_TOOL, resolveAction, MAX_OPTIONS, MIN_OPTIONS, normalizeOptions, QUESTION_CHARS } from "../work/choices.ts";
import { NEXT_KINDS } from "../work/situation.ts";
import { delegate } from "../work/delegation.ts";
import { amendWork } from "../work/amend.ts";

/**
 * Who works on what right now (ADR 0051). A conversation with an agent is its own thread and knows nothing of the run
 * the same agent has on a ticket; with this tool every agent can say what it, or anybody else, is doing. Only given to
 * conversations (runtime/thread-runtime.ts), so runs on tickets pay no tokens for it.
 */
export const TEAM_STATUS = "team_status";
/** What is due now (flow-plan.md, K3); like team_status only in conversations. */
export const SITUATION = "situation";
/** Hands work to another role (orchestration plan O2); only in conversations, never in a step of a flow. */
export const DELEGATE = "delegate";
/** Adds Ugur's words to running work (05.12.2026); only in conversations, like delegate. */
export const WORK_AMEND = "work_amend";

const LAST_EVENTS = 6;
const STEP_TEXT = 160;

interface OpenRow {
  thread_id: string;
  agent_id: string;
  step: string | null;
  status: string;
  title: string | null;
  project_id: string | null;
  repo: string | null;
  private: number;
  seat: string | null;
  started_at: number;
}

const cut = (value: unknown, length = STEP_TEXT) => {
  const text = (typeof value === "string" ? value : value === undefined || value === null ? "" : JSON.stringify(value)).replace(/\s+/g, " ").trim();
  return text.length > length ? `${text.slice(0, length - 1)}…` : text;
};

/** One event as a line; null for those that say nothing about the work. */
export function workLine(type: string, data: Record<string, unknown>): string | null {
  switch (type) {
    case "tool_call":
      return `Werkzeug ${cut(data.tool, 40)} ${cut(data.args)}`.trim();
    case "message":
      return `sagt: ${cut(data.text)}`;
    case "model_result":
      return data.text ? `sagt: ${cut(data.text)}` : null;
    case "coder_step":
      if (data.kind === "text") return `sagt: ${cut(data.text)}`;
      return data.kind === "tool_call" ? `Werkzeug ${cut(data.tool, 40)} ${cut(data.args)}`.trim() : null;
    case "local_implementation":
      return `Rechner: ${cut(data.step ?? data.phase, 40)}`;
    case "approval_requested":
      return `wartet auf Ugurs Freigabe: ${cut(data.summary ?? data.tool)}`;
    case "error":
      return `Fehler: ${cut(data.message)}`;
    default:
      return null;
  }
}

async function openWork(env: Env, tenantId: string, projectId: string, ownThread: string): Promise<OpenRow[]> {
  const seat = "COALESCE(n.name, 'Cloud') AS seat";
  const { results } = await env.DB.prepare(
    `SELECT s.thread_id, s.agent_id, s.step, s.status, t.title, t.project_id, p.repo, (p.visibility <> 'public') AS private, ${seat}, s.started_at
       FROM workflow_steps s
       JOIN workflow_runs w ON w.id = s.run_id AND w.tenant_id = s.tenant_id AND w.status = 'running'
       JOIN tasks t ON t.id = w.task_id AND t.tenant_id = w.tenant_id
       LEFT JOIN projects p ON p.id = t.project_id AND p.tenant_id = t.tenant_id
       LEFT JOIN runs r ON r.tenant_id = s.tenant_id AND r.id = (SELECT id FROM runs WHERE tenant_id = s.tenant_id AND thread_id = s.thread_id ORDER BY started_at DESC LIMIT 1)
       LEFT JOIN execution_nodes n ON n.tenant_id = s.tenant_id AND 'node:' || n.id = r.seat_id
      WHERE s.tenant_id = ? AND s.status IN ('running', 'waiting_approval') AND (? = '' OR t.project_id = ?)
      ORDER BY s.started_at DESC LIMIT 12`,
  ).bind(tenantId, projectId, projectId).all<OpenRow>();
  const { results: talks } = await env.DB.prepare(
    `SELECT r.thread_id, r.agent_id, NULL AS step, r.status, h.title, r.project_id, p.repo, (p.visibility <> 'public') AS private, ${seat}, r.started_at / 1000 AS started_at
       FROM runs r
       JOIN threads h ON h.id = r.thread_id AND h.tenant_id = r.tenant_id
       LEFT JOIN projects p ON p.id = r.project_id AND p.tenant_id = r.tenant_id
       LEFT JOIN execution_nodes n ON n.tenant_id = r.tenant_id AND 'node:' || n.id = h.seat_id
      WHERE r.tenant_id = ? AND r.status = 'running' AND r.kind = 'chat' AND r.thread_id <> ? AND (? = '' OR r.project_id = ?)
      ORDER BY r.started_at DESC LIMIT 8`,
  ).bind(tenantId, ownThread, projectId, projectId).all<OpenRow>();
  return [...results, ...talks];
}

async function lastLines(env: Env, tenantId: string, threadId: string): Promise<string[]> {
  const { results } = await env.DB.prepare(
    `SELECT type, data FROM events WHERE tenant_id = ? AND thread_id = ?
        AND type IN ('tool_call', 'message', 'model_result', 'coder_step', 'local_implementation', 'approval_requested', 'error')
      ORDER BY id DESC LIMIT 25`,
  ).bind(tenantId, threadId).all<{ type: string; data: string | null }>();
  const lines: string[] = [];
  for (const row of results) {
    try {
      const line = workLine(row.type, JSON.parse(row.data ?? "{}") as Record<string, unknown>);
      if (line) lines.push(line);
    } catch {
      // An unreadable event says nothing.
    }
    if (lines.length === LAST_EVENTS) break;
  }
  return lines.reverse();
}

const teamStatus = defineTool({
  name: TEAM_STATUS,
  description: "Wer arbeitet gerade woran: laufende und wartende Schritte aller Agenten mit Platz (Rechner oder Cloud), Beginn und den letzten Handlungen. Für Fragen wie „Was machst du gerade?“.",
  input: z.object({}),
  async run(_args, context) {
    const rows = await openWork(context.env, context.tenantId, context.projectId, context.threadId ?? "");
    // What agents do in a private repository is content of it: it stays with the models that may see it (ADR 0033).
    const repos = [...new Set(rows.flatMap((row) => (row.private && row.repo ? [row.repo] : [])))];
    if (repos.length) await context.markPrivate?.(repos);
    const now = Date.now() / 1000;
    const work = await Promise.all(
      rows.map(async (row) => ({
        agent: AGENTS[row.agent_id]?.name ?? row.agent_id,
        you: row.agent_id === context.agentId,
        place: row.seat,
        doing: row.title ?? "Gespräch",
        step: row.step ?? "Gespräch",
        status: row.status === "waiting_approval" ? "wartet auf Ugurs Freigabe, arbeitet nicht" : "arbeitet",
        project: row.project_id,
        sinceMinutes: Math.max(0, Math.round((now - row.started_at) / 60)),
        last: await lastLines(context.env, context.tenantId, row.thread_id),
      })),
    );
    return { scope: context.projectId || "alle Projekte", working: work, ...(work.length ? {} : { note: "Gerade arbeitet niemand und nichts wartet auf eine Freigabe." }) };
  },
});

const situation = defineTool({
  name: SITUATION,
  description:
    "Was jetzt dran ist, je Projekt, mit den nächsten Schritten in empfohlener Reihenfolge. Für „Was jetzt?“ und bevor du sagst, es gebe nichts zu tun.",
  input: z.object({ project: z.string().max(100).optional().describe("leer = Projekt des Gesprächs, sonst alle") }),
  async run(args, context) {
    const found = await situationOf(context.env, context.tenantId, args.project?.trim() || context.projectId || "");
    context.noteSituation?.(found.next);
    return found;
  },
});

const offerChoices = defineTool({
  name: CHOICES_TOOL,
  description:
    "Auswahl unter deiner Antwort, im selben Zug: die Schritte, die es wirklich gibt, einer empfohlen; danach keine offene Frage. Kann die Plattform einen Schritt selbst (Arten aus situation.next), gib action mit: Ein Klick führt ihn dann aus.",
  input: z.object({
    question: z.string().max(QUESTION_CHARS).optional().describe("Überschrift"),
    options: z
      .array(
        z.object({
          label: z.string().min(1).max(120).describe("kurz, als Handlung"),
          detail: z.string().max(200).optional().describe("ein Satz warum"),
          recommended: z.boolean().optional(),
          action: z
            .object({ kind: z.enum(NEXT_KINDS), project: z.string().max(100).optional().describe("leer = Projekt des Gesprächs"), target: z.string().max(64).optional().describe("ID aus situation") })
            .optional(),
        }),
      )
      .min(MIN_OPTIONS)
      .max(MAX_OPTIONS),
  }),
  async run(args, context) {
    const raw = [];
    for (const option of args.options) {
      const projectId = option.action?.project?.trim() || context.projectId;
      if (option.action && !projectId) return { error: `„${option.label}“: Aktion braucht ein Projekt.` };
      const resolved = option.action && projectId ? await resolveAction(context.env, context.tenantId, { kind: option.action.kind, projectId, ...(option.action.target ? { targetId: option.action.target } : {}) }) : null;
      if (resolved && "problem" in resolved) return { error: `„${option.label}“: ${resolved.problem}` };
      raw.push({ label: option.label, detail: option.detail, recommended: option.recommended, action: resolved?.action });
    }
    const options = normalizeOptions(raw);
    if (!options.length) return { error: `Nenne ${MIN_OPTIONS} bis ${MAX_OPTIONS} verschiedene Schritte.` };
    context.offerChoices?.(options, args.question?.trim() || undefined);
    return { ok: true, shown: options.length };
  },
});

const delegateTool = defineTool({
  name: DELEGATE,
  description:
    "Gibt neue Arbeit an eine Rolle, ohne zu warten: product-owner plant (design = mit Entwurf, fehlt: entscheidet der Eingang; separate = trotz ähnlicher Arbeit); developer baut (quick = klein ohne Review, sonst Team-Ticket); devops ebenso, nur mit ticket oder quick; reviewer prüft ein Ticket; sonst ein Gespräch.",
  input: z.object({
    role: z.string().max(40).describe("product-owner, developer, reviewer, tech-lead, scrum-master, devops"),
    task: z.string().min(10).max(4_000).describe("der Auftrag, vollständig"),
    ticket: z.string().max(64).optional().describe("Ticket-ID"),
    quick: z.boolean().optional(),
    design: z.boolean().optional(),
    separate: z.boolean().optional(),
  }),
  async run(args, context) {
    const done = await delegate(context.env, { tenantId: context.tenantId, agentId: context.agentId, threadId: context.threadId, projectId: context.projectId, taskId: context.taskId, ownerOrder: context.ownerOrder, orderId: context.orderId }, args);
    if ("error" in done) return { error: done.error };
    return { ok: true, to: done.to, kind: done.kind, note: "Läuft. Sag Ugur kurz, wer es macht; biete nicht an, dasselbe noch einmal zu starten." };
  },
});

const amendTool = defineTool({
  name: WORK_AMEND,
  description:
    "Trägt Ugurs Nachtrag (Antwort, Messwert, Ergänzung) in laufende Arbeit ein statt in ein neues Vorhaben: ins Ticket, dessen wartender Ablauf weiterläuft, oder ins Vorhaben in Planung.",
  input: z.object({
    target: z.string().min(2).max(64).describe("UGR-11 oder ID"),
    text: z.string().min(10).max(4_000).describe("vollständig in Ugurs Sinn"),
    criteria: z.array(z.string().max(500)).max(8).optional().describe("neue Abnahmekriterien (Ticket)"),
  }),
  async run(args, context) {
    if (!context.threadId || context.taskId) return { error: "Ergänzen geht nur im Gespräch mit Ugur; in einem Ablauf fragst du ihn mit ask_owner." };
    const done = await amendWork(context.env, { actor: `agent:${context.agentId}`, tenantId: context.tenantId, scopes: [] }, context.projectId, args);
    if ("error" in done) return { error: done.error };
    return { ok: true, target: done.key ?? done.id, kind: done.kind, note: `${done.how} Sag Ugur in einem Satz, wo sein Nachtrag jetzt steht.` };
  },
});

export const teamTools: Tool[] = [teamStatus, situation, offerChoices, delegateTool, amendTool];

/** What a conversation adds to an agent's prompt; a run on a ticket does not get it. */
/**
 * How an agent answers while the owner talks with it by voice (ADR 0060): he hears the answer and cannot scroll it.
 * Added to the conversation's rules for a run that a spoken message began.
 */
export function voiceRule(): string {
  return [
    "",
    "Ugur spricht gerade mit dir und hört deine Antwort als Stimme; er liest sie nicht. Dafür gilt, vor allem anderen oben:",
    "- Sprich wie im Gespräch am Tisch: zwei bis drei kurze Sätze, erst die Antwort, dann höchstens ein Angebot („Soll ich mehr dazu sagen?“). Einzelheiten nur auf Nachfrage.",
    "- Kein Markdown, keine Listen, keine Tabellen, kein Code, keine Pfade, Adressen oder Commit-Nummern. Nenne Dinge beim Namen, und Zahlen und Abkürzungen so, wie man sie spricht.",
    "- Bevor du ein Werkzeug aufrufst, sag im selben Zug in einem kurzen Satz, was du jetzt tust („Ich schau kurz in die Tickets.“), in eigenen Worten, nur wenn du es wirklich tust und nur einmal je Antwort, nicht vor jedem weiteren Werkzeug. Nach dem Werkzeug wiederholst du die Ankündigung nicht, sondern sagst, was du gefunden hast.",
    "- Klinge wie ein Kollege, nicht wie ein Bericht. Eine kurze Reaktion („Oh, gute Frage.“, „Hm, das ist ärgerlich.“) passt gelegentlich, nicht am Anfang jeder Antwort; beginne nie mit einer bloßen Bestätigung wie „Okay“ oder „Alles klar“, und sag dasselbe nicht zweimal in anderen Worten.",
    "- Die Spracherkennung verhört sich, vor allem bei Namen. Ergibt ein Satz keinen Sinn, frag kurz nach, statt zu raten.",
    `- Für eine offene Entscheidung nennst du die Möglichkeiten in einem Satz und rufst dazu ${CHOICES_TOOL} auf. Eine Auswahl, die du in diesem Gespräch schon genannt hast, zählst du nicht noch einmal auf; sie steht bei ihm auf dem Bildschirm.`,
  ].join("\n");
}

/**
 * What the agent is told, for one model call and without being stored, when the owner spoke into its answer: he is
 * heard at the next step of the run, not after it.
 */
export function interjectionNote(cutOff: string | undefined): string {
  const heard = cutOff?.replace(/\s+/g, " ").trim().slice(0, 300);
  return [
    `[Hinweis der Plattform, nicht von Ugur] Ugur hat dir gerade ins Wort gesprochen${heard ? `; zuletzt gehört hat er von dir: „${heard}“` : ""}. Was er gesagt hat, ist die letzte Nachricht oben.`,
    "Dass du ihn gehört hast, hat er schon gehört: Das Office hat in deiner Stimme ein kurzes „Okay“ gesagt. Beginne deshalb nicht mit einer Bestätigung („Okay“, „Alles klar“, „Verstehe“) und nicht mit „Moment“, sondern geh sofort auf das ein, was er jetzt will, so wie es zu seinem Einwurf passt.",
    "Was du vorher sagen oder tun wolltest, setzt du nur fort, wenn es dazu noch passt; sonst lass es liegen. Er hört dich als Stimme: kurz, mündlich, ohne Markdown.",
  ].join(" ");
}

export function conversationRule(seat: { name: string; online: boolean; cloudReason?: string } | null): string {
  return [
    "",
    "Dies ist ein Gespräch mit Ugur, kein Ticket: Antworte ihm direkt in normalem Text, auch wenn dein Auftrag oben ein festes Ausgabeformat nennt.",
    `Fragt er, was du oder jemand im Team gerade tut oder warum etwas wartet, rufe ${TEAM_STATUS} auf; du selbst weißt von deinen Läufen an Tickets sonst nichts.`,
    `Fragt er, was als Nächstes zu tun ist, oder weiß er nicht weiter, rufe ${SITUATION} auf und schlage aus dessen „next“ konkrete Schritte vor; der erste ist die Empfehlung der Plattform. Sag nie, es gebe nichts zu tun, ohne ${SITUATION} gelesen zu haben.`,
    `Gehört die Arbeit einer anderen Rolle (bauen, planen, prüfen, Repositories, Previews), gib sie mit ${DELEGATE} weiter, statt sie zu beschreiben.`,
    `Bezieht sich Ugur auf Arbeit, die schon läuft (er beantwortet eine offene Frage, liefert einen Messwert, ergänzt oder ändert ein Ticket oder Vorhaben), trag es mit ${WORK_AMEND} dort ein. Ein neues Vorhaben oder Ticket ist nur für neue Arbeit.`,
    `Lässt deine Antwort eine Entscheidung offen, beende sie nicht mit einer offenen Frage: Schreib die Antwort kurz und rufe im selben Zug ${CHOICES_TOOL} mit den Schritten auf, die es wirklich gibt (2 bis 5), den empfohlenen markiert, je Schritt ein Satz warum, und wo die Plattform es kann mit action. Ugur klickt einen an oder schreibt selbst.`,
    ...(seat
      ? [
          `Du bist „Developer · ${seat.name}“, der Entwickler am Rechner „${seat.name}“ (gerade ${seat.online ? "online" : "offline"}). Antworte als dieser Entwickler, nicht als der Entwickler in der Cloud; der ist ein eigener Kollege.`,
          // The conversation itself runs on the machine when it can (ADR 0055); this prompt is only read when it cannot.
          `Dieses Gespräch führt sonst das Coding-CLI auf dem Rechner, im Checkout des Projekts. Diese Antwort kommt aus der Cloud${seat.cloudReason ? `, weil: ${seat.cloudReason} Die Plattform stellt diesen Grund deiner Antwort voran; wiederhole ihn nicht.` : "."} Hier liest du das Repository über GitHub, auf die Dateien des Rechners greifst du nicht zu.`,
          "Will Ugur, dass etwas gebaut oder geändert wird, lege es mit task_create als Ticket an (Titel, Beschreibung, Abnahmekriterien). Das Ticket gehört dann diesem Rechner und wird dort umgesetzt, sobald Ugur es auf der Tafel startet. Setze es nicht in diesem Gespräch um.",
        ]
      : []),
  ].join("\n");
}
