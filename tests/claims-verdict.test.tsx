import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, describe, expect, it, vi } from "vitest";
import { TaskClaims } from "../apps/office/src/features/agents/ui/board/TaskClaims";
import type { Env } from "../apps/api/src/env.ts";
import { finishTaskRun, parseReviewResult, verdictWithClaims } from "../apps/api/src/runtime/task-outcome.ts";
import { ReworkBlock } from "../apps/office/src/features/quality/ui/ReworkBlock";
import { rework, type Rework } from "../apps/api/src/evaluation/rework.ts";
import { type Claim, claimsGap, claimsOf, claimsReviewRule, judgeClaims, readAnswers, reworkOrder, saveClaims, type ClaimInput } from "../apps/api/src/work/claims.ts";
import { stepFinished } from "../apps/api/src/workflow/engine.ts";
import { apiHarness } from "./_helpers/api-env.ts";

/**
 * Hardening plan H5b: QA answers every claim of a ticket's contract with its proof. A pass is a pass only when every
 * claim is shown; a claim that is open holds the merge and is named. A ticket without a contract is judged as before.
 */
afterEach(() => vi.unstubAllGlobals());

const HEAD = "5885f9994521de09bbf6d85d5d50513a3a6b8092";
const BRANCH = "agent/login";
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status });
const CLAIMS: ClaimInput[] = [
  { when: "die Anmeldung mit richtigem Passwort abgeschickt wird", then: "landet der Nutzer auf /app", evidence: "test", with: "tests/login.test.ts" },
  { when: "das Passwort falsch ist", then: "antwortet /api/login mit 401", evidence: "response", with: "POST /api/login" },
];

function setup() {
  const chats: string[] = [];
  const agents = { get: () => ({ chat: async (input: { text?: string }) => (chats.push(input.text ?? ""), { accepted: true }), stop: async () => undefined }) };
  const h = apiHarness({ AGENTS: agents, AGENT_GITHUB_TOKEN: "test-token" });
  const calls: { method: string; url: string }[] = [];
  vi.stubGlobal("fetch", vi.fn(async (input: string | URL, init?: RequestInit) => {
    const url = String(input);
    calls.push({ method: init?.method ?? "GET", url });
    if (url.includes("/pulls?state=open")) return json([{ number: 7, head: { sha: HEAD, ref: BRANCH }, base: { ref: "main" } }]);
    if (url.includes("/pulls/7/files")) return json([{ filename: "src/login.ts" }]);
    if (url.endsWith("/pulls/7/merge")) return json({ sha: "abcdef1234567890", merged: true });
    if (url.includes("/issues/")) return json({});
    return json({ message: "Not Found" }, 404);
  }));
  return { ...h, calls, chats };
}

