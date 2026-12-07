import { afterEach, describe, expect, it, vi } from "vitest";
import type { Env } from "../apps/api/src/env.ts";
// The engine first: it loads the tools before the work modules, as the API's entry does.
import { stepFinished } from "../apps/api/src/workflow/engine.ts";
import { designBranch, designForTicket, designFiles, designIn, designSlug, designSummary, machineDesignRules } from "../apps/api/src/workflow/design.ts";
import { apiHarness } from "./_helpers/api-env.ts";

/**
 * Orchestration plan O4 (03.12.2026): before an initiative with a user interface is planned, the Designer draws it as
 * HTML wireframes. The flow holds at the design until Ugur approves it or asks for changes; on approval the platform
 * opens a pull request with docs/design/, and the plan is told where it lies. Whether the design runs: Ugur's choice,
 * else the intake's "Entwurf: ja|nein", else the project's profile. Agent runs and GitHub are stubbed.
 */
afterEach(() => vi.unstubAllGlobals());

const SCREEN = (title: string) => `<!doctype html>\n<html lang="de"><head><style>:root { --bg: #faf7f2; }</style></head><body><h1>${title}</h1></body></html>`;
const DESIGN = [
  "# Entwurf: Termine buchen",
  "Kunden buchen einen Termin in drei Schritten, ohne Anruf. Der Hauptablauf beginnt auf der Startseite.",
  "1. Termin wählen  2. Daten eingeben  3. Bestätigung",
  "",
  "```html start",
  SCREEN("Termin wählen"),
  "```",
  "",
  "```html bestaetigung",
  SCREEN("Gebucht"),
  "```",
  "",
  "Übergabe:",
  "- zwei Bildschirme",
].join("\n");
const OWNER = { "x-portal-scopes": "github:write" };

describe("a design answer", () => {
  it("is read as text and one wireframe per screen, and refused when it is no design", () => {
    const found = designIn(DESIGN);
    expect(found.problems).toEqual([]);
    expect(found.screens.map((screen) => screen.name)).toEqual(["start", "bestaetigung"]);
    expect(found.text).toContain("[Wireframe: start]");
    expect(found.text).not.toContain("<html");
    expect(designSummary(DESIGN)).not.toContain("<!doctype");

    expect(designIn("Nur Text ohne Bildschirme, aber lang genug, um als Text zu gelten, und doch kein Entwurf.").problems.join(" ")).toMatch(/Kein Wireframe/);
    expect(designIn(DESIGN.replace("<h1>Gebucht</h1>", "<script>alert(1)</script>")).problems.join(" ")).toMatch(/Skript/);
    expect(designIn(DESIGN.replace("```html start", "```html Start Seite")).problems.join(" ")).toMatch(/kein gültiger Name/);
  });

  it("is drawn on a machine without the platform's tools, within the node's answer limit", () => {
    const rules = machineDesignRules("Laptop");
    expect(rules).toContain("kein ask_owner, kein project_profile");
    expect(rules).toContain("22.000 Zeichen");
    expect(rules.length).toBeLessThan(1_500);
  });

  it("becomes a file with links to its wireframes beside it", () => {
    expect(designSlug("Termine buchen über die Website!", "abc")).toBe("termine-buchen-ueber-die-website");
    expect(designSlug("???", "12345678-aaaa")).toBe("vorhaben-12345678");
    const files = designFiles("termine", "Termine", designIn(DESIGN));
    expect(files.map((file) => file.path)).toEqual(["docs/design/termine.md", "docs/design/termine/start.html", "docs/design/termine/bestaetigung.html"]);
    expect(files[0]!.content).toContain("[Wireframe: start](termine/start.html)");
    expect(files[0]!.content).toContain("- [bestaetigung](termine/bestaetigung.html)");
  });
});

async function office(profile: string) {
  const prompts: { agentId: string; text: string }[] = [];
  const h = apiHarness({ AGENT_GITHUB_TOKEN: "test-token", AGENTS: { get: () => ({ chat: async (input: { agentId: string; text: string }) => (prompts.push(input), { accepted: true }), stop: async () => undefined, notice: async () => undefined }) } });
  await h.db.prepare(`INSERT INTO projects (id, tenant_id, name, repo, status, default_branch, write_mode, profile, stage) VALUES ('tb', 'owner', 'Termine', 'devUgur/termine', 'active', 'main', 'pr-only', ?, 'mvp')`).bind(profile).run();
  const running = () => h.db.prepare("SELECT thread_id, step, agent_id FROM workflow_steps WHERE status = 'running' ORDER BY started_at DESC, rowid DESC").first<{ thread_id: string; step: string; agent_id: string }>();
  const finish = async (output: string) => stepFinished(h.env as Env, { tenantId: "owner", threadId: (await running())!.thread_id, outcome: "done", output });
  const start = async (design?: boolean) => {
    const created = await h.request("/api/initiatives", { method: "POST", body: { projectId: "tb", title: "Termine buchen", brief: "Kunden sollen online einen Termin buchen können, ohne anzurufen.", ...(design === undefined ? {} : { design }) } });
    return (created.body as { initiativeId: string }).initiativeId;
  };
  const run = (id: string) => h.db.prepare("SELECT status, step FROM workflow_runs WHERE task_id = ?").bind(id).first<{ status: string; step: string }>();
  return { ...h, prompts, running, finish, start, run };
}

