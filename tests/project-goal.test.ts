import { afterEach, describe, expect, it, vi } from "vitest";
import type { Env } from "../apps/api/src/env.ts";
// The engine first: it loads the tools before the work modules, as the API's entry does.
import { stepFinished } from "../apps/api/src/workflow/engine.ts";
import { goalBranch } from "../apps/api/src/projects/goal.ts";
import { goalIn, machineGoalRules, PRODUCT_SECTIONS, productTemplate } from "../apps/api/src/workflow/onboarding.ts";
import { apiHarness } from "./_helpers/api-env.ts";

/**
 * ADR 0059, Z3: a project's goal is PRODUCT.md in its repository. One step reads the repository and writes assessment
 * and draft; Ugur approves it or sends it back; on approval the platform commits the file and opens a pull request.
 */
afterEach(() => vi.unstubAllGlobals());

const PRODUCT = [
  "# Mein neues Projekt",
  "## Zweck",
  "Kunden buchen Termine ohne Anruf.",
  "## Nutzer",
  "Kleine Praxen.",
  "## Erfolgskriterien",
  "- 20 Buchungen je Woche",
  "## Nicht-Ziele",
  "- keine Abrechnung",
  "## Leitplanken",
  "- Nie: Gesundheitsdaten speichern",
  "## Technik",
  "Next.js, Postgres.",
  "## Meilensteine",
  "### M1: Buchung",
  "- Ergebnis: Termin buchbar",
  "## Offene Fragen",
  "- Welche Kalender? – Google zuerst",
].join("\n");
const answer = (product: string) => `Bestandsaufnahme: Next.js 16, keine Tests.\nÜbergabe:\n- Entwurf steht\n\n\`\`\`product\n${product}\n\`\`\``;
const OWNER = { "x-portal-scopes": "github:write" };

describe("a draft of PRODUCT.md", () => {
  it("is read from the end of the answer and checked for the sections the platform relies on", () => {
    const found = goalIn(answer(PRODUCT));
    expect(found.problems).toEqual([]);
    expect(found.product).toBe(`${PRODUCT}\n`);
    expect(found.text).toMatch(/^Bestandsaufnahme/);
    expect(found.text).not.toContain("```");

    expect(goalIn("Nur Text.").problems[0]).toMatch(/Kein Block/);
    const thin = goalIn(answer(PRODUCT.replace("## Nicht-Ziele", "## Sonstiges").replace("### M1: Buchung", "M1")));
    expect(thin.product).toBeNull();
    expect(thin.problems.join(" ")).toMatch(/Abschnitte fehlen: Nicht-Ziele/);
    expect(thin.problems.join(" ")).toMatch(/kein Meilenstein/);
    // A fenced example inside the file does not end the block.
    expect(goalIn(answer(`${PRODUCT}\n\n\`\`\`bash\npnpm dev\n\`\`\``)).product).toContain("pnpm dev");
  });

  it("starts from a template of the project's kind and stage", () => {
    const template = productTemplate({ name: "Spiel", profile: "game", stage: "mvp", versioning: null });
    for (const section of PRODUCT_SECTIONS) expect(template).toContain(`## ${section}`);
    expect(template).toContain("### M1: MVP: Vertical Slice");
    expect(template).toContain("Kernschleife in einem Satz");
    // The template itself is a sound skeleton.
    expect(goalIn(answer(template)).problems).toEqual([]);
    expect(productTemplate({ name: "X", profile: null, stage: null, versioning: null })).toContain("### M1: der kleinste Stand");
  });

  it("tells a machine to answer with the block, briefly", () => {
    const rules = machineGoalRules("Laptop");
    expect(rules).toContain("```product");
    expect(rules).toContain("kein ask_owner");
    expect(rules.length).toBeLessThan(800);
  });
});

async function project() {
  const prompts: string[] = [];
  const h = apiHarness({ AGENT_GITHUB_TOKEN: "test-token", AGENTS: { get: () => ({ chat: async (input: { text: string }) => (prompts.push(input.text), { accepted: true }), stop: async () => undefined }) } });
  await h.db.prepare("INSERT INTO projects (id, tenant_id, name, repo, status, default_branch, write_mode, profile, stage) VALUES ('mnp', 'owner', 'Mein neues Projekt', 'devUgur/mein-neues-projekt', 'active', 'main', 'pr-only', 'web-app', 'mvp')").run();
  const running = () => h.db.prepare("SELECT thread_id, step FROM workflow_steps WHERE status = 'running' ORDER BY started_at DESC, rowid DESC").first<{ thread_id: string; step: string }>();
  const finish = async (output: string) => stepFinished(h.env as Env, { tenantId: "owner", threadId: (await running())!.thread_id, outcome: "done", output });
  const view = async () => (await h.request("/api/projects/mnp/goal")).body as { goal: { sha: string; prUrl: string } | null; draft: { status: string; product: string | null; assessment: string | null; problems: string[]; initiativeId: string } | null };
  return { ...h, prompts, running, finish, view };
}