/** A ticket at "max" whose code is done and whose QA runs; with or without a contract. */
async function inQa(h: ReturnType<typeof setup>, claims: ClaimInput[] = CLAIMS) {
  await h.db.prepare("INSERT INTO projects (id, tenant_id, name, repo, status, default_branch, write_mode) VALUES ('mnp', 'owner', 'Mein neues Projekt', 'devUgur/mein-neues-projekt', 'active', 'main', 'pr-only')").run();
  await h.db.prepare("INSERT INTO project_policies (tenant_id, project_id, level) VALUES ('owner', 'mnp', 'max')").run();
  const created = (await h.request("/api/tasks", { method: "POST", body: { title: "Login", description: "Anmeldung", projectId: "mnp", acceptanceCriteria: "- Login klappt" } })).body as { id: string };
  if (claims.length) await saveClaims(h.db, "owner", created.id, claims);
  await h.request(`/api/tasks/${created.id}`, { method: "PATCH", body: { status: "ready" } });
  await h.request(`/api/tasks/${created.id}/delivery`, { method: "POST" });
  const step = () => h.db.prepare("SELECT step, thread_id FROM workflow_steps WHERE status IN ('running', 'waiting_approval') ORDER BY started_at DESC, id DESC").first<{ step: string; thread_id: string }>();
  const implement = (await step())!;
  await h.db.prepare("INSERT INTO approvals (id, tenant_id, agent_id, thread_id, action, details, status) VALUES ('pr', 'owner', 'developer', ?, 'repo_open_pull_request', ?, 'approved')")
    .bind(implement.thread_id, JSON.stringify({ args: { branch: BRANCH } })).run();
  await h.db.prepare("INSERT INTO events (tenant_id, thread_id, type, data) VALUES ('owner', ?, 'code_verified', ?)").bind(implement.thread_id, JSON.stringify({ way: "node", state: "passed", ref: BRANCH, commit: HEAD })).run();
  await stepFinished(h.env as Env, { tenantId: "owner", threadId: implement.thread_id, outcome: "done", output: "PR #7\nÜbergabe:\n- PR #7" });
  const qa = (await step())!;
  expect(qa.step).toBe("qa");
  // What the reviewer read in its run: the whole diff and a green run of the head.
  const event = (type: string, data: unknown) => h.db.prepare("INSERT INTO events (tenant_id, thread_id, type, data) VALUES ('owner', ?, ?, ?)").bind(qa.thread_id, type, JSON.stringify(data)).run();
  await event("tool_result", { tool: "repo_read_pull_request", ok: true, preview: JSON.stringify({ truncated: false, head: { sha: HEAD }, files: [{ patch: "+x", patchTruncated: false }] }) });
  await event("code_verified", { way: "node", state: "passed", commit: HEAD });
  const answer = (result: Record<string, unknown>) =>
    finishTaskRun(h.env as Env, { tenantId: "owner", threadId: qa.thread_id, agentId: "reviewer", projectId: "mnp", taskId: created.id }, "done", JSON.stringify({ summary: "geprüft", findings: [], evidence: ["code_verify: passed"], ...result }));
  const review = () => h.db.prepare("SELECT verdict, summary, findings FROM task_reviews WHERE task_id = ? ORDER BY created_at DESC, id DESC").bind(created.id).first<{ verdict: string; summary: string; findings: string }>();
  const run = () => h.db.prepare("SELECT status, note FROM workflow_runs WHERE task_id = ?").bind(created.id).first<{ status: string; note: string | null }>();
  const merged = () => h.calls.some((call) => call.url.endsWith("/pulls/7/merge"));
  /** The developer's next round is done and QA runs again; answers that review. */
  const nextRound = async (result: Record<string, unknown>) => {
    const implement = (await step())!;
    expect(implement.step).toBe("implement");
    await h.db.prepare("INSERT INTO events (tenant_id, thread_id, type, data) VALUES ('owner', ?, 'code_verified', ?)").bind(implement.thread_id, JSON.stringify({ way: "node", state: "passed", ref: BRANCH, commit: HEAD })).run();
    await stepFinished(h.env as Env, { tenantId: "owner", threadId: implement.thread_id, outcome: "done", output: "PR #7\nÜbergabe:\n- PR #7" });
    const again = (await step())!;
    expect(again.step).toBe("qa");
    await h.db.prepare("INSERT INTO events (tenant_id, thread_id, type, data) VALUES ('owner', ?, 'tool_result', ?)").bind(again.thread_id, JSON.stringify({ tool: "repo_read_pull_request", ok: true, preview: JSON.stringify({ truncated: false, head: { sha: HEAD }, files: [{ patch: "+x", patchTruncated: false }] }) })).run();
    await h.db.prepare("INSERT INTO events (tenant_id, thread_id, type, data) VALUES ('owner', ?, 'code_verified', ?)").bind(again.thread_id, JSON.stringify({ way: "node", state: "passed", commit: HEAD })).run();
    await finishTaskRun(h.env as Env, { tenantId: "owner", threadId: again.thread_id, agentId: "reviewer", projectId: "mnp", taskId: created.id }, "done", JSON.stringify({ summary: "geprüft", findings: [], evidence: ["code_verify: passed"], ...result }));
  };
  return { taskId: created.id, answer, review, run, merged, nextRound, qaPrompt: h.chats.at(-1) ?? "" };
}

const shown = (key: string, proof = "tests/login.test.ts grün im Lauf auf 5885f99") => ({ key, state: "passed", proof });

