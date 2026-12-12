import type { Caller } from "../auth.ts";
import type { Env } from "../env.ts";
import { decryptSecret, encryptSecret, keyStoreConfigured } from "../models/credentials.ts";
import { answerOwnerQuestions } from "../work/initiatives.ts";
import { goalProgress } from "../projects/progress.ts";
import { APPROVAL_ANSWERS, type InboxCard, ownerInbox } from "./inbox.ts";
import { allowedEndpoint, generateVapidKeys, type PushTarget, sendPush, type VapidKeys } from "./web-push.ts";

/**
 * The inbox's channel to the outside (PL6): every new card goes as a Web Push to each browser Ugur allowed, and in the
 * morning comes the daily report. Sent cards are remembered (push_sent), so each wait is announced once.
 */
const KEY_ID = "vapid";
const KEY_TENANT = "platform";
const SUBJECT = "https://uguroezdamar.com";
/** More new cards at once than this become one summary, so a planning round does not ring ten times. */
const SINGLE_LIMIT = 3;
/** A browser that failed this often in a row is dropped. */
const MAX_FAILURES = 5;
/** When the daily report goes out, local time of the owner. */
export const REPORT_HOUR = 7;
export const REPORT_ZONE = "Europe/Berlin";

export class PushError extends Error {
  constructor(message: string, readonly status = 400) {
    super(message);
  }
}

/** The platform's VAPID keys, made and sealed on first use. Null while the key store has no secret. */
export async function vapidKeys(env: Env): Promise<VapidKeys | null> {
  if (!keyStoreConfigured(env)) return null;
  const row = await env.DB.prepare("SELECT public_key, private_ciphertext, private_iv FROM push_keys WHERE id = ?").bind(KEY_ID).first<{ public_key: string; private_ciphertext: string; private_iv: string }>();
  if (row) {
    const jwk = await decryptSecret(env, KEY_TENANT, KEY_ID, { ciphertext: row.private_ciphertext, iv: row.private_iv });
    return { publicKey: row.public_key, privateJwk: JSON.parse(jwk) as JsonWebKey };
  }
  const keys = await generateVapidKeys();
  const sealed = await encryptSecret(env, KEY_TENANT, KEY_ID, JSON.stringify(keys.privateJwk));
  await env.DB.prepare("INSERT INTO push_keys (id, public_key, private_ciphertext, private_iv) VALUES (?, ?, ?, ?) ON CONFLICT(id) DO NOTHING").bind(KEY_ID, keys.publicKey, sealed.ciphertext, sealed.iv).run();
  // Two first calls at once: the row that won counts.
  return vapidKeys(env);
}

export interface SubscriptionInput {
  endpoint?: unknown;
  keys?: { p256dh?: unknown; auth?: unknown };
  label?: unknown;
}

export async function subscribe(env: Env, caller: Caller, input: SubscriptionInput): Promise<{ id: string }> {
  const endpoint = typeof input.endpoint === "string" ? input.endpoint.trim() : "";
  const p256dh = typeof input.keys?.p256dh === "string" ? input.keys.p256dh.trim() : "";
  const auth = typeof input.keys?.auth === "string" ? input.keys.auth.trim() : "";
  if (!allowedEndpoint(endpoint) || endpoint.length > 1_000) throw new PushError("Diese Adresse gehört zu keinem bekannten Push-Dienst.");
  if (!/^[A-Za-z0-9_-]{80,100}$/.test(p256dh) || !/^[A-Za-z0-9_-]{16,32}$/.test(auth)) throw new PushError("Die Schlüssel des Browsers sind unvollständig.");
  const label = typeof input.label === "string" ? input.label.trim().slice(0, 80) || null : null;
  const id = crypto.randomUUID();
  await env.DB.prepare(
    `INSERT INTO push_subscriptions (id, tenant_id, actor, endpoint, p256dh, auth, label) VALUES (?, ?, ?, ?, ?, ?, ?)
     ON CONFLICT(tenant_id, endpoint) DO UPDATE SET actor = excluded.actor, p256dh = excluded.p256dh, auth = excluded.auth, label = excluded.label, failures = 0`,
  ).bind(id, caller.tenantId, caller.actor, endpoint, p256dh, auth, label).run();
  const row = await env.DB.prepare("SELECT id FROM push_subscriptions WHERE tenant_id = ? AND endpoint = ?").bind(caller.tenantId, endpoint).first<{ id: string }>();
  return { id: row?.id ?? id };
}

