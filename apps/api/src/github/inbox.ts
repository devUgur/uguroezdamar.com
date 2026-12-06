import type { Caller } from "../auth.ts";
import type { Env } from "../env.ts";
import { OWNER_TENANT } from "../tenancy.ts";
import { MANIFEST_PATH } from "../environments/manifest.ts";
import { withoutAddresses } from "../trace/refs.ts";
import { type DeliveryPayload, handleEvent } from "./events/index.ts";

/**
 * The inbox of GitHub's webhooks (ADR 0062, H1; plan section 14.3). A signed delivery is stored first, GitHub gets
 * its answer at once, and the work runs afterwards. A handler that throws leaves the delivery `failed`; the cron tries
 * again no sooner than 1, 5, 15 and 60 minutes later (it runs every 15 minutes, so in practice after 15, 15, 15 and 60)
 * and gives up as `dead`, which stays visible until the owner retries or dismisses it. A run that stops without an end
 * (a timeout, a crash) counts as an attempt too. The delivery id is the primary key and the duplicate guard; the
 * attempt number is the claim, so a run that was given up on cannot overwrite a later one. Runs on every host: only the
 * SQL port.
 */

export type InboxState = "received" | "processing" | "processed" | "ignored" | "failed" | "dead";

/** Seconds until the next attempt after the 1st, 2nd, 3rd and 4th failure; the 5th makes the delivery dead. */
export const RETRY_AFTER = [60, 300, 900, 3_600] as const;
export const MAX_ATTEMPTS = RETRY_AFTER.length + 1;
/** A delivery claimed this long ago without an end counts as a stopped run: longer than any run may take. */
const STALE_SECONDS = 600;
/** Done deliveries are kept this long (NV13); dead ones until they are dealt with. */
const KEEP_SECONDS = 14 * 86_400;
const MAX_COMMITS = 200;
const MAX_MESSAGE = 4_000;

const now = () => Math.floor(Date.now() / 1000);

type Json = Record<string, unknown>;
const object = (value: unknown): Json => (value && typeof value === "object" ? (value as Json) : {});
const pick = (value: unknown, keys: readonly string[]): Json => {
  const source = object(value);
  return Object.fromEntries(keys.filter((key) => source[key] !== undefined).map((key) => [key, source[key]]));
};
const login = (value: unknown) => (value && typeof value === "object" ? pick(value, ["login"]) : value);

/**
 * The payload as stored: only what the handlers read. No diffs, no file lists beyond PRODUCT.md and the platform
 * manifest, no e-mail addresses
 * (NV7): commit authors keep name and login, messages and pull request texts lose addresses as the mirror does.
 */