describe("QA's answer to each claim", () => {
  it("reads only clear answers, and holds them against the contract", () => {
    const answers = readAnswers([shown("a1"), { key: "A2", state: "passed", proof: " " }, { key: "A3", state: "maybe" }, { key: "B1", state: "passed", proof: "x" }, "A4", { key: "A5", state: "unverifiable", proof: "kein Browser" }]);
    expect(answers.map((answer) => [answer.key, answer.state])).toEqual([["A1", "passed"], ["A2", "passed"], ["A5", "unverifiable"]]);
    const judged = judgeClaims([{ key: "A1" }, { key: "A2" }, { key: "A3" }, { key: "A5" }], answers);
    // "passed" without a proof and an unanswered claim are open.
    expect(judged.claims.map((claim) => claim.state)).toEqual(["passed", "open", "open", "unverifiable"]);
    expect(judged.unproven.map((claim) => claim.key)).toEqual(["A2", "A3", "A5"]);
    expect(readAnswers("A1 passed")).toEqual([]);
    expect(parseReviewResult('{"verdict":"pass","claims":[{"key":"A1","state":"failed","proof":"401 fehlt"}]}').claims).toEqual([{ key: "A1", state: "failed", proof: "401 fehlt" }]);
  });

  it("turns a pass with a failed claim into rework and one with an open claim into Ugur's call", () => {
    const pass = parseReviewResult('{"verdict":"pass","summary":"ok","findings":["Nebenbefund"]}');
    const failed = verdictWithClaims(pass, judgeClaims([{ key: "A1" }, { key: "A2" }], readAnswers([shown("A1"), { key: "A2", state: "failed", proof: "liefert 200" }])));
    expect(failed).toMatchObject({ verdict: "changes_requested", findings: ["A2 nicht erfüllt: liefert 200", "Nebenbefund"] });
    const open = verdictWithClaims(pass, judgeClaims([{ key: "A1" }, { key: "A2" }], readAnswers([shown("A1")])));
    expect(open.verdict).toBe("needs_human");
    expect(open.summary).toContain("A2 (offen)");
    expect(verdictWithClaims(pass, judgeClaims([{ key: "A1" }], readAnswers([shown("A1")]))).verdict).toBe("pass");
    // Another verdict is QA's own and stays.
    const back = parseReviewResult('{"verdict":"changes_requested","summary":"Fehler"}');
    expect(verdictWithClaims(back, judgeClaims([{ key: "A1" }], []))).toBe(back);
  });

  it("names what is not shown, and tells QA how to answer", () => {
    expect(claimsGap([{ key: "A1", state: "passed" }])).toBeNull();
    expect(claimsGap([])).toBeNull();
    expect(claimsGap([{ key: "A1", state: "passed" }, { key: "A2", state: "open" }])).toBe("Eine Prüfaussage ist nicht belegt: A2 (offen).");
    expect(claimsGap([{ key: "A1", state: "unverifiable" }, { key: "A2", state: "failed" }])).toBe("2 Prüfaussagen sind nicht belegt: A1 (nicht prüfbar), A2 (nicht erfüllt).");
    expect(claimsReviewRule([])).toBe("");
  });
});

