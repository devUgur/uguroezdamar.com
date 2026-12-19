import { afterEach, describe, expect, it, vi } from "vitest";
// The engine first: it loads the tools before the work modules, as the API's entry does.
import "../apps/api/src/workflow/engine.ts";
import { parseManifest } from "../apps/api/src/environments/manifest.ts";
import { BLUEPRINTS, blueprintsFor, devWorker, WORKFLOW_TAG } from "../apps/api/src/factory/blueprints.ts";
import { checkSpec, slugOf } from "../apps/api/src/factory/plan.ts";
import { timing } from "../apps/api/src/factory/providers.ts";
import { followDev } from "../apps/api/src/work/dev-health.ts";
import { apiHarness, aroundTheClock } from "./_helpers/api-env.ts";

/**
 * Structure plan S7, ADR 0072: the project factory. From Ugur's answers a plan; from one approval of that plan a
 * repository with starter files on dev, a project with its variables, goal and mode, and an inventory of everything
 * made; a teardown that walks that inventory. GitHub and Cloudflare are played by a stub that keeps state, so a step
 * asked twice finds what the first call left.
 */
afterEach(() => vi.unstubAllGlobals());
timing.retryMs = 0;

const OWNER = { "x-portal-scopes": "organization:write,github:write,variables:write" };
/** The value of the hosting access in the vault: it may reach Cloudflare, and nothing else. */
const CF_TOKEN = "cf-wert-der-nirgends-stehen-darf-91c2";
const CF_ACCOUNT = "konto-4711";
const WISH = "Eine kleine Web-App, in der Kunden Termine buchen.";
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status });

interface FakeRepo {
  id: number;
  name: string;
  full_name: string;
  html_url: string;
  private: boolean;
  archived: boolean;
  default_branch: string;
  refs: Map<string, string>;
  files: Map<string, { path: string; content: string }[]>;
}

function world() {
  const repos = new Map<string, FakeRepo>();
  const workers = new Set<string>();
  /** Tags of the platform's own repository: the deploy workflow a new project calls is published as one. */
  const tags = new Set(["env-v2"]);
  const calls: { method: string; url: string }[] = [];
  /** Answers placed before the world's own: a test makes one call fail this way. */
  const faults: ((url: string, method: string) => Response | null)[] = [];
  let cloudflareAuth = "";
  let trees = 0;
  vi.stubGlobal("fetch", vi.fn(async (input: string | URL, init?: RequestInit) => {
    const url = String(input);
    const method = init?.method ?? "GET";
    calls.push({ method, url });
    for (const fault of faults) {
      const answer = fault(url, method);
      if (answer) return answer;
    }
    const body = typeof init?.body === "string" ? (JSON.parse(init.body) as Record<string, unknown>) : {};
    if (url.startsWith("https://api.cloudflare.com/")) {
      cloudflareAuth = String((init?.headers as Record<string, string> | undefined)?.authorization ?? "");
      const name = decodeURIComponent(url.split("/workers/scripts/")[1]?.split("?")[0] ?? "");
      if (method !== "DELETE" || !url.includes(`/accounts/${CF_ACCOUNT}/`)) return json({ errors: [{ code: 10000, message: "Authentication error" }] }, 403);
      return workers.delete(name) ? json({ success: true }) : json({ errors: [{ code: 10007, message: "This Worker does not exist" }] }, 404);
    }
    const path = url.replace("https://api.github.com", "");
    if (path === "/user") return json({ login: "devUgur" });
    const tag = path.match(/^\/repos\/devUgur\/uguroezdamar\.com\/git\/ref\/tags\/(.+)$/);
    if (tag) return tags.has(tag[1] as string) ? json({ ref: `refs/tags/${tag[1]}` }) : json({ message: "Not Found" }, 404);
    if (path === "/user/repos" && method === "POST") {
      const name = String(body.name);
      const repo: FakeRepo = { id: 1000 + repos.size, name, full_name: `devUgur/${name}`, html_url: `https://github.com/devUgur/${name}`, private: body.private !== false, archived: false, default_branch: "main", refs: new Map([["main", "m".repeat(40)]]), files: new Map() };
      repos.set(repo.full_name.toLowerCase(), repo);
      return json(repo, 201);
    }
    const match = path.match(/^\/repos\/([^/]+\/[^/]+)(\/.*)?$/);
    const repo = match ? repos.get((match[1] as string).toLowerCase()) : undefined;
    if (!match || !repo) return json({ message: "Not Found" }, 404);
    const rest = match[2] ?? "";
    if (!rest && method === "GET") return json(repo);
    if (!rest && method === "PATCH") {
      repo.archived = body.archived === true;
      return json(repo);
    }
    const ref = rest.match(/^\/git\/ref\/heads\/(.+)$/);
    if (ref) return repo.refs.has(ref[1] as string) ? json({ object: { sha: repo.refs.get(ref[1] as string) } }) : json({ message: "Not Found" }, 404);
    if (rest.startsWith("/git/commits/")) return json({ tree: { sha: "tree-base" } });
    if (rest === "/git/trees" && method === "POST") {
      const sha = `tree-${(trees += 1)}`;
      repo.files.set(sha, body.tree as { path: string; content: string }[]);
      return json({ sha });
    }
    if (rest === "/git/commits" && method === "POST") return json({ sha: String(body.tree).replace("tree-", "").padStart(40, "c") });
    if (rest === "/git/refs" && method === "POST") {
      repo.refs.set(String(body.ref).replace("refs/heads/", ""), String(body.sha));
      return json({ ref: body.ref }, 201);
    }
    return json({ message: "Not Found" }, 404);
  }));
  return { repos, workers, tags, calls, faults, cloudflareAuth: () => cloudflareAuth, count: (method: string, part: string) => calls.filter((call) => call.method === method && call.url.includes(part)).length };
}