export async function unsubscribe(env: Env, caller: Caller, endpoint: unknown): Promise<{ removed: number }> {
  if (typeof endpoint !== "string") throw new PushError("endpoint fehlt.");
  const result = await env.DB.prepare("DELETE FROM push_subscriptions WHERE tenant_id = ? AND endpoint = ?").bind(caller.tenantId, endpoint).run();
  return { removed: result.meta.changes ?? 0 };
}

export async function listSubscriptions(env: Env, tenantId: string): Promise<{ id: string; label: string | null; actor: string; createdAt: number; lastOkAt: number | null; failures: number }[]> {
  const { results } = await env.DB.prepare("SELECT id, label, actor, created_at, last_ok_at, failures FROM push_subscriptions WHERE tenant_id = ? ORDER BY created_at")
    .bind(tenantId).all<{ id: string; label: string | null; actor: string; created_at: number; last_ok_at: number | null; failures: number }>();
  return results.map((row) => ({ id: row.id, label: row.label, actor: row.actor, createdAt: row.created_at, lastOkAt: row.last_ok_at, failures: row.failures }));
}

/** What the service worker shows. `answer` makes the notification's button answer the question with the recommendation. */
export interface PushMessage {
  title: string;
  body: string;
  url: string;
  tag: string;
  answer?: { cardId: string; label: string; value: string };
  /** The buttons of an approval: each answers the card with its value (at most two fit a notification). */
  choices?: { cardId: string; label: string; value: string }[];
}

export function cardMessage(card: InboxCard): PushMessage {
  const where = card.projectName ? `${card.projectName}: ` : "";
  const lead = { question: "Frage", approval: "Freigabe", acceptance: "Abnahme", waiting: "Wartet auf dich", stuck: "Hängt" }[card.kind];
  const recommended = card.kind === "question" && card.recommendation && card.options.includes(card.recommendation) ? card.recommendation : null;
  const body = [card.question, card.recommendation ? `Empfehlung: ${card.recommendation}` : null, card.consequence].filter(Boolean).join("\n");
  return {
    title: `${lead} · ${where}${card.subject}`.slice(0, 120),
    body: body.slice(0, 400),
    url: card.href,
    tag: card.id,
    ...(recommended ? { answer: { cardId: card.id, label: recommended, value: recommended } } : {}),
    ...(card.kind === "approval" ? { choices: card.options.slice(0, 2).map((option) => ({ cardId: card.id, label: option, value: option })) } : {}),
  };
}

function summaryMessage(cards: InboxCard[]): PushMessage {
  const projects = [...new Set(cards.map((card) => card.projectName).filter(Boolean))];
  return {
    title: `${cards.length} neue Entscheidungen warten auf dich`,
    body: [projects.length ? projects.join(", ") : null, ...cards.slice(0, 4).map((card) => `• ${card.subject}`)].filter(Boolean).join("\n").slice(0, 400),
    url: "/",
    tag: "inbox",
  };
}

type Row = PushTarget & { id: string; failures: number };

async function deliver(env: Env, tenantId: string, messages: PushMessage[], fetcher?: typeof fetch): Promise<number> {
  if (!messages.length) return 0;
  const keys = await vapidKeys(env);
  if (!keys) return 0;
  const { results: targets } = await env.DB.prepare("SELECT id, endpoint, p256dh, auth, failures FROM push_subscriptions WHERE tenant_id = ?").bind(tenantId).all<Row>();
  let sent = 0;
  for (const target of targets) {
    let failed = false;
    for (const message of messages) {
      const result = await sendPush(target, message, keys, { subject: SUBJECT, ...(fetcher ? { fetcher } : {}) }).catch((error: unknown) => {
        console.error("[push] send failed", error instanceof Error ? error.message : error);
        return { ok: false as const, status: 0, gone: false };
      });
      if (result.ok) {
        sent += 1;
        continue;
      }
      failed = true;
      if (result.gone || target.failures + 1 >= MAX_FAILURES) {
        await env.DB.prepare("DELETE FROM push_subscriptions WHERE tenant_id = ? AND id = ?").bind(tenantId, target.id).run();
        break;
      }
    }
    await env.DB.prepare(failed ? "UPDATE push_subscriptions SET failures = failures + 1 WHERE tenant_id = ? AND id = ?" : "UPDATE push_subscriptions SET failures = 0, last_ok_at = unixepoch() WHERE tenant_id = ? AND id = ?")
      .bind(tenantId, target.id).run();
  }
  return sent;
}