describe("a review of a ticket with a contract", () => {
  it("merges when every claim is shown, and keeps each proof at its claim", async () => {
    const h = setup();
    const t = await inQa(h);
    expect(t.qaPrompt).toContain("A1 WENN die Anmeldung");
    expect(t.qaPrompt).toContain('Beantworte jede Prüfaussage (A1, A2) einzeln im Feld "claims"');
    await t.answer({ verdict: "pass", claims: [shown("A1"), shown("A2", "POST /api/login mit falschem Passwort: 401 in tests/api.test.ts")] });
    expect((await t.review())?.verdict).toBe("pass");
    expect(t.merged()).toBe(true);
    const claims = await claimsOf(h.db, "owner", t.taskId);
    expect(claims.map((claim) => [claim.key, claim.state, claim.proof])).toEqual([
      ["A1", "passed", "tests/login.test.ts grün im Lauf auf 5885f99"],
      ["A2", "passed", "POST /api/login mit falschem Passwort: 401 in tests/api.test.ts"],
    ]);
    expect(claims.every((claim) => typeof claim.checkedAt === "number")).toBe(true);
    const listed = (await h.request(`/api/tasks?project=mnp`)).body as { id: string; claims: { state: string }[] }[];
    expect(listed.find((task) => task.id === t.taskId)?.claims.map((claim) => claim.state)).toEqual(["passed", "passed"]);
  });

  it("does not merge while a claim is open, and names it to Ugur", async () => {
    const h = setup();
    const t = await inQa(h);
    await t.answer({ verdict: "pass", claims: [shown("A1"), { key: "A2", state: "unverifiable", proof: "Die Adresse ist im Lauf nicht erreichbar." }] });
    expect(await t.review()).toMatchObject({ verdict: "needs_human", summary: expect.stringContaining("Nicht jede Prüfaussage ist belegt: A2 (nicht prüfbar).") });
    expect(t.merged()).toBe(false);
    const run = await t.run();
    expect(run?.status).toBe("waiting_owner");
    expect(run?.note).toContain("A2 (nicht prüfbar)");
    expect((await claimsOf(h.db, "owner", t.taskId)).map((claim) => claim.state)).toEqual(["passed", "unverifiable"]);
  });

  it("treats a pass without the claims as nothing shown", async () => {
    const h = setup();
    const t = await inQa(h);
    await t.answer({ verdict: "pass" });
    expect((await t.review())?.summary).toContain("A1 (offen), A2 (offen)");
    expect(t.merged()).toBe(false);
  });

  it("sends the work back when QA calls a claim failed, whatever the verdict says", async () => {
    const h = setup();
    const t = await inQa(h);
    const before = h.chats.length;
    await t.answer({ verdict: "pass", claims: [shown("A1"), { key: "A2", state: "failed", proof: "/api/login antwortet mit 200" }] });
    expect(await t.review()).toMatchObject({ verdict: "changes_requested", findings: expect.stringContaining("A2 nicht erfüllt: /api/login antwortet mit 200") });
    expect(t.merged()).toBe(false);
    // The developer's next round reads the claim by its key.
    expect(h.chats.length).toBe(before + 1);
    const order = h.chats.at(-1) ?? "";
    expect(order).toContain("Dein Auftrag dieser Runde: die nicht erfüllte Prüfaussage.");
    expect(order).toContain("- A2 WENN das Passwort falsch ist, DANN antwortet /api/login mit 401 (Beleg: Antwort – POST /api/login)\n  Befund der QA: /api/login antwortet mit 200");
    expect(order).toContain("Schon belegt, das muss so bleiben: A1.");
    // The finding the platform wrote for the claim is not told twice.
    expect(order).not.toContain("A2 nicht erfüllt");
    expect((await claimsOf(h.db, "owner", t.taskId)).map((claim) => [claim.state, claim.failures])).toEqual([["passed", 0], ["failed", 1]]);
  });

  it("counts the rounds a claim cost, and shows them in the quality view after it passed (H5c)", async () => {
    const h = setup();
    const t = await inQa(h);
    await t.answer({ verdict: "changes_requested", summary: "401 fehlt", claims: [shown("A1"), { key: "A2", state: "failed", proof: "antwortet mit 200" }] });
    await t.nextRound({ verdict: "changes_requested", summary: "immer noch", claims: [shown("A1"), { key: "A2", state: "failed", proof: "antwortet mit 500" }] });
    expect(h.chats.at(-1)).toContain("Befund der QA: antwortet mit 500 (zum 2. Mal)");
    await t.nextRound({ verdict: "pass", claims: [shown("A1"), shown("A2", "401 in tests/api.test.ts")] });
    expect(t.merged()).toBe(true);
    expect((await claimsOf(h.db, "owner", t.taskId)).map((claim) => [claim.key, claim.state, claim.failures])).toEqual([["A1", "passed", 0], ["A2", "passed", 2]]);

    const quality = (await h.request("/api/quality?days=7")).body as { rework: Rework };
    expect(quality.rework).toMatchObject({ tickets: 1, reworked: 1, rounds: 2, meanRounds: 2 });
    expect(quality.rework.list).toMatchObject([{ taskId: t.taskId, title: "Login", rounds: 2, claims: [{ key: "A2", failures: 2, state: "passed" }] }]);
    const listed = (await h.request(`/api/tasks?project=mnp`)).body as { id: string; claims: { failures: number }[] }[];
    expect(listed.find((task) => task.id === t.taskId)?.claims.map((claim) => claim.failures)).toEqual([0, 2]);
  });

  it("judges a ticket without a contract as before", async () => {
    const h = setup();
    const t = await inQa(h, []);
    expect(t.qaPrompt).not.toContain("Prüfaussage");
    await t.answer({ verdict: "pass" });
    expect((await t.review())?.verdict).toBe("pass");
    expect(t.merged()).toBe(true);
  });

  it("holds the platform's merge on its own, also against a review that says pass", async () => {
    const h = setup();
    const t = await inQa(h);
    const qa = await h.db.prepare("SELECT thread_id FROM workflow_steps WHERE step = 'qa'").first<{ thread_id: string }>();
    await h.db.prepare("UPDATE task_reviews SET status = 'completed', verdict = 'pass', summary = 'ok' WHERE thread_id = ?").bind(qa!.thread_id).run();
    await stepFinished(h.env as Env, { tenantId: "owner", threadId: qa!.thread_id, outcome: "done", output: "{}" });
    expect(t.merged()).toBe(false);
    expect(await t.run()).toMatchObject({ status: "awaiting_acceptance", note: "Wartet auf deinen Merge: 2 Prüfaussagen sind nicht belegt: A1 (offen), A2 (offen)." });
    // Ugur's own click stays his decision.
    const accepted = await h.request(`/api/tasks/${t.taskId}/delivery/complete`, { method: "POST", headers: { "x-portal-scopes": "github:write" } });
    expect(accepted.body).toMatchObject({ merged: true });
  });
});