export function trimPayload(event: string, payload: Json): Json {
  const base: Json = {
    ...pick(payload, ["action"]),
    ...(payload.installation ? { installation: pick(payload.installation, ["id", "repository_selection"]) } : {}),
    ...(payload.repository ? { repository: pick(payload.repository, ["full_name"]) } : {}),
    ...(payload.sender ? { sender: login(payload.sender) } : {}),
  };
  if (event === "push") {
    const commits = Array.isArray(payload.commits) ? payload.commits.slice(0, MAX_COMMITS) : [];
    return {
      ...base,
      ...pick(payload, ["ref", "before", "after", "deleted", "forced"]),
      ...(payload.pusher ? { pusher: pick(payload.pusher, ["name"]) } : {}),
      commits: commits.map((entry) => {
        const commit = object(entry);
        const files = (list: unknown) => (Array.isArray(list) ? list.filter((path) => path === "PRODUCT.md" || path === MANIFEST_PATH) : []);
        return {
          ...pick(commit, ["id", "timestamp"]),
          message: typeof commit.message === "string" ? withoutAddresses(commit.message).slice(0, MAX_MESSAGE) : undefined,
          author: pick(commit.author, ["name", "username"]),
          added: files(commit.added),
          modified: files(commit.modified),
          removed: files(commit.removed),
        };
      }),
    };
  }
  if (event === "pull_request") {
    const pull = object(payload.pull_request);
    return {
      ...base,
      pull_request: {
        ...pick(pull, ["number", "state", "draft", "merged", "merged_at", "closed_at", "created_at", "updated_at", "merge_commit_sha", "html_url"]),
        title: typeof pull.title === "string" ? withoutAddresses(pull.title) : pull.title,
        body: typeof pull.body === "string" ? withoutAddresses(pull.body).slice(0, 20_000) : null,
        user: login(pull.user),
        merged_by: login(pull.merged_by),
        head: pick(pull.head, ["ref", "sha"]),
        base: pick(pull.base, ["ref"]),
      },
    };
  }
  if (event === "check_suite") return { ...base, check_suite: pick(payload.check_suite, ["head_sha", "status", "conclusion", "latest_check_runs_count"]) };
  if (event === "deployment" || event === "deployment_status") {
    const deployment = object(payload.deployment);
    const pr = object(deployment.payload).pr;
    return {
      ...base,
      deployment: {
        ...pick(deployment, ["id", "sha", "ref", "environment", "created_at", "updated_at"]),
        // Of the deployment's own payload only the pull request it names (E4); the rest is the workflow's business.
        ...(Number.isInteger(pr) ? { payload: { pr } } : {}),
        creator: login(deployment.creator),
      },
      ...(event === "deployment_status" ? { deployment_status: pick(payload.deployment_status, ["state", "environment_url", "log_url", "target_url", "created_at"]) } : {}),
    };
  }
  // The issue's text becomes the ticket's description (ADR 0032), so it is kept as written.
  if (event === "issues") return { ...base, issue: pick(payload.issue, ["number", "title", "body", "state", "html_url", "updated_at"]) };
  return base;
}

export interface Received {
  delivery: string;
  /** New, or the state of the delivery stored before (GitHub redelivers with the same id). */
  state: "new" | InboxState;
}

/** Stores a delivery once; a second time only reports the state it has. */
export async function receive(env: Env, delivery: string, event: string, payload: Json): Promise<Received> {
  const trimmed = trimPayload(event, payload);
  const inserted = await env.DB.prepare(
    `/* tenant:platform */ INSERT INTO github_inbox (delivery_id, event, action, installation_id, repo, payload) VALUES (?, ?, ?, ?, ?, ?)
     ON CONFLICT (delivery_id) DO NOTHING`,
  ).bind(delivery, event, typeof payload.action === "string" ? payload.action : null, typeof object(payload.installation).id === "number" ? object(payload.installation).id : null,
    typeof object(payload.repository).full_name === "string" ? String(object(payload.repository).full_name).toLowerCase() : null, JSON.stringify(trimmed)).run();
  if (inserted.meta.changes > 0) return { delivery, state: "new" };
  const row = await env.DB.prepare("/* tenant:platform */ SELECT state FROM github_inbox WHERE delivery_id = ?").bind(delivery).first<{ state: InboxState }>();
  return { delivery, state: row?.state ?? "received" };
}

interface InboxRow {
  delivery_id: string;
  event: string;
  payload: string;
  attempts: number;
}

/**
 * Takes a delivery for one worker; false when another has it or it is done. A stopped run's delivery is taken again
 * only while attempts are left; the cron gives up on it otherwise (giveUpStopped).
 */
async function claim(env: Env, delivery: string, force: boolean): Promise<boolean> {
  const result = await env.DB.prepare(
    `/* tenant:platform */ UPDATE github_inbox SET state = 'processing', started_at = ?, attempts = attempts + 1
      WHERE delivery_id = ? AND (state IN ('received', 'failed') OR (state = 'processing' AND started_at < ? AND attempts < ?) OR (? = 1 AND state = 'dead'))`,
  ).bind(now(), delivery, now() - STALE_SECONDS, MAX_ATTEMPTS, force ? 1 : 0).run();
  return result.meta.changes > 0;
}