function github(branch: string) {
  const calls: { method: string; url: string; body?: string }[] = [];
  const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status });
  const created = new Set<string>();
  vi.stubGlobal("fetch", vi.fn(async (input: string | URL, init?: RequestInit) => {
    const url = String(input);
    const method = init?.method ?? "GET";
    calls.push({ method, url, body: typeof init?.body === "string" ? init.body : undefined });
    if (url.includes(`/git/ref/heads/${branch}`)) return [...created].some((branch) => url.endsWith(`/git/ref/heads/${branch}`)) ? json({ object: { sha: "c".repeat(40) } }) : json({ message: "Not Found" }, 404);
    if (url.includes("/git/ref/heads/main")) return json({ object: { sha: "a".repeat(40) } });
    if (url.endsWith("/git/refs") && method === "POST") {
      created.add(String(JSON.parse(String(init?.body)).ref).replace("refs/heads/", ""));
      return json({});
    }
    if (url.includes(`/git/commits/${"a".repeat(40)}`)) return json({ tree: { sha: "tree-1" } });
    if (url.endsWith("/git/trees") && method === "POST") return json({ sha: "tree-2" });
    if (url.endsWith("/git/commits") && method === "POST") return json({ sha: "c".repeat(40), html_url: "https://github.com/c" });
    if (url.includes(`/git/refs/heads/${branch}`) && method === "PATCH") return json({});
    if (url.includes("/pulls?state=open")) return json([]);
    if (url.endsWith("/pulls") && method === "POST") return json({ number: 9, html_url: "https://github.com/devUgur/termine/pull/9" });
    return json({ message: "Not Found" }, 404);
  }));
  return calls;
}

