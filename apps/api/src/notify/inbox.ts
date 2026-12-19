import type { Env } from "../env.ts";
import { answerOptions } from "../work/questions.ts";

/**
 * The decision inbox (PL6): everything that waits on Ugur, as cards the platform builds from rows, never from raw model
 * text. A card names the question, the options, the recommendation, the deadline and what follows. Its id changes when
 * a new wait begins, so a push goes out once per wait.
 */
export type CardKind = "question" | "approval" | "acceptance" | "waiting" | "stuck";

/** After this long something that should have gone on by itself is a card (hardening plan, H6). */
export const STUCK_AFTER_SECONDS = 6 * 3600;

export interface InboxCard {
  id: string;
  kind: CardKind;
  projectId: string | null;
  projectName: string | null;
  /** What the card is about: the initiative, ticket or action. */
  subject: string;
  /** What Ugur is asked. */
  question: string;
  /** The answers one tap can give; empty means the office has to be opened. */
  options: string[];
  /** The agent's or platform's recommendation, one of the options where there are any. */
  recommendation: string | null;
  /** What follows, or why it is asked. */
  consequence: string | null;
  since: number;
  /** Unix seconds after which the platform decides by itself (an approval expires), or null. */
  deadline: number | null;
  /** Office path that shows it. */
  href: string;
}

/** The two answers to an approval card, in the words of its buttons. */
export const APPROVAL_ANSWERS = ["Erteilen", "Ablehnen"] as const;

const clip = (text: string | null | undefined, max: number): string | null => {
  const value = (text ?? "").replace(/\s+/g, " ").trim();
  if (!value) return null;
  return value.length > max ? `${value.slice(0, max - 1)}…` : value;
};

const projectQuery = (projectId: string | null) => (projectId ? `project=${encodeURIComponent(projectId)}&` : "");

const ORDER: Record<CardKind, number> = { approval: 0, question: 1, waiting: 2, stuck: 3, acceptance: 4 };

const hours = (seconds: number) => (seconds >= 2 * 86_400 ? `${Math.floor(seconds / 86_400)} Tagen` : `${Math.max(1, Math.floor(seconds / 3600))} Std.`);

