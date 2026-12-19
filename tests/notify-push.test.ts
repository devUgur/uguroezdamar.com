import { describe, expect, it } from "vitest";
import { ownerInbox, STUCK_AFTER_SECONDS } from "../apps/api/src/notify/inbox.ts";
import { cardMessage, dailyReport, localClock, notifyOwner } from "../apps/api/src/notify/push.ts";
import { allowedEndpoint, base64url, encryptPayload, generateVapidKeys, unbase64url, vapidToken } from "../apps/api/src/notify/web-push.ts";
import { apiHarness } from "./_helpers/api-env.ts";

/**
 * PL6: one inbox for everything that waits on Ugur, built from rows, and a Web Push for each new card. The push is
 * made with WebCrypto alone (VAPID, aes128gcm); the test decrypts it as a browser would.
 */
const QUESTION = "11111111-1111-4111-8111-111111111111";
const INITIATIVE = "22222222-2222-4222-8222-222222222222";

async function hkdf(salt: Uint8Array, ikm: Uint8Array, info: Uint8Array, bytes: number) {
  const key = await crypto.subtle.importKey("raw", ikm, "HKDF", false, ["deriveBits"]);
  return new Uint8Array(await crypto.subtle.deriveBits({ name: "HKDF", hash: "SHA-256", salt, info }, key, bytes * 8));
}

/** The browser's side of RFC 8291. */
async function browser() {
  const pair = (await crypto.subtle.generateKey({ name: "ECDH", namedCurve: "P-256" }, true, ["deriveBits"])) as CryptoKeyPair;
  const raw = new Uint8Array((await crypto.subtle.exportKey("raw", pair.publicKey)) as ArrayBuffer);
  const auth = crypto.getRandomValues(new Uint8Array(16));
  async function decrypt(body: Uint8Array): Promise<string> {
    const salt = body.slice(0, 16);
    const idLength = body[20] ?? 0;
    const sender = body.slice(21, 21 + idLength);
    const senderKey = await crypto.subtle.importKey("raw", sender, { name: "ECDH", namedCurve: "P-256" }, false, []);
    const shared = new Uint8Array(await crypto.subtle.deriveBits({ name: "ECDH", public: senderKey }, pair.privateKey, 256));
    const text = new TextEncoder();
    const ikm = await hkdf(auth, shared, new Uint8Array([...text.encode("WebPush: info\0"), ...raw, ...sender]), 32);
    const cek = await crypto.subtle.importKey("raw", await hkdf(salt, ikm, text.encode("Content-Encoding: aes128gcm\0"), 16), "AES-GCM", false, ["decrypt"]);
    const nonce = await hkdf(salt, ikm, text.encode("Content-Encoding: nonce\0"), 12);
    const plain = new Uint8Array(await crypto.subtle.decrypt({ name: "AES-GCM", iv: nonce }, cek, body.slice(21 + idLength)));
    expect(plain.at(-1)).toBe(2);
    return new TextDecoder().decode(plain.slice(0, -1));
  }
  return { target: { endpoint: "https://fcm.googleapis.com/fcm/send/abc", p256dh: base64url(raw), auth: base64url(auth) }, decrypt };
}

describe("Web Push without a library", () => {
  it("encrypts a payload the browser can read and signs a VAPID token for the push service", async () => {
    const { target, decrypt } = await browser();
    const sealed = await encryptPayload(target, new TextEncoder().encode('{"title":"Frage"}'));
    expect(await decrypt(sealed)).toBe('{"title":"Frage"}');

    const keys = await generateVapidKeys();
    const token = await vapidToken(keys, target.endpoint, "https://uguroezdamar.com", 1_000);
    const [header, claims, signature] = token.split(".") as [string, string, string];
    expect(JSON.parse(new TextDecoder().decode(unbase64url(claims)))).toEqual({ aud: "https://fcm.googleapis.com", exp: 1_000 + 12 * 3600, sub: "https://uguroezdamar.com" });
    const publicKey = await crypto.subtle.importKey("raw", unbase64url(keys.publicKey), { name: "ECDSA", namedCurve: "P-256" }, false, ["verify"]);
    expect(await crypto.subtle.verify({ name: "ECDSA", hash: "SHA-256" }, publicKey, unbase64url(signature), new TextEncoder().encode(`${header}.${claims}`))).toBe(true);
  });

  it("posts only to the push services browsers use", () => {
    expect(allowedEndpoint("https://fcm.googleapis.com/fcm/send/x")).toBe(true);
    expect(allowedEndpoint("https://web.push.apple.com/abc")).toBe(true);
    expect(allowedEndpoint("https://updates.push.services.mozilla.com/wpush/v2/x")).toBe(true);
    expect(allowedEndpoint("http://fcm.googleapis.com/x")).toBe(false);
    expect(allowedEndpoint("https://evil.example/fcm.googleapis.com")).toBe(false);
    expect(allowedEndpoint("https://fcm.googleapis.com.evil.example/x")).toBe(false);
  });
});