interface RunBody {
  run: {
    id: string; kind: string; status: string; step: string | null; note: string | null; projectId: string | null; hash: string;
    plan: { repo: string; vault: string; resources: { kind: string; provider: string; name: string }[]; steps: { id: string }[]; costs: string[]; problems: { text: string; blocks: boolean }[] };
    steps: { id: string; state: string }[];
    resources: { kind: string; name: string; state: string; url: string | null; note: string | null }[];
  };
}

async function setup() {
  const gh = world();
  const chats: string[] = [];
  const agents = { get: () => ({ chat: async (input: { text: string }) => (chats.push(input.text), { accepted: true }), stop: async () => undefined }) };
  const h = apiHarness({ AGENT_GITHUB_TOKEN: "test-token", PROVIDER_KEYS_SECRET: "a".repeat(48), AGENTS: agents, INDEXER: { get: () => ({ start: async () => undefined }) } });
  await aroundTheClock(h);
  /** A shared group of the vault with the access to the hosting, as the owner sets it up once. */
  const hosting = async () => {
    const id = ((await h.request("/api/variable-groups", { method: "POST", headers: OWNER, body: { name: "Hosting Dev" } })).body as { id: string }).id;
    await h.request(`/api/variable-groups/${id}/variables/CLOUDFLARE_API_TOKEN`, { method: "PUT", headers: OWNER, body: { stage: "development", value: CF_TOKEN } });
    await h.request(`/api/variable-groups/${id}/variables/CLOUDFLARE_ACCOUNT_ID`, { method: "PUT", headers: OWNER, body: { stage: "development", value: CF_ACCOUNT, kind: "plain" } });
    return id;
  };
  const answers = (more: Record<string, unknown> = {}) => ({ wish: WISH, name: "Terminbuch", profile: "web-app", blueprint: "worker-app", ...more });
  const plan = async (body: Record<string, unknown>) => h.request("/api/factory/plans", { method: "POST", headers: OWNER, body }) as Promise<{ status: number; body: RunBody & { error?: string; errors?: string[] } }>;
  const act = (id: string, action: string, body: Record<string, unknown> = {}) => h.request(`/api/factory/runs/${id}/${action}`, { method: "POST", headers: OWNER, body }) as Promise<{ status: number; body: RunBody & { error?: string } }>;
  const run = async (id: string) => ((await h.request(`/api/factory/runs/${id}`)).body as RunBody).run;
  /** The first deployment of the dev environment, as the mirror stores it. */
  const devRuns = async (projectId: string, state: "active" | "failed") => {
    await h.db.prepare(
      `INSERT INTO environments (tenant_id, project_id, app, slot, stage, environment, url, state, deployment_id, sha) VALUES ('owner', ?, 'web', 'dev', 'dev', 'web-dev', 'https://terminbuch-web-dev.konto.workers.dev', ?, 31, ?)
       ON CONFLICT (tenant_id, project_id, app, slot) DO UPDATE SET state = excluded.state`,
    ).bind(projectId, state, "d".repeat(40)).run();
    return followDev(h.env, "owner", projectId);
  };
  /** A project built by the factory, up to the point where it waits for its dev address. */
  const built = async (more: Record<string, unknown> = {}) => {
    const groups = [await hosting()];
    const planned = (await plan(answers({ groups, ...more }))).body.run;
    const approved = (await act(planned.id, "approve", { hash: planned.hash })).body.run;
    return { groups, planned, approved, projectId: approved.projectId as string };
  };
  return { ...h, gh, chats, hosting, answers, plan, act, run, devRuns, built };
}