describe("the goal of a project", () => {
  it("is drafted once at a time, read, sent back and drafted again", async () => {
    const h = await project();
    expect((await h.view())).toEqual({ goal: null, draft: null });
    const started = await h.request("/api/projects/mnp/goal", { method: "POST", body: { note: "Fokus auf Buchungen." } });
    expect(started.status).toBe(202);
    expect((await h.running())?.step).toBe("goal");
    expect(h.prompts[0]).toContain("Fokus auf Buchungen.");
    expect(h.prompts[0]).toContain("Vorlage der PRODUCT.md");
    expect(h.prompts[0]).toContain("### M1: MVP: Hauptablauf");
    expect((await h.request("/api/projects/mnp/goal", { method: "POST", body: {} })).status).toBe(409);
    // It is no initiative to plan.
    expect((await h.request("/api/initiatives?project=mnp")).body).toEqual([]);

    await h.finish(answer(PRODUCT.replace("## Nutzer\nKleine Praxen.\n", "")));
    const thin = await h.view();
    expect(thin.draft).toMatchObject({ status: "awaiting_acceptance", product: null, assessment: expect.stringMatching(/^Bestandsaufnahme/) });
    expect(thin.draft?.problems.join(" ")).toMatch(/Nutzer/);
    expect((await h.request("/api/projects/mnp/goal/approve", { method: "POST", headers: OWNER })).status).toBe(409);

    const revised = await h.request("/api/projects/mnp/goal/revise", { method: "POST", body: { changes: "Nutzer fehlen: kleine Praxen mit bis zu fünf Ärzten." } });
    expect(revised.status).toBe(202);
    expect(h.prompts.at(-1)).toContain("Ugurs Änderungswünsche");
    expect(h.prompts.at(-1)).toContain("kleine Praxen mit bis zu fünf Ärzten");
    expect(h.prompts.at(-1)).toContain("Schreibe die Datei vollständig neu");
    await h.finish(answer(PRODUCT));
    expect((await h.view()).draft).toMatchObject({ status: "awaiting_acceptance", product: `${PRODUCT}\n`, problems: [] });
  });

  it("is committed on its own branch with a pull request when Ugur approves it, and planning reads it from then on", async () => {
    const h = await project();
    await h.request("/api/projects/mnp/goal", { method: "POST", body: {} });
    await h.finish(answer(PRODUCT));
    const { initiativeId } = (await h.view()).draft!;
    const branch = goalBranch(initiativeId);

    const calls: { method: string; url: string; body?: string }[] = [];
    const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status });
    let created = false;
    vi.stubGlobal("fetch", vi.fn(async (input: string | URL, init?: RequestInit) => {
      const url = String(input);
      const method = init?.method ?? "GET";
      calls.push({ method, url, body: typeof init?.body === "string" ? init.body : undefined });
      if (url.includes(`/git/ref/heads/${branch}`)) return created ? json({ object: { sha: "c".repeat(40) } }) : json({ message: "Not Found" }, 404);
      if (url.includes("/git/ref/heads/main")) return json({ object: { sha: "a".repeat(40) } });
      if (url.endsWith("/git/refs") && method === "POST") {
        created = true;
        return json({});
      }
      if (url.includes(`/git/commits/${"a".repeat(40)}`)) return json({ tree: { sha: "tree-1" } });
      if (url.endsWith("/git/trees") && method === "POST") return json({ sha: "tree-2" });
      if (url.endsWith("/git/commits") && method === "POST") return json({ sha: "c".repeat(40), html_url: "https://github.com/c" });
      if (url.includes(`/git/refs/heads/${branch}`) && method === "PATCH") return json({});
      if (url.includes("/pulls?state=open")) return json([]);
      if (url.endsWith("/pulls") && method === "POST") return json({ number: 7, html_url: "https://github.com/devUgur/mein-neues-projekt/pull/7" });
      return json({ message: "Not Found" }, 404);
    }));

    // Only who may write to GitHub approves.
    expect((await h.request("/api/projects/mnp/goal/approve", { method: "POST" })).status).toBe(403);
    const approved = await h.request("/api/projects/mnp/goal/approve", { method: "POST", headers: OWNER });
    expect(approved.status).toBe(200);
    const tree = calls.find((call) => call.url.endsWith("/git/trees"));
    expect(JSON.parse(tree!.body!).tree).toEqual([{ path: "PRODUCT.md", mode: "100644", type: "blob", content: `${PRODUCT}\n` }]);
    expect(calls.find((call) => call.url.endsWith("/pulls") && call.method === "POST")?.body).toContain(`"base":"main"`);

    const after = await h.view();
    expect(after.goal).toMatchObject({ sha: expect.stringMatching(/^[0-9a-f]{64}$/), prUrl: "https://github.com/devUgur/mein-neues-projekt/pull/7" });
    expect(after.draft?.status).toBe("done");
    const row = await h.db.prepare("SELECT goal_commit FROM projects WHERE id = 'mnp'").first<{ goal_commit: string }>();
    expect(row?.goal_commit).toBe("c".repeat(40));

    vi.unstubAllGlobals();
    await h.request("/api/initiatives", { method: "POST", body: { projectId: "mnp", title: "Erinnerungen", brief: "Kunden bekommen vor dem Termin eine Erinnerung per E-Mail." } });
    expect(h.prompts.at(-1)).toContain("PRODUCT.md im Repository, von Ugur freigegeben");
    expect(h.prompts.at(-1)).toContain("pull/7");
  });
});