async function setup() {
  const posts: { url: string; body: Uint8Array }[] = [];
  const fetcher = (async (url: string, init: RequestInit) => {
    posts.push({ url, body: init.body as Uint8Array });
    return new Response(null, { status: 201 });
  }) as unknown as typeof fetch;
  // Answering the last question runs the step again, which talks to an agent.
  const agents = { get: () => ({ chat: async () => ({ accepted: true }), stop: async () => undefined }) };
  const h = apiHarness({ PROVIDER_KEYS_SECRET: "test-secret-for-the-key-store-0123456789", AGENTS: agents });
  await h.db.exec(`
    INSERT INTO projects (id, tenant_id, name, repo, status, default_branch, write_mode, visibility) VALUES ('shop', 'owner', 'Shop', 'devUgur/shop', 'active', 'main', 'pr-only', 'private');
    INSERT INTO tasks (id, tenant_id, project_id, title, status, kind) VALUES ('${INITIATIVE}', 'owner', 'shop', 'Bezahlung', 'in_progress', 'initiative');
    INSERT INTO workflow_runs (id, tenant_id, task_id, project_id, kind, status, step, started_by) VALUES ('wr', 'owner', '${INITIATIVE}', 'shop', 'planning', 'waiting_owner', 'plan', 'test');
    INSERT INTO tasks (id, tenant_id, project_id, title, status, kind) VALUES ('t2', 'owner', 'shop', 'Warenkorb', 'blocked', 'task');
    INSERT INTO workflow_runs (id, tenant_id, task_id, project_id, kind, status, step, started_by, note) VALUES ('wd', 'owner', 't2', 'shop', 'delivery', 'waiting_owner', 'implement', 'test', 'Rundenbudget verbraucht: nicht prüfbar fertig')
  `);
  await h.db.prepare("INSERT INTO owner_questions (id, tenant_id, initiative_id, question, why, proposal, kind, options, asked_by) VALUES (?, 'owner', ?, ?, ?, ?, 'choice', ?, 'product-owner')")
    .bind(QUESTION, INITIATIVE, "Stripe oder PayPal?", "Stripe hat die bessere API; PayPal kennen mehr Kunden.", "Stripe", JSON.stringify(["Stripe", "PayPal"])).run();
  return { ...h, posts, fetcher };
}