describe("the answers of the form", () => {
  it("are checked together, and a repository name comes from the project's name", () => {
    expect(slugOf("Terminbuch für Ärzte & Co.")).toBe("terminbuch-fuer-aerzte-co");
    expect(slugOf("2 Größen")).toBe("groessen");
    const bad = checkSpec({ wish: "kurz", name: "x", profile: "raumschiff", blueprint: "worker-app", mode: "vollgas", groups: "alle" });
    expect("errors" in bad && bad.errors).toHaveLength(6);
    // The Office keeps /settings/projects/new for the factory itself: no project may take that id.
    expect(checkSpec({ wish: WISH, name: "New", profile: "web-app", blueprint: "worker-app" })).toMatchObject({ errors: [expect.stringContaining("vergeben")] });
    // A blueprint is offered for the kinds it fits; the bare repository for every kind.
    expect(blueprintsFor("web-app").map((entry) => entry.id)).toEqual(["worker-app", "repository"]);
    expect(blueprintsFor("game").map((entry) => entry.id)).toEqual(["repository"]);
    expect("errors" in checkSpec({ wish: WISH, name: "Sprungspiel", profile: "game", blueprint: "worker-app" })).toBe(true);
    // From the factory a project starts in "Selbstständig", unless Ugur says otherwise (structure plan SD3).
    const ok = checkSpec({ wish: WISH, name: "Terminbuch", profile: "web-app", blueprint: "worker-app" });
    expect("spec" in ok && ok.spec).toMatchObject({ slug: "terminbuch", private: true, mode: "autonomous", groups: [] });
  });

  it("are asked from one list the Office renders, with what is on offer", async () => {
    const h = await setup();
    const options = (await h.request("/api/factory/options", { headers: OWNER })).body as { questions: { id: string }[]; profiles: { id: string; blueprints: string[] }[]; blueprints: { id: string; needs: string[] }[]; defaultMode: string; mayDecide: boolean };
    expect(options.questions.map((question) => question.id)).toEqual(["wish", "name", "profile", "blueprint", "private", "groups", "mode"]);
    expect(options.profiles.find((profile) => profile.id === "web-app")?.blueprints).toEqual(["worker-app", "repository"]);
    expect(options.blueprints.find((blueprint) => blueprint.id === "worker-app")?.needs).toEqual(["CLOUDFLARE_API_TOKEN", "CLOUDFLARE_ACCOUNT_ID"]);
    expect(options).toMatchObject({ defaultMode: "autonomous", mayDecide: true });
    expect(((await h.request("/api/factory/options")).body as { mayDecide: boolean }).mayDecide).toBe(false);
  });
});