/** Deliveries whose last attempt stopped without an end become dead, as a thrown error would make them. */
async function giveUpStopped(env: Env, at: number): Promise<number> {
  const result = await env.DB.prepare(
    `/* tenant:platform */ UPDATE github_inbox SET state = 'dead', last_error = COALESCE(last_error, 'Lauf ohne Ende abgebrochen'), next_attempt_at = NULL, finished_at = ?
      WHERE state = 'processing' AND started_at < ? AND attempts >= ?`,
  ).bind(at, at - STALE_SECONDS, MAX_ATTEMPTS).run();
  return result.meta.changes;
}

export interface Processed {
  state: InboxState;
  result?: Json;
  error?: string;
}

/** Runs a stored delivery's handler and records the outcome. `force` takes a dead one too (the owner's retry). */
export async function processDelivery(env: Env, delivery: string, force = false): Promise<Processed | null> {
  if (!(await claim(env, delivery, force))) return null;
  const row = await env.DB.prepare("/* tenant:platform */ SELECT delivery_id, event, payload, attempts FROM github_inbox WHERE delivery_id = ?").bind(delivery).first<InboxRow>();
  if (!row) return null;
  // Only the run that holds the claim records its outcome: one given up on as stopped must not overwrite a later one.
  const mine = "delivery_id = ? AND state = 'processing' AND attempts = ?";
  try {
    const outcome = await handleEvent(env, row.event, JSON.parse(row.payload) as DeliveryPayload);
    const state: InboxState = outcome.body.ignored ? "ignored" : "processed";
    await env.DB.prepare(`/* tenant:platform */ UPDATE github_inbox SET state = ?, result = ?, last_error = NULL, next_attempt_at = NULL, finished_at = ? WHERE ${mine}`)
      .bind(state, JSON.stringify(outcome.body).slice(0, 2_000), now(), delivery, row.attempts).run();
    return { state, result: outcome.body };
  } catch (error) {
    const message = (error instanceof Error ? error.message : String(error)).slice(0, 500);
    const dead = row.attempts >= MAX_ATTEMPTS;
    const wait = RETRY_AFTER[Math.min(row.attempts, RETRY_AFTER.length) - 1] ?? RETRY_AFTER[0];
    await env.DB.prepare(`/* tenant:platform */ UPDATE github_inbox SET state = ?, last_error = ?, next_attempt_at = ?, finished_at = ? WHERE ${mine}`)
      .bind(dead ? "dead" : "failed", message, dead ? null : now() + wait, now(), delivery, row.attempts).run();
    console.error("[github] delivery failed", row.event, delivery, `attempt ${row.attempts}`, message);
    return { state: dead ? "dead" : "failed", error: message };
  }
}

/**
 * The cron's share: failed deliveries whose time has come, and ones a stopped run left behind, oldest first; a stopped
 * run's last attempt makes its delivery dead. Done deliveries older than 14 days are removed. Returns how many were
 * processed.
 */
export async function retryInbox(env: Env, limit = 10): Promise<{ retried: number; purged: number; gaveUp: number }> {
  const at = now();
  const gaveUp = await giveUpStopped(env, at);
  const { results } = await env.DB.prepare(
    `/* tenant:platform */ SELECT delivery_id FROM github_inbox
      WHERE (state = 'failed' AND next_attempt_at <= ?) OR (state IN ('received', 'processing') AND COALESCE(started_at, received_at) < ?)
      ORDER BY received_at LIMIT ?`,
  ).bind(at, at - STALE_SECONDS, limit).all<{ delivery_id: string }>();
  let retried = 0;
  for (const { delivery_id } of results) if (await processDelivery(env, delivery_id)) retried += 1;
  const purged = await env.DB.prepare("/* tenant:platform */ DELETE FROM github_inbox WHERE state IN ('processed', 'ignored') AND received_at < ?").bind(at - KEEP_SECONDS).run();
  return { retried, purged: purged.meta.changes, gaveUp };
}

function json(data: unknown, status = 200): Response {
  return new Response(JSON.stringify(data), { status, headers: { "content-type": "application/json" } });
}