describe("the design before the plan (orchestration plan O4)", () => {
  it("holds a web app's planning at the design until Ugur approves it, then plans against the pull request", async () => {
    const h = await office("web-app");
    const id = await h.start();
    await h.finish("Ziel klar.\nÜbergabe:\n- Buchung online");
    expect(await h.running()).toMatchObject({ step: "design", agent_id: "designer" });
    expect(h.prompts.at(-1)?.text).toContain("### wireframes");

    await h.finish(DESIGN);
    expect(await h.run(id)).toEqual({ status: "awaiting_acceptance", step: "design" });
    const listed = ((await h.request("/api/initiatives?project=tb")).body as { design: { wanted: boolean; screens: { name: string }[]; path: string } }[])[0]!;
    expect(listed.design).toMatchObject({ wanted: true, path: "docs/design/termine-buchen.md" });
    expect(listed.design.screens.map((screen) => screen.name)).toEqual(["start", "bestaetigung"]);

    // Changes: the Designer draws anew with Ugur's words.
    expect((await h.request(`/api/initiatives/${id}/revise`, { method: "POST", body: { changes: "Die Bestätigung soll den Termin zum Kalender hinzufügen." } })).status).toBe(202);
    expect(await h.running()).toMatchObject({ step: "design", agent_id: "designer" });
    expect(h.prompts.at(-1)?.text).toContain("Zum Entwurf: Die Bestätigung soll");
    expect(h.prompts.at(-1)?.text).toContain("Zeichne ihn vollständig neu");
    await h.finish(DESIGN);

    // Only who may write to GitHub approves; then the pull request carries the design, and the plan starts.
    expect((await h.request(`/api/initiatives/${id}/approve`, { method: "POST" })).status).toBe(403);
    const calls = github(designBranch(id));
    const approved = await h.request(`/api/initiatives/${id}/approve`, { method: "POST", headers: OWNER });
    expect(approved.status).toBe(200);
    expect(approved.body).toEqual({ path: "docs/design/termine-buchen.md", pullRequest: "https://github.com/devUgur/termine/pull/9" });
    const tree = JSON.parse(calls.find((call) => call.url.endsWith("/git/trees"))!.body!).tree as { path: string }[];
    expect(tree.map((file) => file.path)).toEqual(["docs/design/termine-buchen.md", "docs/design/termine-buchen/start.html", "docs/design/termine-buchen/bestaetigung.html"]);
    expect(await h.db.prepare("SELECT design_pr FROM tasks WHERE id = ?").bind(id).first()).toEqual({ design_pr: "https://github.com/devUgur/termine/pull/9" });

    expect(await h.running()).toMatchObject({ step: "plan", agent_id: "product-owner" });
    const plan = h.prompts.at(-1)!.text;
    expect(plan).toContain("docs/design/termine-buchen.md");
    expect(plan).toContain("[Wireframe: start]");
    expect(plan).not.toContain("<!doctype");

    // Its tickets are built and checked against it, whole, while its file may still miss in a checkout (MNP-12, 03.12.2026).
    await h.db.prepare(`INSERT INTO tasks (id, tenant_id, project_id, title, status, kind, parent_id) VALUES ('ep', 'owner', 'tb', 'Buchung', 'ready', 'epic', ?), ('tk', 'owner', 'tb', 'Startseite bauen', 'ready', 'task', 'ep')`).bind(id).run();
    const handed = await designForTicket(h.env as Env, "owner", "tk", 22_000);
    expect(handed).toContain("Freigegebener Entwurf des Vorhabens „Termine buchen“");
    expect(handed).toContain("Pull Request https://github.com/devUgur/termine/pull/9");
    expect(handed).toContain("Kunden buchen einen Termin in drei Schritten");
    expect(handed).toContain("Wireframe „start“ (docs/design/termine-buchen/start.html)");
    expect(handed).toContain("<h1>Termin wählen</h1>");
    // Too little room: the wireframes that do not fit are named with the branch they lie on.
    const lean = await designForTicket(h.env as Env, "owner", "tk", 900);
    expect(lean).not.toContain("<!doctype");
    expect(lean).toContain(`Hier nicht abgedruckt, auf dem Branch ${designBranch(id)}: docs/design/termine-buchen/start.html, docs/design/termine-buchen/bestaetigung.html.`);
    // A story right under the initiative gets it too; a ticket of an initiative without a design gets nothing.
    expect(await designForTicket(h.env as Env, "owner", "ep", 22_000)).toContain("Termine buchen");
    await h.db.prepare("DELETE FROM planning_artifacts WHERE initiative_id = ? AND kind = 'design'").bind(id).run();
    expect(await designForTicket(h.env as Env, "owner", "tk", 22_000)).toBe("");
  });

  it("never puts a design without wireframes before Ugur: it is drawn again, then he hears why", async () => {
    const h = await office("website");
    const id = await h.start();
    await h.finish("Ziel klar.\nÜbergabe:\n- ok");
    // The answer of the looping model of UGR-11 (05.12.2026): it claims a design it never drew.
    const claim = "Übergabe:\n- Der Entwurf ist in docs/design/ abgelegt\n- Die Plattform hat den Entwurf als docs/design/ ins Repository gelegt";
    for (let attempt = 2; attempt <= 3; attempt += 1) {
      await h.finish(claim);
      expect(await h.run(id)).toEqual({ status: "running", step: "design" });
      expect(h.prompts.at(-1)?.agentId).toBe("designer");
      expect(h.prompts.at(-1)?.text).toContain("Kein Wireframe");
    }
    await h.finish(claim);
    expect(await h.run(id)).toEqual({ status: "waiting_owner", step: "design" });
    const note = await h.db.prepare("SELECT note FROM workflow_runs WHERE task_id = ?").bind(id).first<{ note: string }>();
    expect(note?.note).toContain("Entwurf ist unvollständig");
    // No artifact of the claims: nothing to approve, and the plan never reads them.
    expect((await h.db.prepare("SELECT COUNT(*) AS n FROM planning_artifacts WHERE initiative_id = ? AND kind = 'design'").bind(id).first<{ n: number }>())?.n).toBe(0);
    expect((await h.request(`/api/initiatives/${id}/approve`, { method: "POST", headers: OWNER })).status).toBe(409);
  });

  it("lets the intake decide when Ugur did not: a fix in a web app goes straight to the plan (05.12.2026)", async () => {
    const fix = await office("web-app");
    const id = await fix.start();
    await fix.finish("Ziel: den Hänger beheben, die Oberfläche bleibt wie sie ist.\nÜbergabe:\n- Ursache belegen\n\nEntwurf: nein");
    expect(await fix.running()).toMatchObject({ step: "plan" });
    const listed = ((await fix.request("/api/initiatives?project=tb")).body as { id: string; design: { wanted: boolean; chosen: boolean } }[]).find((entry) => entry.id === id)!;
    expect(listed.design).toMatchObject({ wanted: false, chosen: false });

    const screens = await office("service");
    await screens.start();
    await screens.finish("Ziel: eine Statusseite für Kunden.\nÜbergabe:\n- neue Seite\n\n**Entwurf:** ja");
    expect(await screens.running()).toMatchObject({ step: "design" });
  });

  it("follows the project's profile unless Ugur chose for the initiative", async () => {
    const service = await office("service");
    await service.start();
    await service.finish("Ziel klar.\nÜbergabe:\n- ok");
    expect(await service.running()).toMatchObject({ step: "plan" });

    const chosen = await office("library");
    await chosen.start(true);
    await chosen.finish("Ziel klar.\nÜbergabe:\n- ok");
    expect(await chosen.running()).toMatchObject({ step: "design" });

    const without = await office("web-app");
    const id = await without.start(false);
    await without.finish("Ziel klar.\nÜbergabe:\n- ok");
    expect(await without.running()).toMatchObject({ step: "plan" });
    const listed = ((await without.request("/api/initiatives?project=tb")).body as { id: string; design: { wanted: boolean; chosen: boolean } }[]).find((entry) => entry.id === id)!;
    expect(listed.design).toMatchObject({ wanted: false, chosen: true });
  });
});