describe("the starter of a blueprint", () => {
  it("carries a manifest the platform accepts, the caller of the deploy workflow and a pinned lockfile", () => {
    const files = BLUEPRINTS["worker-app"].files({ slug: "terminbuch", name: "Terminbuch", wish: WISH, owner: "devUgur", platformRepo: "devUgur/uguroezdamar.com", vault: "https://api.test" });
    const file = (path: string) => files.find((entry) => entry.path === path)?.content ?? "";
    const manifest = parseManifest(file(".github/platform.json"));
    expect("apps" in manifest && manifest.apps).toMatchObject([{ id: "web", kind: "web", target: "cloudflare-workers", preview: true, health: "/api/health" }]);
    const workflow = file(".github/workflows/deploy.yml");
    expect(workflow).toContain(`uses: devUgur/uguroezdamar.com/.github/workflows/project-deploy.yml@${WORKFLOW_TAG}`);
    expect(workflow).toContain("vault: https://api.test");
    expect(workflow).toContain("id-token: write");
    const wrangler = JSON.parse(file("wrangler.jsonc")) as { name: string; env: { dev: { name: string; workers_dev: boolean; preview_urls: boolean } } };
    expect(wrangler).toMatchObject({ name: "terminbuch-web", env: { dev: { name: devWorker("terminbuch"), workers_dev: true, preview_urls: true } } });
    const lock = JSON.parse(file("package-lock.json")) as { name: string; packages: Record<string, { name?: string; version?: string }> };
    expect(lock.name).toBe("terminbuch");
    expect(lock.packages["node_modules/wrangler"]?.version).toBe((JSON.parse(file("package.json")) as { devDependencies: { wrangler: string } }).devDependencies.wrangler);
    expect(file("src/index.ts")).toContain("/api/health");
    expect(BLUEPRINTS.repository.files({ slug: "x", name: "X", wish: WISH, owner: "devUgur", platformRepo: "a/b", vault: "https://api.test" })).toEqual([]);
  });
});