async function hasTargets(env: Env, tenantId: string): Promise<boolean> {
  return Boolean(await env.DB.prepare("SELECT 1 AS one FROM push_subscriptions WHERE tenant_id = ? LIMIT 1").bind(tenantId).first());
}

/** Announces the cards that are new since the last call. Returns how many cards were new. */
export async function notifyOwner(env: Env, tenantId: string, options: { fetcher?: typeof fetch } = {}): Promise<number> {
  if (!(await hasTargets(env, tenantId))) return 0;
  const cards = await ownerInbox(env, tenantId);
  if (!cards.length) return 0;
  const { results } = await env.DB.prepare(`SELECT card_id FROM push_sent WHERE tenant_id = ? AND card_id IN (${cards.map(() => "?").join(", ")})`)
    .bind(tenantId, ...cards.map((card) => card.id)).all<{ card_id: string }>();
  const known = new Set(results.map((row) => row.card_id));
  const fresh = cards.filter((card) => !known.has(card.id));
  if (!fresh.length) return 0;
  // Remember first: a second tick while this one sends must not ring again.
  await env.DB.batch(fresh.map((card) => env.DB.prepare("INSERT INTO push_sent (tenant_id, card_id) VALUES (?, ?) ON CONFLICT DO NOTHING").bind(tenantId, card.id)));
  await deliver(env, tenantId, fresh.length > SINGLE_LIMIT ? [summaryMessage(fresh)] : fresh.map(cardMessage), options.fetcher);
  return fresh.length;
}

