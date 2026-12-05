/**
 * Which tickets a commit, branch or pull request names (ADR 0062, plan section 5). Pure and without the database:
 * the caller passes the keys of the tenant (keys and aliases), and only those count, so "UTF-8" or "SHA-256" never
 * become a ticket. Code, URLs and e-mail addresses are taken out before reading.
 */

export type RefAction = "ref" | "close";
export type RefSource = "trailer" | "message" | "branch" | "pr_title" | "pr_body";

export interface TicketRef {
  key: string;
  number: number;
  action: RefAction;
  source: RefSource;
}

const CLOSE_WORDS = "close|closes|closed|fix|fixes|fixed|resolve|resolves|resolved|schließt|schliesst|behebt|erledigt";
const TRAILER = /^(refs?|related|closes|fixes|resolves|schließt|behebt)\s*:\s*(.+)$/gim;
const CLOSING_TRAILER = /^(closes|fixes|resolves|schließt|behebt)$/i;
/** A key and number, not inside a word or another key ("ABC-UGR-1"), not followed by a letter or digit; "agent/UGR-1-x" counts. */
const KEY_REF = /(?<![\p{L}\p{N}_\-#.@])([A-Za-z][A-Za-z0-9]{1,5})-(\d{1,7})(?![\p{L}\p{N}_])/gu;
const LIST = String.raw`[A-Za-z][A-Za-z0-9]{1,5}-\d{1,7}(?:\s*(?:,|&|\band\b|\bund\b)\s*[A-Za-z][A-Za-z0-9]{1,5}-\d{1,7})*`;
const CLOSING_PHRASE = new RegExp(String.raw`(?<![\p{L}\p{N}_])(?:${CLOSE_WORDS})\b\s*:?\s+(${LIST})`, "giu");

/** The text without code blocks, inline code, URLs and e-mail addresses: no ticket is read from those. */
function readable(text: string): string {
  return text
    .replace(/```[\s\S]*?(?:```|$)/g, " ")
    .replace(/`[^`\n]*`/g, " ")
    .replace(/\bhttps?:\/\/\S+/gi, " ")
    .replace(/[\w.+-]+@[\w-]+(?:\.[\w-]+)+/g, " ");
}

function keysIn(text: string, keys: ReadonlySet<string>): { key: string; number: number }[] {
  const found: { key: string; number: number }[] = [];
  for (const match of text.matchAll(KEY_REF)) {
    const key = (match[1] ?? "").toUpperCase();
    const number = Number(match[2]);
    if (keys.has(key) && number > 0) found.push({ key, number });
  }
  return found;
}

/** Keeps one entry per ticket: closing beats naming, a trailer beats the free text. */
function merge(refs: TicketRef[]): TicketRef[] {
  const best = new Map<string, TicketRef>();
  for (const ref of refs) {
    const id = `${ref.key}-${ref.number}`;
    const current = best.get(id);
    if (!current || (ref.action === "close" && current.action === "ref") || (ref.action === current.action && ref.source === "trailer" && current.source !== "trailer")) {
      best.set(id, ref);
    }
  }
  return [...best.values()];
}

/**
 * The tickets a commit message or pull request text names. `freeSource` is what a plain mention counts as:
 * "message" for a commit, "pr_title" or "pr_body" for a pull request.
 */
export function parseRefs(text: string | null | undefined, keys: ReadonlySet<string>, freeSource: "message" | "pr_title" | "pr_body" = "message"): TicketRef[] {
  if (!text || !keys.size) return [];
  const clean = readable(text);
  const refs: TicketRef[] = [];
  for (const match of clean.matchAll(TRAILER)) {
    const action: RefAction = CLOSING_TRAILER.test(match[1] ?? "") ? "close" : "ref";
    for (const found of keysIn(match[2] ?? "", keys)) refs.push({ ...found, action, source: freeSource === "message" ? "trailer" : freeSource });
  }
  for (const match of clean.matchAll(CLOSING_PHRASE)) {
    for (const found of keysIn(match[1] ?? "", keys)) refs.push({ ...found, action: "close", source: freeSource });
  }
  for (const found of keysIn(clean, keys)) refs.push({ ...found, action: "ref", source: freeSource });
  return merge(refs);
}

/** The ticket a branch belongs to: "agent/UGR-42-login", "UGR-42-login", "feature/ugr-42". */
export function parseBranch(name: string | null | undefined, keys: ReadonlySet<string>): TicketRef | null {
  const last = (name ?? "").split("/").pop() ?? "";
  const match = /^([A-Za-z][A-Za-z0-9]{1,5})-(\d{1,7})(?:[-_.].*)?$/.exec(last);
  if (!match) return null;
  const key = (match[1] ?? "").toUpperCase();
  const number = Number(match[2]);
  return keys.has(key) && number > 0 ? { key, number, action: "ref", source: "branch" } : null;
}

/** The commit a revert takes back ("This reverts commit <sha>."), for rule R7. */
export function revertOf(message: string | null | undefined): string | null {
  return /\bThis reverts commit ([0-9a-f]{7,40})\b/i.exec(message ?? "")?.[1]?.toLowerCase() ?? null;
}

/** The original of a cherry-pick ("(cherry picked from commit <sha>)"): its tickets carry over. */
export function cherryPickedFrom(message: string | null | undefined): string | null {
  return /\(cherry picked from commit ([0-9a-f]{40})\)/i.exec(message ?? "")?.[1]?.toLowerCase() ?? null;
}

/** The names in Co-authored-by trailers, without their addresses. */
export function coAuthors(message: string | null | undefined): string[] {
  return [...(message ?? "").matchAll(/^co-authored-by:\s*(.+?)\s*(?:<[^>]*>)?\s*$/gim)].map((match) => (match[1] ?? "").trim()).filter(Boolean).slice(0, 20);
}

/** A message as it is stored: no e-mail addresses (NV7). */
export function withoutAddresses(text: string): string {
  return text.replace(/\s*<[^<>\s]+@[^<>\s]+>/g, "").replace(/[\w.+-]+@[\w-]+(?:\.[\w-]+)+/g, "…");
}