describe("the plan of a new project", () => {
  it("is the owner's to make, and names every fault of the answers", async () => {
    const h = await setup();
    expect((await h.request("/api/factory/plans", { method: "POST", headers: { "x-portal-scopes": "organization:write" }, body: h.answers() })).status).toBe(403);
    const bad = await h.plan({ wish: "kurz", name: "Terminbuch", profile: "web-app", blueprint: "worker-app" });
    expect(bad.status).toBe(400);
    expect(bad.body.errors).toHaveLength(1);
    expect(h.gh.count("POST", "/user/repos")).toBe(0);
  });

  it("says what will exist and what it costs, and cannot be approved while something stands against it", async () => {
    const h = await setup();
    // Without the access to the hosting in the vault, the first deployment would fail: the plan says so and holds.
    const blocked = (await h.plan(h.answers())).body.run;
    expect(blocked.status).toBe("planned");
    expect(blocked.plan.problems).toEqual([expect.objectContaining({ blocks: true, text: expect.stringContaining("CLOUDFLARE_API_TOKEN, CLOUDFLARE_ACCOUNT_ID") })]);
    const refused = await h.act(blocked.id, "approve", { hash: blocked.hash });
    expect(refused.status).toBe(409);
    expect(refused.body.error).toContain("Noch nicht freigebbar");
    expect(h.gh.count("POST", "/user/repos")).toBe(0);

    // The starter calls the platform's deploy workflow by tag. A tag that is not published would start no run at all.
    const groups = [await h.hosting()];
    h.gh.tags.clear();
    const untagged = (await h.plan(h.answers({ groups, name: "Ohne Ablauf" }))).body.run;
    expect(untagged.plan.problems).toEqual([expect.objectContaining({ blocks: true, text: expect.stringContaining("env-v2 noch nicht veröffentlicht") })]);
    h.gh.tags.add("env-v2");

    const planned = (await h.plan(h.answers({ groups }))).body.run;
    expect(planned.plan.problems).toEqual([]);
    expect(planned.plan).toMatchObject({ repo: "devUgur/terminbuch", vault: "https://api.test" });
    expect(planned.plan.resources.map((entry) => `${entry.provider}:${entry.kind}:${entry.name}`)).toEqual([
      "github:repository:devUgur/terminbuch", "platform:project:Terminbuch", "platform:variables:Variablengruppen", "cloudflare:worker:terminbuch-web-dev",
    ]);
    expect(planned.plan.steps.map((step) => step.id)).toEqual(["repository", "access", "project", "variables", "scaffold", "goal", "mode", "dev"]);
    expect(planned.plan.costs.join(" ")).toMatch(/ohne Kauf.*Keine Domain.*USD am Tag.*Produktion ist nicht Teil/);
    // A plan is a question, not an action: nothing exists yet, and it can be dropped.
    expect(planned.steps.every((step) => step.state === "pending")).toBe(true);
    expect(h.gh.repos.size).toBe(0);
    expect((await h.act(planned.id, "cancel")).body.run.status).toBe("cancelled");
    expect((await h.act(planned.id, "approve", { hash: planned.hash })).status).toBe(409);
  });

  it("is approved as exactly what was shown: another hash or a name taken since is refused", async () => {
    const h = await setup();
    const planned = (await h.plan(h.answers({ groups: [await h.hosting()] }))).body.run;
    expect((await h.act(planned.id, "approve", { hash: "0".repeat(64) })).status).toBe(409);
    expect((await h.request(`/api/factory/runs/${planned.id}/approve`, { method: "POST", headers: { "x-portal-scopes": "github:write" }, body: { hash: planned.hash } })).status).toBe(403);
    // Somebody creates a repository of that name in between.
    h.gh.repos.set("devugur/terminbuch", { id: 7, name: "terminbuch", full_name: "devUgur/terminbuch", html_url: "https://github.com/devUgur/terminbuch", private: true, archived: false, default_branch: "main", refs: new Map(), files: new Map() });
    const late = await h.act(planned.id, "approve", { hash: planned.hash });
    expect(late.status).toBe(409);
    expect(late.body.error).toContain("gibt es schon");
    expect((await h.run(planned.id)).status).toBe("planned");
    expect(await h.db.rows("SELECT id FROM project_resources")).toEqual([]);
  });
});