export async function ownerInbox(env: Env, tenantId: string): Promise<InboxCard[]> {
  const now = Math.floor(Date.now() / 1000);
  const [questions, approvals, runs, closings, dead] = await Promise.all([
    env.DB.prepare(
      `SELECT q.id, q.initiative_id, q.question, q.why, q.proposal, q.kind, q.options, q.created_at, t.title, t.project_id, p.name AS project_name
         FROM owner_questions q JOIN tasks t ON t.tenant_id = q.tenant_id AND t.id = q.initiative_id
         LEFT JOIN projects p ON p.tenant_id = t.tenant_id AND p.id = t.project_id
        WHERE q.tenant_id = ? AND q.answer IS NULL ORDER BY q.created_at LIMIT 50`,
    ).bind(tenantId).all<{ id: string; initiative_id: string; question: string; why: string | null; proposal: string | null; kind: string | null; options: string | null; created_at: number; title: string; project_id: string | null; project_name: string | null }>(),
    env.DB.prepare(
      `SELECT a.id, a.task_id, a.thread_id, a.action, a.summary, a.risk, a.expires_at, a.created_at, t.title, t.project_id, p.name AS project_name
         FROM approvals a LEFT JOIN tasks t ON t.tenant_id = a.tenant_id AND t.id = a.task_id
         LEFT JOIN projects p ON p.tenant_id = t.tenant_id AND p.id = t.project_id
        WHERE a.tenant_id = ? AND a.status = 'pending' AND (a.expires_at IS NULL OR a.expires_at > unixepoch()) ORDER BY a.created_at LIMIT 50`,
    ).bind(tenantId).all<{ id: string; task_id: string | null; thread_id: string | null; action: string; summary: string | null; risk: string | null; expires_at: number | null; created_at: number; title: string | null; project_id: string | null; project_name: string | null }>(),
    // A run that waits only for answers is already a question card.
    env.DB.prepare(
      `SELECT w.id, w.task_id, w.status, w.note, w.updated_at, t.kind AS task_kind, t.title, t.project_id, p.name AS project_name
         FROM workflow_runs w JOIN tasks t ON t.tenant_id = w.tenant_id AND t.id = w.task_id
         LEFT JOIN projects p ON p.tenant_id = t.tenant_id AND p.id = t.project_id
        WHERE w.tenant_id = ? AND w.status IN ('waiting_owner', 'awaiting_acceptance')
          AND NOT EXISTS (SELECT 1 FROM owner_questions q WHERE q.tenant_id = w.tenant_id AND q.initiative_id = w.task_id AND q.answer IS NULL)
        ORDER BY w.updated_at LIMIT 50`,
    ).bind(tenantId).all<{ id: string; task_id: string; status: string; note: string | null; updated_at: number; task_kind: string; title: string; project_id: string | null; project_name: string | null }>(),
    // What should have gone on by itself and did not (H6): closings that wait on a CI that never answers. Three tickets
    // of one project waited four days and only the CLI said so (08.12.2026).
    env.DB.prepare(
      `SELECT r.project_id, p.name AS project_name, COUNT(*) AS n, MIN(r.created_at) AS oldest, MIN(t.title) AS title
         FROM trace_rules r JOIN projects p ON p.tenant_id = r.tenant_id AND p.id = r.project_id
         JOIN tasks t ON t.tenant_id = r.tenant_id AND t.id = r.task_id
        WHERE r.tenant_id = ? AND r.state = 'pending' AND r.ci_sha IS NOT NULL AND r.created_at < ? AND p.status = 'active'
        GROUP BY r.project_id, p.name ORDER BY oldest LIMIT 20`,
    ).bind(tenantId, now - STUCK_AFTER_SECONDS).all<{ project_id: string; project_name: string; n: number; oldest: number; title: string | null }>(),
    // Deliveries of GitHub the platform gave up on: what they said (a merge, a green run) never arrived.
    env.DB.prepare(
      `/* tenant:platform */ SELECT p.id AS project_id, p.name AS project_name, COUNT(*) AS n, MIN(g.received_at) AS oldest, MAX(g.event) AS event
         FROM github_inbox g JOIN projects p ON LOWER(p.repo) = g.repo
        WHERE p.tenant_id = ? AND p.status = 'active' AND g.state = 'dead' GROUP BY p.id, p.name ORDER BY oldest LIMIT 20`,
    ).bind(tenantId).all<{ project_id: string; project_name: string; n: number; oldest: number; event: string }>(),
  ]);

  const cards: InboxCard[] = [
    ...questions.results.map((row): InboxCard => {
      const options = answerOptions(row.kind, row.options);
      return {
        id: `q:${row.id}`,
        kind: "question",
        projectId: row.project_id,
        projectName: row.project_name,
        subject: row.title,
        question: clip(row.question, 400) ?? "",
        options,
        recommendation: clip(row.proposal, 200),
        consequence: clip(row.why, 300),
        since: row.created_at,
        deadline: null,
        href: `/?${projectQuery(row.project_id)}select=initiative:${row.initiative_id}`,
      };
    }),
    ...approvals.results.map((row): InboxCard => ({
      id: `a:${row.id}`,
      kind: "approval",
      projectId: row.project_id,
      projectName: row.project_name,
      subject: row.title ?? row.action,
      question: clip(row.summary, 400) ?? `Freigabe für ${row.action}`,
      // Decided with one tap (owner, 12.12.2026, ADR 0073): the card names the action and its risk; the preview and
      // the warnings stay one tap away in the office.
      options: [...APPROVAL_ANSWERS],
      recommendation: null,
      consequence: clip(row.risk ? `Risiko: ${row.risk}. Ohne Entscheidung verfällt die Anfrage.` : "Ohne Entscheidung verfällt die Anfrage.", 300),
      since: row.created_at,
      deadline: row.expires_at,
      href: row.thread_id ? `/chat/${row.thread_id}` : row.task_id ? `/?${projectQuery(row.project_id)}select=task:${row.task_id}` : "/",
    })),
    ...runs.results.map((row): InboxCard => {
      const accepting = row.status === "awaiting_acceptance";
      return {
        id: `w:${row.id}:${row.updated_at}`,
        kind: accepting ? "acceptance" : "waiting",
        projectId: row.project_id,
        projectName: row.project_name,
        subject: row.title,
        question: accepting ? "Fertig: abnehmen oder Änderungen verlangen?" : (clip(row.note, 400) ?? "Wartet auf dich."),
        options: [],
        recommendation: null,
        consequence: accepting ? clip(row.note, 300) : "Der Ablauf steht, bis du entscheidest.",
        since: row.updated_at,
        deadline: null,
        href: `/?${projectQuery(row.project_id)}select=${row.task_kind === "initiative" ? "initiative" : "task"}:${row.task_id}`,
      };
    }),
    ...closings.results.map((row): InboxCard => ({
      // One card per wait: it changes when the oldest closing does.
      id: `s:ci:${row.project_id}:${row.oldest}`,
      kind: "stuck",
      projectId: row.project_id,
      projectName: row.project_name,
      subject: Number(row.n) === 1 ? (row.title ?? "Ein Abschluss") : `${row.n} Abschlüsse`,
      question: `${Number(row.n) === 1 ? "Der Abschluss wartet" : "Sie warten"} seit ${hours(now - Number(row.oldest))} auf die CI des gemergten Commits.`,
      options: [],
      recommendation: null,
      consequence: "Gemergt ist, aber das Ticket bleibt offen, und was darauf aufbaut, beginnt nicht. Prüf die CI bei GitHub, oder nimm das Ticket von Hand ab.",
      since: Number(row.oldest),
      deadline: null,
      href: `/?${projectQuery(row.project_id)}`.replace(/&$/, ""),
    })),
    ...dead.results.map((row): InboxCard => ({
      id: `s:gh:${row.project_id}:${row.oldest}:${row.n}`,
      kind: "stuck",
      projectId: row.project_id,
      projectName: row.project_name,
      subject: Number(row.n) === 1 ? `Zustellung von GitHub (${row.event})` : `${row.n} Zustellungen von GitHub`,
      question: "Die Plattform hat sie nach fünf Versuchen aufgegeben.",
      options: [],
      recommendation: null,
      consequence: "Was GitHub damit gemeldet hat, fehlt hier. „pnpm ugur trace status“ zeigt den Fehler, „trace retry“ verarbeitet sie erneut, „trace dismiss“ gibt sie auf.",
      since: Number(row.oldest),
      deadline: null,
      href: `/?${projectQuery(row.project_id)}`.replace(/&$/, ""),
    })),
  ];
  return cards.sort((a, b) => ORDER[a.kind] - ORDER[b.kind] || a.since - b.since);
}