describe("the order of a rework round", () => {
  const claim = (key: string, state: Claim["state"], proof: string | null = null, failures = 0): Claim => ({ key, when: "x", then: "y", evidence: "test", with: "t.test.ts", state, proof, checkedAt: null, failures });

  it("is QA's findings as they are for a ticket without a failed claim", () => {
    expect(reworkOrder([], { summary: "Tippfehler", findings: '["README Zeile 3"]' })).toBe("QA hat Nacharbeit verlangt. Befund: Tippfehler\n- README Zeile 3");
    expect(reworkOrder([claim("A1", "passed", "ok")], { summary: "Stil", findings: null })).toBe("QA hat Nacharbeit verlangt. Befund: Stil");
  });

  it("names every failed claim with its finding, what stays shown and what is still open", () => {
    const order = reworkOrder(
      [claim("A1", "passed", "ok"), claim("A2", "failed", "liefert 200", 1), claim("A3", "open"), claim("A4", "failed", null, 3)],
      { summary: "Zwei Aussagen fehlen", findings: '["A2 nicht erfüllt: liefert 200","Nebenbefund im README"]' },
    );
    expect(order.split("\n")).toEqual([
      "QA hat Nacharbeit verlangt. Dein Auftrag dieser Runde: die nicht erfüllten Prüfaussagen.",
      "- A2 WENN x, DANN y (Beleg: Test – t.test.ts)",
      "  Befund der QA: liefert 200",
      "- A4 WENN x, DANN y (Beleg: Test – t.test.ts)",
      "  Befund der QA: ohne Befund (zum 3. Mal)",
      "Schon belegt, das muss so bleiben: A1.",
      "Noch nicht geprüft: A3.",
      "Nenne in der Übergabe je Aussage, womit sie jetzt zu zeigen ist.",
      "Weitere Befunde der QA: Zwei Aussagen fehlen",
      "- Nebenbefund im README",
    ]);
  });
});

describe("rework per ticket", () => {
  it("counts tickets, rounds and the claims that came back, most rework first", () => {
    const row = (taskId: string, rounds: number, at: number) => ({ taskId, title: taskId, projectId: "p", status: "done", rounds, at });
    const view = rework([row("a", 0, 3), row("b", 2, 2), row("c", 1, 1)], new Map([["b", [{ key: "A2", failures: 2, state: "passed" }]]]));
    expect(view).toMatchObject({ tickets: 3, reworked: 2, rounds: 3, meanRounds: 1 });
    expect(view.list.map((ticket) => ticket.taskId)).toEqual(["b", "c"]);
    expect(rework([], new Map())).toMatchObject({ tickets: 0, meanRounds: null, list: [] });
    const html = renderToStaticMarkup(<ReworkBlock rework={view} days={30} projects={{ p: "Projekt" }} />);
    expect(html).toContain("A2 2× (jetzt belegt)");
    expect(html).toContain("67 %");
    expect(renderToStaticMarkup(<ReworkBlock rework={rework([], new Map())} days={7} projects={{}} />)).toContain("In den letzten 7 Tagen ging kein Ticket zurück.");
  });
});

describe("the claims in the ticket", () => {
  it("show how many are shown and what QA found", () => {
    const html = renderToStaticMarkup(<TaskClaims claims={[
      { key: "A1", when: "x gilt", then: "y gilt", evidence: "test", with: "tests/a.test.ts", state: "passed", proof: "a.test.ts grün", checkedAt: 1 },
      { key: "A2", when: "p gilt", then: "q gilt", evidence: "response", with: "GET /q", state: "failed", proof: "liefert 500", checkedAt: 1, failures: 2 },
    ]} />);
    expect(html).toContain("1 von 2 belegt");
    expect(html).toContain("Befund: liefert 500");
    expect(html).toContain("nicht erfüllt");
    expect(html).toContain("2× zurückgegeben");
  });
});