describe("one approval builds the project", () => {
  it("repository, starter on dev, project with variables, goal and mode, and an inventory of all of it", async () => {
    const h = await setup();
    const { approved, projectId, groups } = await h.built();
    // Everything up to the address is done in the one request; the run then waits for the first deployment.
    expect(approved).toMatchObject({ status: "waiting", step: "dev", projectId: "terminbuch" });
    expect(approved.steps.map((step) => step.state)).toEqual(["done", "done", "done", "done", "done", "done", "done", "waiting"]);

    const repo = h.gh.repos.get("devugur/terminbuch")!;
    expect(repo).toMatchObject({ private: true, archived: false });
    // The starter is one commit on dev; main keeps its first commit, so nothing deploys to production.
    expect(repo.refs.get("main")).toBe("m".repeat(40));
    expect(repo.refs.has("dev")).toBe(true);
    const files = [...repo.files.values()][0]!;
    expect(files.map((file) => file.path)).toEqual(["package.json", "package-lock.json", "wrangler.jsonc", "src/index.ts", ".github/platform.json", ".github/workflows/deploy.yml", ".github/CODEOWNERS", ".gitignore", "README.md"]);
    expect(files.find((file) => file.path === ".github/workflows/deploy.yml")?.content).toContain("vault: https://api.test");

    expect(await h.db.one(`SELECT name, repo, write_mode, profile, status FROM projects WHERE id = '${projectId}'`)).toEqual({ name: "Terminbuch", repo: "devUgur/terminbuch", write_mode: "dev-first", profile: "web-app", status: "active" });
    expect((await h.db.rows<{ group_id: string }>(`SELECT group_id FROM project_variable_groups WHERE project_id = '${projectId}'`)).map((row) => row.group_id)).toEqual(groups);
    // The goal begins with Ugur's sentence, and the project runs in the mode he chose.
    expect(await h.db.one(`SELECT kind, description FROM tasks WHERE project_id = '${projectId}'`)).toEqual({ kind: "initiative", description: WISH });
    expect(await h.db.one(`SELECT kind, status FROM workflow_runs WHERE project_id = '${projectId}'`)).toEqual({ kind: "onboarding", status: "running" });
    expect(h.chats.some((text) => text.includes(WISH))).toBe(true);
    const pilot = ((await h.request("/api/autopilot")).body as { projects: { projectId: string; mode: string }[] }).projects.find((entry) => entry.projectId === projectId);
    expect(pilot?.mode).toBe("autonomous");

    // The inventory: what exists is "created"; the Worker is known before the provider has it.
    const view = (await h.request(`/api/projects/${projectId}/resources`, { headers: OWNER })).body as { resources: { kind: string; name: string; state: string; url: string | null }[]; runs: { id: string }[]; mayDecide: boolean };
    expect(view.resources.map((entry) => `${entry.kind}:${entry.state}`)).toEqual(["repository:created", "project:created", "variables:created", "worker:planned"]);
    expect(view.resources[0]).toMatchObject({ name: "devUgur/terminbuch", url: "https://github.com/devUgur/terminbuch" });
    expect(view.runs.map((entry) => entry.id)).toEqual([approved.id]);
    // No value of the vault is in a plan, a run, an event or the inventory.
    const stored = JSON.stringify([approved, view, await h.db.rows("SELECT data FROM events"), await h.db.rows("SELECT spec, plan, note FROM factory_runs"), await h.db.rows("SELECT note FROM project_resources")]);
    expect(stored).not.toContain(CF_TOKEN);
    expect(h.gh.calls.some((call) => call.url.includes("cloudflare"))).toBe(false);
  });

  it("is finished when the dev address runs, and says so when the first deployment failed", async () => {
    const h = await setup();
    const { approved, projectId } = await h.built();
    await h.devRuns(projectId, "failed");
    const failed = await h.run(approved.id);
    expect(failed).toMatchObject({ status: "waiting", step: "dev" });
    expect(failed.note).toContain("gescheitert");
    // The failed deployment has its one repair ticket (SD8), like any other.
    expect(await h.db.rows(`SELECT title FROM tasks WHERE project_id = '${projectId}' AND kind = 'task'`)).toEqual([{ title: "Dev läuft nicht: App „web“" }]);

    await h.devRuns(projectId, "active");
    const done = await h.run(approved.id);
    expect(done).toMatchObject({ status: "done", step: null });
    expect(done.steps.every((step) => step.state === "done")).toBe(true);
    expect(done.resources.find((entry) => entry.kind === "worker")).toMatchObject({ state: "created", url: "https://terminbuch-web-dev.konto.workers.dev" });
    expect((await h.act(approved.id, "resume")).status).toBe(409);
  });

  it("stops at the step that failed with the provider's reason, and goes on from there without doing anything twice", async () => {
    const h = await setup();
    const groups = [await h.hosting()];
    const planned = (await h.plan(h.answers({ groups }))).body.run;
    // GitHub refuses the branch: the access may not write workflows.
    h.gh.faults.push((url, method) => (method === "POST" && url.endsWith("/git/refs") ? json({ message: "refusing to allow a Personal Access Token to create or update workflow `.github/workflows/deploy.yml` without `workflow` scope" }, 404) : null));
    const stopped = (await h.act(planned.id, "approve", { hash: planned.hash })).body.run;
    expect(stopped).toMatchObject({ status: "failed", step: "scaffold" });
    expect(stopped.note).toContain("without `workflow` scope");
    expect(stopped.steps.map((step) => step.state)).toEqual(["done", "done", "done", "done", "failed", "pending", "pending", "pending"]);
    // What was made so far is in the inventory, the Worker's line included.
    expect(stopped.resources.map((entry) => `${entry.kind}:${entry.state}`)).toEqual(["repository:created", "project:created", "variables:created", "worker:planned"]);

    h.gh.faults.length = 0;
    const resumed = (await h.act(planned.id, "resume")).body.run;
    expect(resumed).toMatchObject({ status: "waiting", step: "dev" });
    expect(h.gh.count("POST", "/user/repos")).toBe(1);
    expect(h.gh.count("POST", "/git/refs")).toBe(2);
    expect(await h.db.rows("SELECT COUNT(*) AS n FROM projects WHERE repo = 'devUgur/terminbuch'")).toEqual([{ n: 1 }]);
    expect(await h.db.rows("SELECT COUNT(*) AS n FROM tasks WHERE project_id = 'terminbuch' AND kind = 'initiative'")).toEqual([{ n: 1 }]);
    // Asked once more, every step finds its work done.
    expect((await h.act(planned.id, "resume")).body.run).toMatchObject({ status: "waiting", step: "dev" });
    expect(h.gh.count("POST", "/git/refs")).toBe(2);
    expect(await h.db.rows("SELECT COUNT(*) AS n FROM project_resources")).toEqual([{ n: 4 }]);
  });

  it("makes a bare repository for a kind without a starter: no environment, no wait, agents work into main", async () => {
    const h = await setup();
    const planned = (await h.plan({ wish: WISH, name: "Sprungspiel", profile: "game", blueprint: "repository", mode: "guided" })).body.run;
    expect(planned.plan.problems).toEqual([]);
    expect(planned.plan.steps.map((step) => step.id)).toEqual(["repository", "access", "project", "goal", "mode"]);
    const done = (await h.act(planned.id, "approve", { hash: planned.hash })).body.run;
    expect(done).toMatchObject({ status: "done", projectId: "sprungspiel" });
    expect(done.resources.map((entry) => `${entry.kind}:${entry.state}`)).toEqual(["repository:created", "project:created"]);
    expect(h.gh.repos.get("devugur/sprungspiel")!.refs.has("dev")).toBe(false);
    expect(await h.db.one("SELECT write_mode, profile FROM projects WHERE id = 'sprungspiel'")).toEqual({ write_mode: "pr-only", profile: "game" });
  });
});