describe("the decision inbox (PL6)", () => {
  it("builds cards from rows: the question with options and recommendation, the stuck ticket, but not the run that only waits for answers", async () => {
    const h = await setup();
    const cards = await ownerInbox(h.env, "owner");
    expect(cards.map((card) => card.kind)).toEqual(["question", "waiting"]);
    expect(cards[0]).toMatchObject({ id: `q:${QUESTION}`, subject: "Bezahlung", options: ["Stripe", "PayPal"], recommendation: "Stripe", projectName: "Shop", href: `/?project=shop&select=initiative:${INITIATIVE}` });
    expect(cards[1]).toMatchObject({ subject: "Warenkorb", question: "Rundenbudget verbraucht: nicht prüfbar fertig", href: "/?project=shop&select=task:t2" });
    expect(cardMessage(cards[0]!)).toMatchObject({ title: "Frage · Shop: Bezahlung", answer: { cardId: `q:${QUESTION}`, value: "Stripe" } });
    expect(cardMessage(cards[1]!).answer).toBeUndefined();
    expect((await h.request("/api/inbox")).body).toHaveLength(2);
  });

  it("makes a card of what should have gone on by itself: a closing that waits on CI for hours, a delivery given up on", async () => {
    const h = await setup();
    const insert = (id: string, age: number) => h.db.prepare("INSERT INTO trace_rules (tenant_id, task_id, project_id, rule, ref, ci_sha, state, actor, created_at) VALUES ('owner', 't2', 'shop', 'R4', ?, ?, 'pending', 'devUgur', unixepoch() - ?)").bind(id, id.padEnd(40, "0"), age).run();
    // Half an hour is CI at work.
    await insert("11", 1800);
    expect((await ownerInbox(h.env, "owner")).map((card) => card.kind)).toEqual(["question", "waiting"]);
    await insert("12", STUCK_AFTER_SECONDS + 3 * 86_400);
    await h.db.prepare("INSERT INTO github_inbox (delivery_id, event, repo, state, payload, received_at) VALUES ('d1', 'check_suite', 'devugur/shop', 'dead', '{}', unixepoch() - 60)").run();
    const stuck = (await ownerInbox(h.env, "owner")).filter((card) => card.kind === "stuck");
    expect(stuck).toHaveLength(2);
    expect(stuck[0]).toMatchObject({ id: expect.stringMatching(/^s:ci:shop:\d+$/), projectName: "Shop", subject: "Warenkorb", question: "Der Abschluss wartet seit 3 Tagen auf die CI des gemergten Commits.", href: "/?project=shop" });
    expect(stuck[1]).toMatchObject({ subject: "Zustellung von GitHub (check_suite)", projectName: "Shop" });
    expect(cardMessage(stuck[0]!).title).toBe("Hängt · Shop: Warenkorb");
    // Settled: the card is gone.
    await h.db.exec("UPDATE trace_rules SET state = 'applied'; UPDATE github_inbox SET state = 'processed'");
    expect((await ownerInbox(h.env, "owner")).filter((card) => card.kind === "stuck")).toEqual([]);
  });

  it("pushes each new card once to every browser, and one tap answers the question with the recommendation", async () => {
    const h = await setup();
    const { target, decrypt } = await browser();
    expect((await h.request("/api/push/subscriptions", { method: "POST", body: { endpoint: "https://evil.example/x", keys: { p256dh: target.p256dh, auth: target.auth } } })).status).toBe(400);
    expect((await h.request("/api/push/subscriptions", { method: "POST", body: { ...target, keys: { p256dh: target.p256dh, auth: target.auth } } })).status).toBe(201);
    expect(((await h.request("/api/push")).body as { publicKey: string }).publicKey).toMatch(/^[A-Za-z0-9_-]{87}$/);

    expect(await notifyOwner(h.env, "owner", { fetcher: h.fetcher })).toBe(2);
    expect(h.posts).toHaveLength(2);
    expect(JSON.parse(await decrypt(h.posts[0]!.body))).toMatchObject({ title: "Frage · Shop: Bezahlung", tag: `q:${QUESTION}` });
    // Nothing new: no second ring.
    expect(await notifyOwner(h.env, "owner", { fetcher: h.fetcher })).toBe(0);
    expect(h.posts).toHaveLength(2);

    expect((await h.request("/api/inbox/answer", { method: "POST", body: { cardId: `q:${QUESTION}`, answer: "Bitcoin" } })).status).toBe(400);
    expect((await h.request("/api/inbox/answer", { method: "POST", body: { cardId: `q:${QUESTION}`, answer: "Stripe" } })).status).toBe(200);
    expect(await h.db.one(`SELECT answer FROM owner_questions WHERE id = '${QUESTION}'`)).toEqual({ answer: "Stripe" });
    expect((await h.request("/api/inbox/answer", { method: "POST", body: { cardId: `q:${QUESTION}`, answer: "Stripe" } })).status).toBe(409);
  });

  it("drops a browser the push service gave up", async () => {
    const h = await setup();
    const { target } = await browser();
    await h.request("/api/push/subscriptions", { method: "POST", body: { endpoint: target.endpoint, keys: { p256dh: target.p256dh, auth: target.auth } } });
    await notifyOwner(h.env, "owner", { fetcher: (async () => new Response(null, { status: 410 })) as unknown as typeof fetch });
    expect(await h.db.rows("SELECT id FROM push_subscriptions")).toEqual([]);
  });

  it("sends the daily report once a day, after seven in Berlin", async () => {
    const h = await setup();
    const { target, decrypt } = await browser();
    await h.request("/api/push/subscriptions", { method: "POST", body: { endpoint: target.endpoint, keys: { p256dh: target.p256dh, auth: target.auth } } });
    expect(localClock(new Date("2026-12-08T05:30:00Z"))).toEqual({ day: "2026-12-08", hour: 6 });
    expect(await dailyReport(h.env, "owner", new Date("2026-12-08T05:30:00Z"), { fetcher: h.fetcher })).toBe(false);
    expect(await dailyReport(h.env, "owner", new Date("2026-12-08T06:05:00Z"), { fetcher: h.fetcher })).toBe(true);
    expect(await dailyReport(h.env, "owner", new Date("2026-12-08T09:00:00Z"), { fetcher: h.fetcher })).toBe(false);
    const report = JSON.parse(await decrypt(h.posts[0]!.body)) as { title: string; body: string };
    expect(report.title).toMatch(/Tagesbericht/);
    expect(report.body).toMatch(/2 Entscheidungen warten auf dich/);
  });
});
