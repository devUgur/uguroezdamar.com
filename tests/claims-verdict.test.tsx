import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, describe, expect, it, vi } from "vitest";
import { TaskClaims } from "../apps/office/src/features/agents/ui/board/TaskClaims";
import type { Env } from "../apps/api/src/env.ts";
import { finishTaskRun, parseReviewResult, verdictWithClaims } from "../apps/api/src/runtime/task-outcome.ts";
import { claimsGap, claimsOf, claimsReviewRule, judgeClaims, readAnswers, saveClaims, type ClaimInput } from "../apps/api/src/work/claims.ts";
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
  return { taskId: created.id, answer, review, run, merged, qaPrompt: h.chats.at(-1) ?? "" };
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
    expect(h.chats.at(-1)).toContain("A2 nicht erfüllt");
    expect((await claimsOf(h.db, "owner", t.taskId)).map((claim) => claim.state)).toEqual(["passed", "failed"]);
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

describe("the claims in the ticket", () => {
  it("show how many are shown and what QA found", () => {
    const html = renderToStaticMarkup(<TaskClaims claims={[
      { key: "A1", when: "x gilt", then: "y gilt", evidence: "test", with: "tests/a.test.ts", state: "passed", proof: "a.test.ts grün", checkedAt: 1 },
      { key: "A2", when: "p gilt", then: "q gilt", evidence: "response", with: "GET /q", state: "failed", proof: "liefert 500", checkedAt: 1 },
    ]} />);
    expect(html).toContain("1 von 2 belegt");
    expect(html).toContain("Befund: liefert 500");
    expect(html).toContain("nicht erfüllt");
  });
});