/**
 * GET /api/github/inbox?state=failed, GET /api/github/inbox/:delivery, POST /api/github/inbox/:delivery/retry and
 * POST /api/github/inbox/:delivery/dismiss: the platform's inbox for its owner. Dismissing gives a failed or dead
 * delivery up for good (it becomes `ignored`, with its error kept, and is removed with the done ones); the health stops
 * counting it. Deliveries carry no tenant on arrival, so only the platform owner sees them.
 */
export async function handleInbox(request: Request, env: Env, caller: Caller, path: string, url: URL): Promise<Response | null> {
  if (path !== "/api/github/inbox" && !path.startsWith("/api/github/inbox/")) return null;
  if (caller.tenantId !== OWNER_TENANT || !caller.scopes.includes("github:write")) return json({ error: "Nur der Owner der Plattform sieht den Eingang von GitHub." }, 403);
  if (path === "/api/github/inbox" && request.method === "GET") {
    const state = url.searchParams.get("state");
    const states: InboxState[] = ["received", "processing", "processed", "ignored", "failed", "dead"];
    if (state && !states.includes(state as InboxState)) return json({ error: `state: ${states.join(" | ")}` }, 400);
    const { results } = await env.DB.prepare(
      `/* tenant:platform */ SELECT delivery_id, event, action, repo, state, attempts, last_error, result, received_at, next_attempt_at, finished_at
         FROM github_inbox WHERE (? IS NULL OR state = ?) ORDER BY received_at DESC LIMIT 100`,
    ).bind(state, state).all();
    const { results: counts } = await env.DB.prepare("/* tenant:platform */ SELECT state, COUNT(*) AS n FROM github_inbox GROUP BY state").all<{ state: string; n: number }>();
    return json({ counts: Object.fromEntries(counts.map((row) => [row.state, Number(row.n)])), deliveries: results });
  }
  // One delivery with its stored payload: already cut down to what the handlers read, without addresses (NV7).
  const single = path.match(/^\/api\/github\/inbox\/([A-Za-z0-9-]{1,80})$/);
  if (single && request.method === "GET") {
    const row = await env.DB.prepare(
      `/* tenant:platform */ SELECT delivery_id, event, action, repo, state, attempts, last_error, result, payload, received_at, next_attempt_at, finished_at
         FROM github_inbox WHERE delivery_id = ?`,
    ).bind(single[1] ?? "").first<Record<string, unknown> & { payload: string }>();
    if (!row) return json({ error: "Zustellung nicht gefunden" }, 404);
    return json({ ...row, payload: JSON.parse(row.payload) as unknown });
  }
  const act = path.match(/^\/api\/github\/inbox\/([A-Za-z0-9-]{1,80})\/(retry|dismiss)$/);
  if (act && request.method === "POST") {
    const delivery = act[1] ?? "";
    const found = await env.DB.prepare("/* tenant:platform */ SELECT state FROM github_inbox WHERE delivery_id = ?").bind(delivery).first<{ state: InboxState }>();
    if (!found) return json({ error: "Zustellung nicht gefunden" }, 404);
    if (found.state !== "failed" && found.state !== "dead") return json({ error: `Die Zustellung ist ${found.state}, nicht gescheitert.` }, 409);
    if (act[2] === "dismiss") {
      const dismissed = await env.DB.prepare(
        "/* tenant:platform */ UPDATE github_inbox SET state = 'ignored', result = ?, next_attempt_at = NULL, finished_at = ? WHERE delivery_id = ? AND state IN ('failed', 'dead')",
      ).bind(JSON.stringify({ dismissed: true, by: caller.actor }), now(), delivery).run();
      return dismissed.meta.changes ? json({ delivery, state: "ignored", dismissed: true }) : json({ error: "Die Zustellung läuft gerade." }, 409);
    }
    const outcome = await processDelivery(env, delivery, true);
    return outcome ? json({ delivery, ...outcome }) : json({ error: "Die Zustellung läuft gerade." }, 409);
  }
  return json({ error: "Methode nicht erlaubt" }, 405);
}