describe("the teardown", () => {
  it("removes what the inventory holds: the Worker at the provider, the grants, the repository (archived) and the project", async () => {
    const h = await setup();
    const { approved, projectId } = await h.built();
    await h.devRuns(projectId, "active");
    h.gh.workers.add("terminbuch-web-dev");
    await h.request(`/api/projects/${projectId}/variable-tokens`, { method: "POST", headers: OWNER, body: { name: "CI", stage: "development" } });

    expect((await h.request(`/api/projects/${projectId}/teardown`, { method: "POST", headers: { "x-portal-scopes": "organization:write" } })).status).toBe(403);
    const planned = ((await h.request(`/api/projects/${projectId}/teardown`, { method: "POST", headers: OWNER })).body as RunBody).run;
    expect(planned).toMatchObject({ kind: "teardown", status: "planned", projectId });
    expect(planned.plan.steps.map((step) => step.id)).toEqual(["stop", "worker", "variables", "repository", "project"]);
    expect(planned.plan.problems).toEqual([]);
    // Planning took nothing down.
    expect(h.gh.workers.has("terminbuch-web-dev")).toBe(true);

    const done = (await h.act(planned.id, "approve", { hash: planned.hash })).body.run;
    expect(done).toMatchObject({ status: "done" });
    expect(done.note).toContain("Alles aus dem Inventar");
    expect(done.resources.map((entry) => `${entry.kind}:${entry.state}`)).toEqual(["repository:archived", "project:archived", "variables:removed", "worker:removed"]);
    // The provider was asked with the project's own access from the vault, for exactly this Worker.
    expect(h.gh.workers.size).toBe(0);
    expect(h.gh.cloudflareAuth()).toBe(`Bearer ${CF_TOKEN}`);
    expect(h.gh.count("DELETE", "/workers/scripts/terminbuch-web-dev")).toBe(1);
    expect(h.gh.repos.get("devugur/terminbuch")).toMatchObject({ archived: true });
    expect(await h.db.one(`SELECT status FROM projects WHERE id = '${projectId}'`)).toEqual({ status: "archived" });
    expect(await h.db.rows(`SELECT group_id FROM project_variable_groups WHERE project_id = '${projectId}'`)).toEqual([]);
    expect(await h.db.rows(`SELECT COUNT(*) AS n FROM variable_tokens WHERE project_id = '${projectId}' AND revoked_at IS NULL`)).toEqual([{ n: 0 }]);
    expect(await h.db.rows(`SELECT status FROM workflow_runs WHERE project_id = '${projectId}'`)).toEqual([{ status: "cancelled" }]);
    expect(await h.db.one(`SELECT enabled FROM project_autopilot WHERE project_id = '${projectId}'`)).toEqual({ enabled: 0 });
    // The value went to the provider and nowhere else.
    expect(JSON.stringify([done, await h.db.rows("SELECT data FROM events"), await h.db.rows("SELECT note FROM project_resources")])).not.toContain(CF_TOKEN);
    // The run that built it stays readable; a second teardown has nothing to take down.
    expect((await h.run(approved.id)).status).toBe("done");
    expect((await h.request(`/api/projects/${projectId}/teardown`, { method: "POST", headers: OWNER })).status).toBe(404);
  });

  it("keeps what it could not remove in the inventory, with the reason", async () => {
    const h = await setup();
    const { projectId, groups } = await h.built();
    h.gh.workers.add("terminbuch-web-dev");
    // The owner detached the group since: the project has no access to its hosting any more.
    await h.request(`/api/projects/${projectId}/variable-groups`, { method: "PUT", headers: OWNER, body: { groupIds: [] } });
    expect(groups).toHaveLength(1);
    const planned = ((await h.request(`/api/projects/${projectId}/teardown`, { method: "POST", headers: OWNER })).body as RunBody).run;
    expect(planned.plan.problems).toEqual([expect.objectContaining({ blocks: false, text: expect.stringContaining("bleibt der Worker") })]);
    const done = (await h.act(planned.id, "approve", { hash: planned.hash })).body.run;
    expect(done.status).toBe("done");
    expect(done.note).toContain("bis auf eine Ressource: terminbuch-web-dev");
    expect(done.resources.find((entry) => entry.kind === "worker")).toMatchObject({ state: "kept", note: expect.stringContaining("Im Tresor fehlt") });
    expect(h.gh.workers.has("terminbuch-web-dev")).toBe(true);
    expect(h.gh.repos.get("devugur/terminbuch")).toMatchObject({ archived: true });
  });

  it("is only for what the factory made: a connected repository and the platform's own project are refused", async () => {
    const h = await setup();
    await h.db.prepare("INSERT INTO projects (id, tenant_id, name, repo, status, default_branch, write_mode) VALUES ('mnp', 'owner', 'Mein neues Projekt', 'devUgur/mein-neues-projekt', 'active', 'main', 'pr-only')").run();
    const connected = await h.request("/api/projects/mnp/teardown", { method: "POST", headers: OWNER });
    expect(connected.status).toBe(409);
    expect((connected.body as { error: string }).error).toContain("hat die Fabrik nichts angelegt");
    expect((await h.request("/api/projects/uguroezdamar/teardown", { method: "POST", headers: OWNER })).status).toBe(409);
    expect(await h.db.rows("SELECT id FROM factory_runs")).toEqual([]);
  });
});
