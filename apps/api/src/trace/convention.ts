import type { Env } from "../env.ts";
import { taskKey } from "./keys.ts";
import { parseRefs } from "./refs.ts";

/**
 * How the platform names a ticket in Git (ADR 0062, N4; plan 5.3). The platform writes the convention itself,
 * deterministically, not the model: the branch it proposes, a `Refs:` trailer on every commit of a ticket, the pull
 * request's title with the key in front and its text with "Closes" and a link into the office. The Git mirror (N3)
 * reads exactly these back. Everything here is pure except `ticketOf`.
 */

export interface TicketInGit {
  /** "UGR-42". */
  key: string;
  title: string;
  /** A story or task: merged, its pull request closes it. An initiative or epic follows its children (rules.ts). */
  closes: boolean;
}

/** The key and title of a ticket, or null while its project has no key. */
export async function ticketOf(env: Env, tenantId: string, taskId: string | null | undefined): Promise<TicketInGit | null> {
  if (!taskId) return null;
  const row = await env.DB.prepare(
    "SELECT t.title, t.number, t.kind, p.key FROM tasks t LEFT JOIN projects p ON p.tenant_id = t.tenant_id AND p.id = t.project_id WHERE t.tenant_id = ? AND t.id = ?",
  ).bind(tenantId, taskId).first<{ title: string; number: number | null; kind: string | null; key: string | null }>();
  const key = taskKey(row?.key, row?.number);
  return row && key ? { key, title: row.title, closes: row.kind === "story" || row.kind === "task" } : null;
}

/** A title as a branch name part: lower case, ASCII, dashes, at most 40 characters. */
export function slugOf(title: string): string {
  return title
    .replace(/ß/g, "ss")
    .normalize("NFKD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 40)
    .replace(/-+$/, "") || "ticket";
}

/** The branch of a ticket: agent/UGR-42-login-reparieren. */
export function ticketBranch(ticket: TicketInGit): string {
  return `agent/${ticket.key}-${slugOf(ticket.title)}`;
}

/**
 * The key of another ticket of the same project when a branch carries one, else null. A ticket's work goes on its own
 * branch: the README ticket MNP-13 once built the start page on "agent/MNP-10-…", the branch of its initiative, and its
 * pull request competed with the one of the start page's own ticket (03.12.2026).
 */
export function foreignTicketKey(branch: string, ticket: TicketInGit): string | null {
  const own = keyParts(ticket.key);
  const named = branch.match(/^agent\/([A-Za-z][A-Za-z0-9]*)-(\d+)(?=-|$)/);
  if (!named || named[1]!.toUpperCase() !== own.prefix.toUpperCase()) return null;
  return Number(named[2]) === own.number ? null : `${own.prefix}-${Number(named[2])}`;
}

const keyParts = (key: string) => {
  const [prefix, number] = key.split("-");
  return { prefix: prefix ?? "", number: Number(number) };
};

/** Whether a text already names the ticket, in any form the mirror reads. */
function names(text: string | null | undefined, key: string, source: "message" | "pr_title" | "pr_body", action?: "close"): boolean {
  const { prefix, number } = keyParts(key);
  return parseRefs(text, new Set([prefix]), source).some((ref) => ref.number === number && (!action || ref.action === action));
}

/**
 * The commit message with a `Refs:` trailer for the ticket, unless the message names it already. The trailer joins
 * the message's trailer block (Co-authored-by and the like) when there is one, as `git interpret-trailers` would.
 */
export function withTicketTrailer(message: string, key: string): string {
  const text = message.replace(/\s+$/, "");
  if (names(text, key, "message")) return message;
  const paragraphs = text.split(/\n{2,}/);
  const last = paragraphs.at(-1) ?? "";
  const isTrailerBlock = paragraphs.length > 1 && last.split("\n").every((line) => /^[A-Za-z][A-Za-z0-9-]*:\s+\S/.test(line));
  return isTrailerBlock ? `${paragraphs.slice(0, -1).join("\n\n")}\n\nRefs: ${key}\n${last}` : `${text}\n\nRefs: ${key}`;
}

/** The pull request title with the key in front: "UGR-42: Titel". */
export function ticketPullTitle(title: string, key: string): string {
  const trimmed = title.trim();
  if (trimmed.toUpperCase().startsWith(`${key}:`) || trimmed.toUpperCase().startsWith(`${key} `)) return trimmed;
  return `${key}: ${trimmed.replace(new RegExp(`^\\[?${key}\\]?[:\\s-]*`, "i"), "")}`.slice(0, 256);
}

/**
 * The pull request text closing the ticket on merge, with a link to it in the office. An initiative's or epic's pull
 * request (a design, O4) only refers to it: those are done when their tickets are.
 */
export function ticketPullBody(body: string, key: string, officeOrigin?: string | null, closes = true): string {
  const lines = [body.trim()];
  if (closes ? !names(body, key, "pr_body", "close") : !names(body, key, "pr_body")) lines.push(`${closes ? "Closes" : "Refs"} ${key}`);
  if (officeOrigin) lines.push(`Ticket im Office: ${officeOrigin.replace(/\/+$/, "")}/t/${key}`);
  return lines.filter(Boolean).join("\n\n");
}