/** The local calendar day and hour of the owner. */
export function localClock(now: Date): { day: string; hour: number } {
  const parts = Object.fromEntries(new Intl.DateTimeFormat("en-CA", { timeZone: REPORT_ZONE, year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", hourCycle: "h23" }).formatToParts(now).map((part) => [part.type, part.value]));
  return { day: `${parts.year}-${parts.month}-${parts.day}`, hour: Number(parts.hour) };
}

/** Per project with a goal, in the owner's order: where the current milestone stands (PL7). */
async function goalLines(env: Env, tenantId: string): Promise<string[]> {
  const { results } = await env.DB.prepare("SELECT id, name FROM projects WHERE tenant_id = ? AND status = 'active' AND goal_sha IS NOT NULL ORDER BY COALESCE(rank, 999), name LIMIT 6")
    .bind(tenantId).all<{ id: string; name: string }>();
  const lines: string[] = [];
  for (const project of results) {
    const progress = await goalProgress(env, tenantId, project.id).catch(() => null);
    const current = progress?.milestones.find((milestone) => milestone.id === progress.current);
    if (current) lines.push(`${project.name} ${current.id}: ${current.met} von ${current.criteria.length} Kriterien`);
  }
  return lines;
}

/** The morning report: once a day after REPORT_HOUR, what waits, what got done in the last day, what runs. */
export async function dailyReport(env: Env, tenantId: string, now = new Date(), options: { fetcher?: typeof fetch } = {}): Promise<boolean> {
  const { day, hour } = localClock(now);
  if (hour < REPORT_HOUR || !(await hasTargets(env, tenantId))) return false;
  const claimed = await env.DB.prepare("INSERT INTO push_sent (tenant_id, card_id) VALUES (?, ?) ON CONFLICT DO NOTHING").bind(tenantId, `report:${day}`).run();
  if (!claimed.meta.changes) return false;
  const since = Math.floor(now.getTime() / 1000) - 24 * 3600;
  const [cards, done, running] = await Promise.all([
    ownerInbox(env, tenantId),
    env.DB.prepare("SELECT COUNT(*) AS n FROM tasks WHERE tenant_id = ? AND kind IN ('task', 'story') AND status = 'done' AND updated_at >= ?").bind(tenantId, since).first<{ n: number }>(),
    env.DB.prepare("SELECT COUNT(*) AS n FROM workflow_runs WHERE tenant_id = ? AND status = 'running'").bind(tenantId).first<{ n: number }>(),
  ]);
  const lines = [
    `${done?.n ?? 0} Tickets seit gestern fertig, ${running?.n ?? 0} Abläufe laufen.`,
    ...(await goalLines(env, tenantId)),
    cards.length ? `${cards.length} ${cards.length === 1 ? "Entscheidung wartet" : "Entscheidungen warten"} auf dich:` : "Nichts wartet auf dich.",
    ...cards.slice(0, 3).map((card) => `• ${card.projectName ? `${card.projectName}: ` : ""}${card.subject}`),
  ];
  await deliver(env, tenantId, [{ title: "Guten Morgen: der Tagesbericht", body: lines.join("\n").slice(0, 700), url: "/", tag: `report:${day}` }], options.fetcher);
  // Old marks go; a card that waits longer than this would be announced again, which is fine.
  await env.DB.prepare("DELETE FROM push_sent WHERE tenant_id = ? AND sent_at < ?").bind(tenantId, since - 29 * 24 * 3600).run();
  return true;
}

/** The clock's part (maintenance.ts and the Node host's sweep): new cards and the daily report for every tenant with a browser. */
export async function pushTick(env: Env, now = new Date()): Promise<number> {
  if (!keyStoreConfigured(env)) return 0;
  const { results } = await env.DB.prepare("SELECT DISTINCT tenant_id FROM push_subscriptions").all<{ tenant_id: string }>();
  let fresh = 0;
  for (const { tenant_id: tenantId } of results) {
    fresh += await notifyOwner(env, tenantId).catch((error: unknown) => {
      console.error("[push] inbox not announced", error instanceof Error ? error.message : error);
      return 0;
    });
    await dailyReport(env, tenantId, now).catch((error: unknown) => console.error("[push] daily report failed", error instanceof Error ? error.message : error));
  }
  return fresh;
}

/** A test message to every browser, from the office's settings. */
export async function testPush(env: Env, tenantId: string, fetcher?: typeof fetch): Promise<number> {
  if (!(await vapidKeys(env))) throw new PushError("Die Schlüsselablage ist nicht eingerichtet (PROVIDER_KEYS_SECRET fehlt).", 503);
  return deliver(env, tenantId, [{ title: "Benachrichtigungen sind an", body: "So erreicht dich das Office, wenn etwas auf dich wartet.", url: "/settings/notifications", tag: "test" }], fetcher);
}

/** One tap on a notification: the recommended answer to an open question, or the yes or no to an approval. */
export async function answerCard(env: Env, caller: Caller, cardId: unknown, answer: unknown): Promise<{ open: number; ok?: boolean; outcome?: string }> {
  const approval = typeof cardId === "string" ? cardId.match(/^a:([\w-]{1,64})$/) : null;
  if (approval) {
    const said = typeof answer === "string" ? answer.trim() : "";
    if (!(APPROVAL_ANSWERS as readonly string[]).includes(said)) throw new PushError("Eine Freigabe wird erteilt oder abgelehnt.");
    // Loaded here: the decision reaches the tool registry and the workflow engine.
    const { decideApproval } = await import("../approval-decision.ts");
    const decided = await decideApproval(env, caller, approval[1] ?? "", said === APPROVAL_ANSWERS[0]);
    if (decided.status !== 200) throw new PushError(decided.error, decided.status);
    const left = await env.DB.prepare("SELECT COUNT(*) AS n FROM approvals WHERE tenant_id = ? AND status = 'pending' AND (expires_at IS NULL OR expires_at > unixepoch())").bind(caller.tenantId).first<{ n: number }>();
    return { open: left?.n ?? 0, ok: decided.approved ? decided.ok : true, outcome: decided.outcome.slice(0, 300) };
  }
  const match = typeof cardId === "string" ? cardId.match(/^q:([0-9a-f-]{36})$/) : null;
  if (!match || typeof answer !== "string" || !answer.trim()) throw new PushError("Nur eine offene Frage lässt sich so beantworten.");
  const question = await env.DB.prepare("SELECT initiative_id, kind, options, answer FROM owner_questions WHERE tenant_id = ? AND id = ?")
    .bind(caller.tenantId, match[1]).first<{ initiative_id: string; kind: string | null; options: string | null; answer: string | null }>();
  if (!question) throw new PushError("Die Frage gibt es nicht.", 404);
  if (question.answer !== null) throw new PushError("Die Frage ist schon beantwortet.", 409);
  const card = (await ownerInbox(env, caller.tenantId)).find((entry) => entry.id === cardId);
  if (card?.options.length && !card.options.includes(answer.trim())) throw new PushError("Diese Antwort steht nicht zur Wahl.");
  return { open: await answerOwnerQuestions(env, caller, question.initiative_id, [{ id: match[1] ?? "", answer }]) };
}
